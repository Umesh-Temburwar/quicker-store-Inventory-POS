import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../index.js';
import { AUTOMOTIVE_CATEGORIES } from '../types/automotive.js';
import {
  AutomotiveBarcodeLookupService,
  normalizePartOrOemNumber,
} from '../services/automotive/automotiveBarcodeLookupService.js';
import { AutoroxAdapter, TecDocAdapter } from '../services/automotive/commercialAutoAdapters.js';
import {
  decodeVinViaNhtsa,
  getVehicleModelsByMake,
} from '../services/automotive/nhtsaVpicAdapter.js';
import { sharedBarcodeCache } from '../services/barcode/cacheStore.js';
import { sharedRateLimiter } from '../services/barcode/rateLimiter.js';
import { sharedCircuitBreaker } from '../services/barcode/circuitBreaker.js';

const OWNER_TOKEN = 'dev-token-owner';
const CASHIER_TOKEN = 'dev-token-cashier';
const CUSTOMER_TOKEN = 'dev-token-customer';

describe('Automotive Spare Parts Barcode Identification Module', () => {
  beforeEach(() => {
    sharedBarcodeCache.clearMemory();
    sharedRateLimiter.resetAll();
    sharedCircuitBreaker.resetAll();
    vi.restoreAllMocks();
    delete process.env.AUTOROX_API_KEY;
    delete process.env.AUTOROX_API_BASE_URL;
    delete process.env.TECDOC_API_KEY;
    delete process.env.TECDOC_PROVIDER_ID;
    delete process.env.TECDOC_SERVICE_URL;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.AUTOROX_API_KEY;
    delete process.env.AUTOROX_API_BASE_URL;
    delete process.env.TECDOC_API_KEY;
    delete process.env.TECDOC_PROVIDER_ID;
    delete process.env.TECDOC_SERVICE_URL;
  });

  it('supports all 16 required automotive spare parts categories', () => {
    expect(AUTOMOTIVE_CATEGORIES).toHaveLength(16);
    expect(AUTOMOTIVE_CATEGORIES).toContain('Motorcycle Spare Parts');
    expect(AUTOMOTIVE_CATEGORIES).toContain('Scooter Spare Parts');
    expect(AUTOMOTIVE_CATEGORIES).toContain('Tractor & Agricultural Vehicle Parts');
    expect(AUTOMOTIVE_CATEGORIES).toContain('OEM & Aftermarket Accessories');
  });

  it('normalizes OEM numbers and MPNs reliably across formatting differences', () => {
    expect(normalizePartOrOemNumber('17220-5R0-008')).toBe('172205R0008');
    expect(normalizePartOrOemNumber(' 17220 5r0 / 008 ')).toBe('172205R0008');
    expect(normalizePartOrOemNumber('F002.H20-361')).toBe('F002H20361');
  });

  it('honestly distinguishes FREE commercial-safe APIs vs PAID/restricted APIs', async () => {
    const res = await request(app)
      .get('/api/v1/automotive/sources')
      .set('Authorization', `Bearer ${OWNER_TOKEN}`);

    expect(res.status).toBe(200);
    const sources = res.body?.data?.sources as Array<Record<string, unknown>>;
    expect(Array.isArray(sources)).toBe(true);

    const nhtsa = sources.find((s) => s.sourceCode === 'nhtsa_vpic');
    expect(nhtsa).toBeDefined();
    expect(nhtsa?.isFreeApi).toBe(true);
    expect(nhtsa?.commercialAllowed).toBe(true);
    expect(nhtsa?.supportsBarcodeLookup).toBe(false);
    expect(nhtsa?.supportsVinDecode).toBe(true);

    const autorox = sources.find((s) => s.sourceCode === 'autorox_api');
    expect(autorox?.status).toBe('commercial_license_required');
    expect(autorox?.isFreeApi).toBe(false);

    const tecdoc = sources.find((s) => s.sourceCode === 'tecdoc_web_service');
    expect(tecdoc?.status).toBe('commercial_license_required');
    expect(tecdoc?.isFreeApi).toBe(false);

    const upcTrial = sources.find((s) => s.sourceCode === 'upcitemdb');
    expect(upcTrial?.commercialAllowed).toBe(false);

    const indianOem = sources.find((s) => s.sourceCode === 'indian_oem_reference');
    expect(indianOem?.status).toBe('reference_only');
    expect(indianOem?.isFreeApi).toBe(false);
  });

  it('keeps Autorox & TecDoc adapters dormant unless commercial credentials are configured', async () => {
    const autorox = new AutoroxAdapter();
    const tecdoc = new TecDocAdapter();

    expect(autorox.isConfigured()).toBe(false);
    expect(tecdoc.isConfigured()).toBe(false);

    const r1 = await autorox.lookupByPartOrOem({ oemNumber: '45105-KTE-911' });
    const r2 = await tecdoc.lookupByPartOrOem({ partNumber: 'F002H20361' });

    expect(r1.executed).toBe(false);
    expect(r1.products).toEqual([]);
    expect(r2.executed).toBe(false);
    expect(r2.products).toEqual([]);

    // Now configure commercial Autorox credentials and verify clean invocation
    process.env.AUTOROX_API_KEY = 'demo-commercial-key';
    process.env.AUTOROX_API_BASE_URL = 'https://api.autorox.example/v1';

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [
            {
              part_name: 'Front Brake Pad Set',
              brand: 'Maruti Suzuki Genuine',
              part_number: '55810M75J00',
              oem_number: '55810M75J00',
              category: 'Brake Systems',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', mockFetch);

    const r3 = await autorox.lookupByPartOrOem({ oemNumber: '55810M75J00' });
    expect(r3.executed).toBe(true);
    expect(r3.products[0].oem_number).toBe('55810M75J00');
    expect(r3.products[0].source).toBe('autorox_api');
  });

  it('decodes VIN and fetches models via NHTSA vPIC and flags isPartsBarcodeDatabase=false', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            Results: [
              {
                Make: 'HONDA',
                Manufacturer: 'HONDA OF AMERICA MFG., INC.',
                Model: 'Accord',
                ModelYear: '2003',
                VehicleType: 'PASSENGER CAR',
                BodyClass: 'Sedan/Saloon',
                DisplacementL: '2.4',
                FuelTypePrimary: 'Gasoline',
                PlantCountry: 'UNITED STATES (USA)',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            Results: [
              { Make_ID: 474, Make_Name: 'HONDA', Model_ID: 1861, Model_Name: 'Accord' },
              { Make_ID: 474, Make_Name: 'HONDA', Model_ID: 1863, Model_Name: 'Civic' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    vi.stubGlobal('fetch', mockFetch);

    const vinData = await decodeVinViaNhtsa('1HGCM82633A004352');
    expect(vinData.make).toBe('HONDA');
    expect(vinData.model).toBe('Accord');
    expect(vinData.modelYear).toBe('2003');
    expect(vinData.source).toBe('nhtsa_vpic');
    expect(vinData.isPartsBarcodeDatabase).toBe(false);

    const models = await getVehicleModelsByMake('Honda');
    expect(models).toHaveLength(2);
    expect(models[1].modelName).toBe('Civic');

    await expect(decodeVinViaNhtsa('BAD')).rejects.toThrow();
  });

  it('never fabricates vehicle fitments or OEM numbers on external Open Products Facts matches', async () => {
    const svc = new AutomotiveBarcodeLookupService();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL) => {
        const url = String(input);
        if (url.includes('world.openproductsfacts.org')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                status: 1,
                product: {
                  code: '8901262010016',
                  product_name: 'Castrol Activ 4T 20W-40 Engine Oil 900ml',
                  brands: 'Castrol',
                  categories: 'Automotive Engine Oil',
                  image_front_url: 'https://images.openproductsfacts.org/castrol.jpg',
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ results: { bindings: [] } }), { status: 200 })
        );
      })
    );

    const result = await svc.lookupAutomotivePart({
      barcode: '8901262010016',
      storeId: 'test-store',
    });

    expect(result.found).toBe(true);
    expect(result.matchedScope).toBe('external_barcode_api');
    expect(result.product?.product_name).toContain('Castrol Activ 4T');
    expect(result.product?.brand).toBe('Castrol');
    expect(result.product?.oem_number).toBe('');
    expect(result.product?.part_number).toBe('');
    expect(result.product?.compatible_vehicles).toEqual([]);
    expect(result.providersSkipped.some((s) => s.providerId === 'autorox_api')).toBe(true);
    expect(result.providersSkipped.some((s) => s.providerId === 'tecdoc_web_service')).toBe(true);
  });

  it('registers an automotive part with OEM/MPN/cross-refs/fitment, rejects bad GTINs, and resolves via API', async () => {
    // Corrupted check digit should fail validation cleanly
    const badRes = await request(app)
      .post('/api/v1/automotive/parts')
      .set('Authorization', `Bearer ${OWNER_TOKEN}`)
      .send({
        barcode: '8901234567893',
        product_name: 'Corrupted Barcode Part',
        category: 'Brake Systems',
      });
    expect(badRes.status).toBe(400);

    // Valid EAN-13 barcode (check digit 0)
    const createRes = await request(app)
      .post('/api/v1/automotive/parts')
      .set('Authorization', `Bearer ${OWNER_TOKEN}`)
      .send({
        barcode: '8901234567890',
        product_name: 'Bosch Front Brake Pad Set - Swift / Baleno',
        brand: 'Bosch',
        manufacturer: 'Maruti Suzuki',
        part_number: 'F002-H20-361',
        oem_number: '55810-M75J00',
        cross_references: [{ part_number: 'KBX-BP-104', brand_name: 'KBX' }],
        category: 'Brake Systems',
        is_oem: false,
        compatible_vehicles: [
          {
            make: 'Maruti Suzuki',
            model: 'Swift',
            variant: 'Petrol',
            year_from: 2018,
            year_to: 2024,
            fitment_position: 'Front Axle',
          },
        ],
        purchase_price: 540,
        selling_price: 780,
        quantity: 12,
        unit: 'Set',
        supplier_name: 'Mahalaxmi Auto Spares',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body?.data?.automotivePart?.oem_number).toBe('55810-M75J00');

    // Lookup by Barcode
    const byBarcode = await request(app)
      .get('/api/v1/automotive/barcode/8901234567890')
      .set('Authorization', `Bearer ${CASHIER_TOKEN}`);
    expect(byBarcode.status).toBe(200);
    expect(byBarcode.body?.data?.found).toBe(true);
    expect(byBarcode.body?.data?.product?.part_number).toBe('F002-H20-361');
    expect(byBarcode.body?.data?.product?.compatible_vehicles[0]?.model).toBe('Swift');

    // Lookup by unformatted OEM number
    const byOem = await request(app)
      .get('/api/v1/automotive/search?oem=55810M75J00')
      .set('Authorization', `Bearer ${OWNER_TOKEN}`);
    expect(byOem.status).toBe(200);
    expect(byOem.body?.data?.found).toBe(true);
    expect(byOem.body?.data?.matches[0]?.manufacturer).toBe('Maruti Suzuki');

    // Lookup by Cross-Reference MPN
    const byCrossRef = await request(app)
      .get('/api/v1/automotive/search?mpn=KBXBP104')
      .set('Authorization', `Bearer ${OWNER_TOKEN}`);
    expect(byCrossRef.status).toBe(200);
    expect(byCrossRef.body?.data?.found).toBe(true);

    // Enforces authentication & role checks
    const unauth = await request(app).get('/api/v1/automotive/sources');
    expect(unauth.status).toBe(401);

    const customerForbidden = await request(app)
      .post('/api/v1/automotive/parts')
      .set('Authorization', `Bearer ${CUSTOMER_TOKEN}`)
      .send({
        product_name: 'Forbidden Test Part',
        category: 'Brake Systems',
      });
    expect(customerForbidden.status).toBe(403);
  });
});
