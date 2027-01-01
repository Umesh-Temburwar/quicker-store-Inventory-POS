import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../index.js';
import {
  expandUpceToUpca,
  isRestrictedCirculationGtin,
  isValidGtinCheckDigit,
  isValidIsbn10,
  isbn10ToIsbn13,
  parseAndValidateBarcode,
} from '../utils/barcodeParser.js';
import { resolveMatchedProviderRecords } from '../services/barcode/matchingEngine.js';
import { sharedBarcodeCache } from '../services/barcode/cacheStore.js';
import { sharedRateLimiter } from '../services/barcode/rateLimiter.js';
import { sharedCircuitBreaker } from '../services/barcode/circuitBreaker.js';
import { clearProviderRuntimeOverrides } from '../services/barcode/adapters/baseAdapter.js';
import { BarcodeLookupService } from '../services/barcode/barcodeLookupService.js';
import { getEffectiveDbClient } from '../config/supabase.js';
import { normalizeUserRole } from '../middleware/authMiddleware.js';
import { OpenGtindbAdapter } from '../services/barcode/adapters/commercialAdapters.js';

const OWNER_TOKEN = 'dev-token-owner';
const STORE_B_CASHIER_TOKEN = 'dev-token-cashier-bob';
const SUPER_ADMIN_TOKEN = 'dev-token-super_admin';
const CASHIER_TOKEN = 'dev-token-cashier';
const CUSTOMER_TOKEN = 'dev-token-customer';

describe('Universal Barcode Database Engine — Parser, Matching, Adapters, Cache & API', () => {
  beforeEach(() => {
    sharedBarcodeCache.clearMemory();
    sharedRateLimiter.resetAll();
    sharedCircuitBreaker.resetAll();
    clearProviderRuntimeOverrides();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // -------------------------------------------------------------------------
  // 1. Symbology Validation & Normalization Tests
  // -------------------------------------------------------------------------
  it('validates EAN-13, EAN-8, UPC-A, and rejects corrupted check digits', () => {
    expect(isValidGtinCheckDigit('8901262010016')).toBe(true); // Amul Taaza style valid EAN-13
    expect(isValidGtinCheckDigit('8901262010015')).toBe(false);

    expect(isValidGtinCheckDigit('55123457')).toBe(true); // Valid EAN-8
    expect(isValidGtinCheckDigit('55123450')).toBe(false);

    expect(isValidGtinCheckDigit('049000042566')).toBe(true); // Valid UPC-A with leading zero
    expect(isValidGtinCheckDigit('049000042560')).toBe(false);

    const parsed = parseAndValidateBarcode('049000042566');
    expect(parsed.symbology).toBe('UPC_A');
    expect(parsed.isValid).toBe(true);
    expect(parsed.externalSearchable).toBe(true);
    expect(parsed.canonicalGtin14).toBe('00049000042566');
    expect(parsed.lookupCandidates).toContain('049000042566');
    expect(parsed.lookupCandidates).toContain('49000042566');
    expect(parsed.lookupCandidates).toContain('0049000042566');
    expect(parsed.lookupCandidates).toContain('00049000042566');
  });

  it('expands UPC-E to valid UPC-A and validates ISBN-10 / ISBN-13', () => {
    const expanded = expandUpceToUpca('04252614');
    expect(expanded).toBe('042100005264');
    expect(isValidGtinCheckDigit(expanded!)).toBe(true);

    const upceParsed = parseAndValidateBarcode('04252614', 'UPC_E');
    expect(upceParsed.symbology).toBe('UPC_E');
    expect(upceParsed.isValid).toBe(true);
    expect(upceParsed.lookupCandidates).toContain('042100005264');

    expect(isValidIsbn10('0306406152')).toBe(true);
    expect(isValidIsbn10('043942089X')).toBe(true);
    expect(isValidIsbn10('0306406150')).toBe(false);
    expect(isbn10ToIsbn13('0306406152')).toBe('9780306406157');

    const isbnParsed = parseAndValidateBarcode('0-306-40615-2');
    expect(isbnParsed.symbology).toBe('ISBN_10');
    expect(isbnParsed.isbn13).toBe('9780306406157');
    expect(isbnParsed.externalSearchable).toBe(true);
  });

  it('extracts GTIN, batch, and expiry from GS1-128 & GS1 Digital Link, while blocking internal/variable codes', () => {
    const gs1 = parseAndValidateBarcode('(01)08901262010016(17)271231(10)BATCH42(21)SN998');
    expect(gs1.symbology).toBe('GS1_128');
    expect(gs1.isValid).toBe(true);
    expect(gs1.externalSearchable).toBe(true);
    expect(gs1.gs1Data?.batchNo).toBe('BATCH42');
    expect(gs1.gs1Data?.expiryDate).toBe('2027-12-31');
    expect(gs1.gs1Data?.serialNumber).toBe('SN998');

    const dl = parseAndValidateBarcode('https://id.gs1.org/01/08901262010016/10/LOT9/17/280200');
    expect(dl.symbology).toBe('GS1_DIGITAL_LINK');
    expect(dl.isValid).toBe(true);
    expect(dl.gs1Data?.batchNo).toBe('LOT9');
    expect(dl.gs1Data?.expiryDate).toBe('2028-02-29'); // leap year day 00 -> Feb 29

    // Restricted variable weight & internal SKUs must NOT be sent externally
    expect(isRestrictedCirculationGtin('2012345678903')).toBe(true);
    expect(isRestrictedCirculationGtin('049000042566')).toBe(false); // Valid NS-0 UPC-A!
    expect(isRestrictedCirculationGtin('28901262010010')).toBe(false); // Valid GTIN-14 case pack indicator 2!

    const internalCode = parseAndValidateBarcode('INT-DAIRY-101');
    expect(internalCode.externalSearchable).toBe(false);

    const plainUrlQr = parseAndValidateBarcode('https://example.com/menu');
    expect(plainUrlQr.symbology).toBe('QR_CODE');
    expect(plainUrlQr.externalSearchable).toBe(false);
  });

  // -------------------------------------------------------------------------
  // 2. Smart Product Matching & Conflict / Variant Isolation Tests
  // -------------------------------------------------------------------------
  it('scores agreement higher and preserves conflicting pack-size variants without illegal merging', () => {
    const parsed = parseAndValidateBarcode('8901262010016');
    const resolved = resolveMatchedProviderRecords(
      [
        {
          sourceCode: 'open_food_facts',
          displayName: 'Open Food Facts',
          licenseClass: 'B',
          sourceLicense: 'ODbL 1.0',
          attributionText: 'Contains data from Open Food Facts',
          commercialAllowed: true,
          fetchedAt: new Date().toISOString(),
          confidenceScore: 0,
          product: {
            barcode: '8901262010016',
            product_name: 'Amul Taaza Toned Milk 500 ml',
            brand: 'Amul',
            category: 'Dairy',
            description: 'Toned Milk',
            image_url: 'https://images.openfoodfacts.org/amul500.jpg',
            manufacturer: 'GCMMF',
            country: 'India',
            quantity: '500 ml',
            unit: 'ml',
            ingredients: ['Milk'],
            nutrition: {},
            attributes: {},
            source: 'open_food_facts',
            source_url: 'https://world.openfoodfacts.org/product/8901262010016',
            source_license: 'ODbL 1.0',
            verified: false,
            confidence_score: 0,
          },
        },
        {
          sourceCode: 'upcitemdb',
          displayName: 'UPCitemdb',
          licenseClass: 'C',
          sourceLicense: 'Commercial',
          attributionText: null,
          commercialAllowed: true,
          fetchedAt: new Date().toISOString(),
          confidenceScore: 0,
          product: {
            barcode: '8901262010016',
            product_name: 'Amul Taaza Toned Milk 1 Litre',
            brand: 'Amul',
            category: 'Dairy',
            description: '',
            image_url: '',
            manufacturer: '',
            country: '',
            quantity: '1 Litre',
            unit: 'L',
            ingredients: [],
            nutrition: {},
            attributes: {},
            source: 'upcitemdb',
            source_url: '',
            source_license: 'Commercial',
            verified: false,
            confidence_score: 0,
          },
        },
      ],
      parsed
    );

    expect(resolved.primary?.product_name).toBe('Amul Taaza Toned Milk 500 ml');
    expect(resolved.sourceRecords).toHaveLength(2);
    // 500 ml vs 1 Litre (1000 ml) mismatch must be flagged as conflicting instead of merged!
    expect(resolved.conflictingRecords).toHaveLength(1);
    expect(resolved.conflictingRecords[0].sourceCode).toBe('upcitemdb');
  });

  // -------------------------------------------------------------------------
  // 3. Mocked External Provider Lookup, Timeout, Rate Limit & Cache Hits
  // -------------------------------------------------------------------------
  it('routes industry lookups to eligible providers, isolates timeouts/429s, and hits response cache on repeat', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('openfoodfacts.org')) {
        return new Response(
          JSON.stringify({
            status: 1,
            code: '8901262010016',
            product: {
              code: '8901262010016',
              product_name: 'Amul Taaza Toned Milk',
              brands: 'Amul',
              categories: 'Dairy, Milk',
              quantity: '500 ml',
              product_quantity_unit: 'ml',
              image_front_url: 'https://images.openfoodfacts.org/amul.jpg',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('query.wikidata.org')) {
        const err = new Error('Simulated timeout');
        err.name = 'AbortError';
        throw err;
      }
      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    const engine = new BarcodeLookupService();
    const first = await engine.lookupBarcode({
      barcode: '8901262010016',
      industryHint: 'grocery',
      preferExternal: true,
    });

    expect(first.found).toBe(true);
    expect(first.matchedScope).toBe('external_api');
    expect(first.cacheHit).toBe(false);
    expect(first.product?.product_name).toBe('Amul Taaza Toned Milk');
    expect(first.product?.source).toBe('open_food_facts');
    expect(first.product?.source_license).toContain('ODbL');
    // Irrelevant pharma/books adapters must NOT have been queried for grocery!
    expect(first.providersQueried).toContain('open_food_facts');
    expect(first.providersQueried).not.toContain('openfda_ndc');
    expect(first.providersQueried).not.toContain('open_library');

    const callCountAfterFirst = fetchMock.mock.calls.length;

    // Second lookup must return immediately from response cache with zero extra HTTP calls
    const second = await engine.lookupBarcode({
      barcode: '8901262010016',
      industryHint: 'grocery',
      preferExternal: true,
    });
    expect(second.found).toBe(true);
    expect(second.matchedScope).toBe('cache');
    expect(second.cacheHit).toBe(true);
    expect(fetchMock.mock.calls.length).toBe(callCountAfterFirst);
  });

  it('handles HTTP 429 quota exceeded and pharma NDC lookups cleanly', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('api.fda.gov/drug/ndc.json')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                brand_name: 'Tylenol Extra Strength',
                generic_name: 'Acetaminophen',
                labeler_name: 'Johnson & Johnson',
                dosage_form: 'TABLET',
                product_type: 'HUMAN OTC DRUG',
                product_ndc: '50580-449',
                active_ingredients: [{ name: 'ACETAMINOPHEN', strength: '500 mg/1' }],
                packaging: [{ package_ndc: '50580-449-10', description: '100 TABLET in 1 BOTTLE' }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('dailymed.nlm.nih.gov')) {
        return new Response('Rate limited', {
          status: 429,
          headers: { 'retry-after': '120' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    const engine = new BarcodeLookupService();

    const pharmaRes = await engine.lookupBarcode({
      barcode: '350580449103',
      industryHint: 'pharmacy',
      preferExternal: true,
    });

    expect(pharmaRes.found).toBe(true);
    expect(pharmaRes.product?.source).toBe('openfda_ndc');
    expect(pharmaRes.product?.product_name).toContain('Tylenol');
    expect(pharmaRes.product?.ingredients).toContain('ACETAMINOPHEN 500 mg/1');

    const dailyMedStatus = engine.getAdapters().find((a) => a.id === 'dailymed')?.getRateLimitStatus();
    expect(dailyMedStatus?.isRateLimited).toBe(true);
  });

  // -------------------------------------------------------------------------
  // 4. End-to-End Express API Routes, RBAC & Manual Registration Tests
  // -------------------------------------------------------------------------
  it('enforces auth & RBAC on /api/v1/barcode, /api/v1/integrations, and /api/v1/products/search', async () => {
    // Unauthenticated rejected
    const unauth = await request(app).get('/api/v1/barcode/8901262010016');
    expect(unauth.status).toBe(401);

    // Customer role forbidden on POS barcode lookup & integrations dashboard
    const cust = await request(app)
      .get('/api/v1/integrations/status')
      .set('Authorization', `Bearer ${CUSTOMER_TOKEN}`);
    expect(cust.status).toBe(403);

    // Cashier forbidden on admin integrations dashboard toggle
    const cashierDash = await request(app)
      .patch('/api/v1/integrations/providers/wikidata')
      .set('Authorization', `Bearer ${CASHIER_TOKEN}`)
      .send({ enabled: false });
    expect(cashierDash.status).toBe(403);

    // Owner allowed on /api/v1/integrations & provider toggle
    const ownerDash = await request(app)
      .get('/api/v1/integrations')
      .set('Authorization', `Bearer ${OWNER_TOKEN}`);
    expect(ownerDash.status).toBe(200);
    expect(Array.isArray(ownerDash.body.data.providers)).toBe(true);
    expect(Array.isArray(ownerDash.body.data.providerMatrix)).toBe(true);

    const toggled = await request(app)
      .patch('/api/v1/integrations/providers/wikidata')
      .set('Authorization', `Bearer ${OWNER_TOKEN}`)
      .send({ enabled: false });
    expect(toggled.status).toBe(200);
    expect(toggled.body.data.enabled).toBe(false);
  });

  it('prioritizes internal organization catalog, tracks unknown barcodes, and registers manually via API', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));

    // 1. Scan unknown barcode -> queues in unknown barcodes & returns manualRegistrationRequired
    const unknownRes = await request(app)
      .post('/api/v1/barcode/lookup')
      .set('Authorization', `Bearer ${OWNER_TOKEN}`)
      .send({ barcode: '8901058001150', industry: 'grocery' });

    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body.data.found).toBe(false);
    expect(unknownRes.body.data.manualRegistrationRequired).toBe(true);

    const unkList = await request(app)
      .get('/api/v1/barcode/unknown')
      .set('Authorization', `Bearer ${OWNER_TOKEN}`);
    expect(unkList.status).toBe(200);
    expect(unkList.body.data.items.some((i: { normalized_barcode: string }) => i.normalized_barcode === '8901058001150')).toBe(true);

    // 2. Register manually via POST /api/v1/barcode/manual-registration
    const reg = await request(app)
      .post('/api/v1/barcode/manual-registration')
      .set('Authorization', `Bearer ${OWNER_TOKEN}`)
      .send({
        barcode: '8901058001150',
        product_name: 'Maggi 2-Minute Noodles 70g',
        brand: 'Nestle',
        category: 'Grocery',
        purchase_price: 12,
        selling_price: 14,
        quantity: 24,
        unit: 'Piece',
      });
    expect(reg.status).toBe(201);
    expect(reg.body.data.product.barcode).toBe('8901058001150');

    // 3. History & Products search endpoints respond cleanly
    const hist = await request(app)
      .get('/api/v1/barcode/history')
      .set('Authorization', `Bearer ${CASHIER_TOKEN}`);
    expect(hist.status).toBe(200);
    expect(Array.isArray(hist.body.data.items)).toBe(true);

    const prodSearch = await request(app)
      .get('/api/v1/products/search?q=Milk')
      .set('Authorization', `Bearer ${CASHIER_TOKEN}`);
    expect(prodSearch.status).toBe(200);
    expect(Array.isArray(prodSearch.body.data.items)).toBe(true);
  });

  it('normalizes Supabase profile/membership roles and keeps test DB isolated safely', () => {
    expect(normalizeUserRole('Owner')).toBe('owner');
    expect(normalizeUserRole('Store Admin')).toBe('store_admin');
    expect(normalizeUserRole('Inventory Staff')).toBe('inventory_staff');
    expect(getEffectiveDbClient('fake-jwt-token')).toBeNull();
  });

  it('never marks external API results as verified global records and supports opt-in OpenGTINDB', async () => {
    const svc = new BarcodeLookupService();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const u = String(input);
        if (u.includes('openfoodfacts.org')) {
          return new Response(
            JSON.stringify({
              status: 1,
              product: {
                code: '3017620422003',
                product_name: 'Nutella Hazelnut Spread 400g',
                brands: 'Ferrero',
              },
            }),
            { status: 200 }
          );
        }
        if (u.includes('opengtindb.org')) {
          return new Response('error=0\nname=Test Werkzeug\nvendor=Bosch\nmaincat=Hardware\n', {
            status: 200,
          });
        }
        return new Response('{}', { status: 404 });
      })
    );

    const extHit = await svc.lookupBarcode({
      barcode: '3017620422003',
      industryHint: 'grocery',
      preferExternal: true,
    });
    expect(extHit.found).toBe(true);
    expect(extHit.product?.source).toBe('open_food_facts');
    // Crucial requirement: external hits MUST NOT be falsely flagged verified: true
    expect(extHit.product?.verified).toBe(false);

    // OpenGTINDB dormant without credentials
    delete process.env.OPENGTINDB_USER_ID;
    delete process.env.OPENGTINDB_ENABLED;
    const ogAdapter = new OpenGtindbAdapter();
    expect(ogAdapter.isEnabled()).toBe(false);

    process.env.OPENGTINDB_USER_ID = 'test-user-id';
    process.env.OPENGTINDB_ENABLED = 'true';
    const ogRes = await ogAdapter.lookupBarcode({
      rawBarcode: '4006381333931',
      parsed: parseAndValidateBarcode('4006381333931'),
    });
    expect(ogRes.found).toBe(true);
    expect(ogRes.product?.product_name).toBe('Test Werkzeug');
    delete process.env.OPENGTINDB_USER_ID;
    delete process.env.OPENGTINDB_ENABLED;
  });

  it('allows cross-store global catalogue discovery between Store A and Store B while isolating store stock/prices/suppliers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));

    const STORE_A_ID = '11111111-1111-4111-8111-111111111111';
    const STORE_B_ID = '22222222-2222-4222-8222-222222222222';
    const TEST_BARCODE = '8901491101837';

    // Store A registers product privately with sensitive price, stock, and supplier
    const regStoreA = await request(app)
      .post('/api/v1/barcode/manual-registration')
      .set('Authorization', `Bearer ${OWNER_TOKEN}`)
      .send({
        barcode: TEST_BARCODE,
        product_name: 'Lay Classic Salted Chips 52g',
        brand: 'Lays',
        category: 'Snacks',
        purchase_price: 15,
        selling_price: 20,
        quantity: 80,
        supplier_name: 'CONFIDENTIAL_STORE_A_DISTRIBUTOR',
        store_id: STORE_A_ID,
      });
    expect(regStoreA.status).toBe(201);

    // Store A submits public metadata only for global verification -> starts 'pending'
    const submitRes = await request(app)
      .post('/api/v1/barcode/submit-global')
      .set('Authorization', `Bearer ${OWNER_TOKEN}`)
      .send({
        barcode: TEST_BARCODE,
        product_name: 'Lay Classic Salted Chips 52g',
        brand: 'Lays',
        category: 'Snacks',
        manufacturer: 'PepsiCo India',
        store_id: STORE_A_ID,
      });
    expect(submitRes.status).toBe(201);
    expect(submitRes.body.data.verificationStatus).toBe('pending');
    const submissionId = submitRes.body.data.id as string;

    // Unapproved pending item is NOT yet visible in Store B's global search
    const beforeApprovalSearch = await request(app)
      .get('/api/v1/barcode/global-search?q=Lay+Classic')
      .set('Authorization', `Bearer ${STORE_B_CASHIER_TOKEN}`);
    expect(beforeApprovalSearch.status).toBe(200);
    expect(beforeApprovalSearch.body.data.items).toHaveLength(0);

    // Store owner / cashier cannot self-approve; only super_admin can approve
    const forbiddenApprove = await request(app)
      .patch(`/api/v1/barcode/global-verify/${submissionId}`)
      .set('Authorization', `Bearer ${OWNER_TOKEN}`);
    expect(forbiddenApprove.status).toBe(403);

    const approveRes = await request(app)
      .patch(`/api/v1/barcode/global-verify/${submissionId}`)
      .set('Authorization', `Bearer ${SUPER_ADMIN_TOKEN}`);
    expect(approveRes.status).toBe(200);

    // Now Store B Cashier searches the same barcode
    const storeBLookup = await request(app)
      .post('/api/v1/barcode/lookup')
      .set('Authorization', `Bearer ${STORE_B_CASHIER_TOKEN}`)
      .send({ barcode: TEST_BARCODE, store_id: STORE_B_ID });

    expect(storeBLookup.status).toBe(200);
    expect(storeBLookup.body.data.found).toBe(true);
    expect(storeBLookup.body.data.matchedScope).toBe('global_catalog');
    expect(storeBLookup.body.data.product.product_name).toBe('Lay Classic Salted Chips 52g');
    expect(storeBLookup.body.data.product.verified).toBe(true);
    // CRITICAL: Store A private stock, purchase price, selling price & supplier MUST NEVER appear in Store B response!
    expect(storeBLookup.body.data.localProduct).toBeNull();
    const serialized = JSON.stringify(storeBLookup.body);
    expect(serialized).not.toContain('CONFIDENTIAL_STORE_A_DISTRIBUTOR');
    expect(serialized).not.toContain('"selling_price":20');
    expect(serialized).not.toContain('"purchase_price":15');
    expect(serialized).not.toContain('"stock_quantity":80');

    // Store B can also find it via cross-store global-search without leaking Store A secrets
    const storeBGlobalSearch = await request(app)
      .get('/api/v1/barcode/global-search?q=Lay+Classic')
      .set('Authorization', `Bearer ${STORE_B_CASHIER_TOKEN}`);
    expect(storeBGlobalSearch.status).toBe(200);
    expect(storeBGlobalSearch.body.data.items.length).toBeGreaterThanOrEqual(1);
    expect(storeBGlobalSearch.body.data.items[0].product_name).toBe('Lay Classic Salted Chips 52g');
    expect(JSON.stringify(storeBGlobalSearch.body)).not.toContain('CONFIDENTIAL_STORE_A_DISTRIBUTOR');

    // Ensure /providers never leaks backend secret environment variables
    const provRes = await request(app)
      .get('/api/v1/barcode/providers')
      .set('Authorization', `Bearer ${STORE_B_CASHIER_TOKEN}`);
    expect(provRes.status).toBe(200);
    expect(JSON.stringify(provRes.body)).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
  });
});
