import crypto from 'crypto';
import { getEffectiveDbClient, isSupabaseConfigured } from '../../config/supabase.js';
import { AppError } from '../../utils/AppError.js';
import { sanitizePostgrestSearch } from '../../utils/sanitize.js';
import {
  AUTOMOTIVE_CATEGORIES,
  AutomotiveCategory,
  AutomotiveDataSourceInfo,
  AutomotiveLookupResult,
  AutomotiveProductResponse,
  CompatibleVehicleEntry,
} from '../../types/automotive.js';
import { parseAndValidateBarcode } from '../../utils/barcodeParser.js';
import { sharedBarcodeLookupService } from '../barcode/barcodeLookupService.js';
import { AutoroxAdapter, TecDocAdapter } from './commercialAutoAdapters.js';

export function normalizePartOrOemNumber(raw?: string | null): string {
  return (raw || '').replace(/[\s\-_./]+/g, '').trim().toUpperCase();
}

export interface RegisterAutomotivePartInput {
  barcode?: string;
  product_name: string;
  brand?: string;
  manufacturer?: string;
  part_number?: string;
  oem_number?: string;
  cross_references?: Array<{ part_number: string; brand_name?: string }>;
  category: AutomotiveCategory;
  is_oem?: boolean;
  description?: string;
  image_url?: string;
  compatible_vehicles?: Array<{
    make: string;
    model: string;
    variant?: string;
    year_from?: number | null;
    year_to?: number | null;
    fitment_position?: string | null;
  }>;
  purchase_price?: number;
  selling_price?: number;
  quantity?: number;
  unit?: string;
  supplier_name?: string;
  store_id?: string;
  user_id?: string;
  accessToken?: string;
}

interface StoredAutoPartRecord {
  id: string;
  store_id: string | null;
  product_id: string | null;
  normalized_part_number: string;
  normalized_oem_number: string;
  normalized_cross_refs: string[];
  response: AutomotiveProductResponse;
}

export const REFERENCE_INDIAN_OEM_MANUFACTURERS = [
  { name: 'Hero MotoCorp', country: 'India', type: 'Two-Wheeler OEM (Reference Catalog Only)' },
  { name: 'Honda Motorcycle & Cars', country: 'Japan / India', type: 'Two-Wheeler & Car OEM (Reference Only)' },
  { name: 'Bajaj Auto', country: 'India', type: 'Two-Wheeler & 3W OEM (Reference Only)' },
  { name: 'TVS Motor Company', country: 'India', type: 'Two-Wheeler & 3W OEM (Reference Only)' },
  { name: 'Royal Enfield', country: 'India', type: 'Motorcycle OEM (Reference Only)' },
  { name: 'Suzuki Motorcycle / Suzuki', country: 'Japan / India', type: 'Motorcycle & Car OEM (Reference Only)' },
  { name: 'Yamaha Motor', country: 'Japan / India', type: 'Two-Wheeler OEM (Reference Only)' },
  { name: 'Maruti Suzuki', country: 'India', type: 'Passenger Car OEM (Reference Only)' },
  { name: 'Tata Motors', country: 'India', type: 'Car & Commercial OEM (Reference Only)' },
  { name: 'Mahindra & Mahindra', country: 'India', type: 'SUV, Commercial & Tractor OEM (Reference Only)' },
  { name: 'Bosch Automotive', country: 'Germany / India', type: 'Aftermarket & OE Supplier' },
  { name: 'UNO Minda', country: 'India', type: 'Switches, Lighting, Horns, Batteries & Filters' },
  { name: 'Exide / Amaron', country: 'India', type: 'Automotive & Two-Wheeler Batteries' },
  { name: 'MRF / CEAT / Apollo', country: 'India', type: 'Tyres & Tubes' },
  { name: 'Castrol / Gulf', country: 'Global / India', type: 'Engine Oils & Lubricants' },
] as const;

export class AutomotiveBarcodeLookupService {
  private readonly autorox = new AutoroxAdapter();
  private readonly tecdoc = new TecDocAdapter();
  private readonly inMemoryParts: StoredAutoPartRecord[] = [];

  getDataSourcesMatrix(): AutomotiveDataSourceInfo[] {
    return [
      {
        sourceCode: 'quiker_auto_catalog',
        displayName: 'QUIKER Store & Verified Automotive Catalog',
        providerType: 'internal_store',
        baseUrl: 'internal://supabase',
        isFreeApi: true,
        commercialAllowed: true,
        requiresApiKey: false,
        supportsBarcodeLookup: true,
        supportsOemLookup: true,
        supportsVinDecode: false,
        supportsVehicleFitment: true,
        sourceLicense: 'Tenant Private Inventory + Verified Quiker Reference',
        attributionText: null,
        rateLimitNotes: 'PostgreSQL indexed lookup across barcodes, OEM numbers, MPNs & fitment.',
        status: 'active',
        configured: true,
      },
      {
        sourceCode: 'nhtsa_vpic',
        displayName: 'NHTSA vPIC Vehicle API',
        providerType: 'vehicle_vin_api',
        baseUrl: 'https://vpic.nhtsa.dot.gov/api',
        isFreeApi: true,
        commercialAllowed: true,
        requiresApiKey: false,
        supportsBarcodeLookup: false,
        supportsOemLookup: false,
        supportsVinDecode: true,
        supportsVehicleFitment: false,
        sourceLicense: 'U.S. Government Public Open Data',
        attributionText: 'Vehicle specs & VIN data provided by NHTSA vPIC API.',
        rateLimitNotes: 'Free & keyless; NOT a retail spare-parts barcode API (vehicle specs & safety parts only).',
        status: 'active',
        configured: true,
      },
      {
        sourceCode: 'open_products_facts',
        displayName: 'Open Products Facts',
        providerType: 'barcode_open',
        baseUrl: 'https://world.openproductsfacts.org',
        isFreeApi: true,
        commercialAllowed: true,
        requiresApiKey: false,
        supportsBarcodeLookup: true,
        supportsOemLookup: false,
        supportsVinDecode: false,
        supportsVehicleFitment: false,
        sourceLicense: 'ODbL 1.0 / DbCL 1.0 / CC-BY-SA 3.0 (images)',
        attributionText: 'Contains data from Open Products Facts, available under ODbL.',
        rateLimitNotes: '~20 req/min with custom User-Agent; limited coverage for packaged auto accessories.',
        status: 'active',
        configured: true,
      },
      {
        sourceCode: 'wikidata',
        displayName: 'Wikidata Knowledge Graph (P3962)',
        providerType: 'barcode_open',
        baseUrl: 'https://query.wikidata.org',
        isFreeApi: true,
        commercialAllowed: true,
        requiresApiKey: false,
        supportsBarcodeLookup: true,
        supportsOemLookup: false,
        supportsVinDecode: false,
        supportsVehicleFitment: false,
        sourceLicense: 'CC0 1.0 Universal (Public Domain)',
        attributionText: 'Metadata sourced from Wikidata (CC0 1.0).',
        rateLimitNotes: 'Custom User-Agent required; ~5 concurrent queries max.',
        status: 'active',
        configured: true,
      },
      {
        sourceCode: 'upcitemdb',
        displayName: 'UPCitemdb',
        providerType: 'barcode_commercial',
        baseUrl: 'https://api.upcitemdb.com',
        isFreeApi: false,
        commercialAllowed: Boolean((process.env.UPCITEMDB_API_KEY || '').trim()),
        requiresApiKey: false,
        supportsBarcodeLookup: true,
        supportsOemLookup: false,
        supportsVinDecode: false,
        supportsVehicleFitment: false,
        sourceLicense: 'Evaluation Trial (100/day, 6/min) or Paid DEV/PRO Plan',
        attributionText: 'Product data via UPCitemdb.',
        rateLimitNotes: 'Packaged lubricants/batteries/accessories (no vehicle fitment matrix).',
        status: (process.env.UPCITEMDB_API_KEY || '').trim() ? 'active' : 'evaluation_only',
        configured: Boolean((process.env.UPCITEMDB_API_KEY || '').trim()) || process.env.UPCITEMDB_ENABLE_TRIAL === 'true',
      },
      {
        sourceCode: 'ean_search',
        displayName: 'EAN-Search API',
        providerType: 'barcode_commercial',
        baseUrl: 'https://api.ean-search.org',
        isFreeApi: false,
        commercialAllowed: true,
        requiresApiKey: true,
        supportsBarcodeLookup: true,
        supportsOemLookup: false,
        supportsVinDecode: false,
        supportsVehicleFitment: false,
        sourceLicense: 'Commercial Subscription (€19/mo+)',
        attributionText: null,
        rateLimitNotes: 'No permanent free API tier.',
        status: (process.env.EAN_SEARCH_API_KEY || '').trim() ? 'active' : 'commercial_license_required',
        configured: Boolean((process.env.EAN_SEARCH_API_KEY || '').trim()),
      },
      {
        sourceCode: 'autorox_api',
        displayName: 'Autorox Spares & Vehicle Catalog API',
        providerType: 'automotive_epc_paid',
        baseUrl: 'https://www.autorox.ai/developers-api',
        isFreeApi: false,
        commercialAllowed: true,
        requiresApiKey: true,
        supportsBarcodeLookup: false,
        supportsOemLookup: true,
        supportsVinDecode: true,
        supportsVehicleFitment: true,
        sourceLicense: 'Commercial Partner Quote Required (No Free Public API)',
        attributionText: 'Automotive catalog via Autorox.',
        rateLimitNotes: '500k+ Indian spares & 25k+ vehicle variants; activates only when AUTOROX_API_KEY & BASE_URL are set.',
        status: this.autorox.isConfigured() ? 'active' : 'commercial_license_required',
        configured: this.autorox.isConfigured(),
      },
      {
        sourceCode: 'tecdoc_web_service',
        displayName: 'TecDoc / TecAlliance Web Service',
        providerType: 'automotive_epc_paid',
        baseUrl: 'https://webservice.tecalliance.services',
        isFreeApi: false,
        commercialAllowed: true,
        requiresApiKey: true,
        supportsBarcodeLookup: true,
        supportsOemLookup: true,
        supportsVinDecode: true,
        supportsVehicleFitment: true,
        sourceLicense: 'TecAlliance Annual Commercial License Required (No Free Public API)',
        attributionText: 'Data by TecDoc / TecAlliance.',
        rateLimitNotes: 'Activates only when TECDOC_API_KEY, TECDOC_PROVIDER_ID & TECDOC_SERVICE_URL are set.',
        status: this.tecdoc.isConfigured() ? 'active' : 'commercial_license_required',
        configured: this.tecdoc.isConfigured(),
      },
      {
        sourceCode: 'indian_oem_reference',
        displayName: 'Indian OEM Reference Catalogs (Hero, Honda, Bajaj, TVS, Royal Enfield, Suzuki, Yamaha, Maruti Suzuki, Tata, Mahindra)',
        providerType: 'oem_reference_only',
        baseUrl: 'internal://oem-reference',
        isFreeApi: false,
        commercialAllowed: false,
        requiresApiKey: false,
        supportsBarcodeLookup: false,
        supportsOemLookup: true,
        supportsVinDecode: false,
        supportsVehicleFitment: true,
        sourceLicense: 'Proprietary Manufacturer IP — Reference Only (No Official Free APIs)',
        attributionText: null,
        rateLimitNotes: 'No free public REST APIs exist; unauthorized scraping disabled. Supported via store/distributor entry & PDF import.',
        status: 'reference_only',
        configured: false,
      },
    ];
  }

  /**
   * 12-step Automotive Barcode, OEM, MPN & Manufacturer Lookup Workflow.
   */
  async lookupAutomotivePart(input: {
    barcode?: string;
    oemNumber?: string;
    partNumber?: string;
    manufacturer?: string;
    query?: string;
    category?: AutomotiveCategory;
    storeId?: string;
    userId?: string;
    accessToken?: string;
  }): Promise<AutomotiveLookupResult> {
    const cleanBarcodeInput = (input.barcode || '').trim();
    const parsedBarcode = cleanBarcodeInput ? parseAndValidateBarcode(cleanBarcodeInput) : null;
    const normOem = normalizePartOrOemNumber(input.oemNumber);
    const normPart = normalizePartOrOemNumber(input.partNumber);
    const textQuery = (input.query || '').trim();
    const mfrQuery = (input.manufacturer || '').trim();

    const providersQueried: string[] = ['quiker_auto_catalog'];
    const providersSkipped: Array<{ providerId: string; reason: string }> = [];

    // 1. Validate retail barcode if passed solely as a numeric GTIN
    if (cleanBarcodeInput && parsedBarcode && !parsedBarcode.isValid && parsedBarcode.identifierType === 'INVALID') {
      return {
        found: false,
        matchedScope: 'not_found',
        product: null,
        matches: [],
        crossReferences: [],
        providersQueried: [],
        providersSkipped: [{ providerId: 'all_external', reason: parsedBarcode.validationReason || 'Invalid barcode check digit' }],
        manualRegistrationRequired: true,
        note: parsedBarcode.validationReason,
      };
    }

    // 2. Search internal automotive_parts (DB when configured, else in-memory store list)
    const internalMatches = await this.searchInternalAutomotiveParts({
      candidates: parsedBarcode?.lookupCandidates || [],
      normOem,
      normPart,
      manufacturer: mfrQuery,
      query: textQuery,
      category: input.category,
      storeId: input.storeId,
      accessToken: input.accessToken,
    });

    if (internalMatches.length > 0) {
      return {
        found: true,
        matchedScope: 'automotive_catalog',
        product: internalMatches[0].response,
        matches: internalMatches.map((m) => m.response),
        crossReferences: internalMatches[0].normalized_cross_refs.map((ref) => ({
          partNumber: ref,
          brand: internalMatches[0].response.brand,
          referenceType: 'aftermarket_equivalent',
          verified: internalMatches[0].response.verified,
        })),
        providersQueried,
        providersSkipped,
        manualRegistrationRequired: false,
      };
    }

    // 3. Search commercial automotive adapters ONLY if legitimately configured
    for (const adapter of [this.autorox, this.tecdoc]) {
      const res = await adapter.lookupByPartOrOem({
        barcode: parsedBarcode?.cleanCode || cleanBarcodeInput || undefined,
        oemNumber: input.oemNumber,
        partNumber: input.partNumber || textQuery || undefined,
      });
      if (!res.executed) {
        providersSkipped.push({ providerId: adapter.id, reason: res.reason || 'Not licensed' });
      } else {
        providersQueried.push(adapter.id);
        if (res.products.length > 0) {
          return {
            found: true,
            matchedScope: 'external_barcode_api',
            product: res.products[0],
            matches: res.products,
            crossReferences: [],
            providersQueried,
            providersSkipped,
            manualRegistrationRequired: false,
          };
        }
      }
    }

    // 4. If valid retail GTIN barcode exists, run Universal Barcode Lookup Engine routed to auto_parts
    if (cleanBarcodeInput && parsedBarcode) {
      const universalRes = await sharedBarcodeLookupService.lookupBarcode({
        barcode: cleanBarcodeInput,
        storeId: input.storeId,
        userId: input.userId,
        accessToken: input.accessToken,
        industryHint: 'auto_parts',
        categoryHint: input.category || 'Car Spare Parts',
      });

      providersQueried.push(...universalRes.providersQueried);
      providersSkipped.push(...universalRes.providersSkipped);

      if (universalRes.found && universalRes.product) {
        const std = universalRes.product;
        const autoProduct: AutomotiveProductResponse = {
          barcode: std.barcode,
          product_name: std.product_name,
          brand: std.brand,
          manufacturer: std.manufacturer || std.brand,
          part_number: typeof std.attributes?.mpn === 'string' ? std.attributes.mpn : '',
          oem_number: typeof std.attributes?.oem === 'string' ? std.attributes.oem : '',
          category: input.category || std.category || 'OEM & Aftermarket Accessories',
          image_url: std.image_url,
          compatible_vehicles: [], // Never fabricate fitment when barcode API doesn't supply verified compatibility
          description: std.description,
          source: std.source,
          source_url: std.source_url,
          source_license: std.source_license,
          verified: std.verified,
        };

        return {
          found: true,
          matchedScope:
            universalRes.matchedScope === 'organization_inventory'
              ? 'organization_inventory'
              : universalRes.matchedScope === 'global_catalog'
              ? 'global_catalog'
              : 'external_barcode_api',
          product: autoProduct,
          matches: [autoProduct],
          crossReferences: [],
          providersQueried: Array.from(new Set(providersQueried)),
          providersSkipped,
          manualRegistrationRequired: false,
        };
      }
    }

    return {
      found: false,
      matchedScope: 'not_found',
      product: null,
      matches: [],
      crossReferences: [],
      providersQueried: Array.from(new Set(providersQueried)),
      providersSkipped,
      manualRegistrationRequired: true,
      note: 'No free barcode/OEM source matched this spare part. Register it manually with OEM/MPN & compatible vehicles.',
    };
  }

  private async searchInternalAutomotiveParts(filters: {
    candidates: string[];
    normOem: string;
    normPart: string;
    manufacturer: string;
    query: string;
    category?: string;
    storeId?: string;
    accessToken?: string;
  }): Promise<StoredAutoPartRecord[]> {
    const qLower = filters.query.toLowerCase();
    const mfrLower = filters.manufacturer.toLowerCase();
    const db = getEffectiveDbClient(filters.accessToken);

    if (!isSupabaseConfigured() || !db) {
      return this.inMemoryParts.filter((rec) => {
        if (rec.store_id && filters.storeId && rec.store_id !== filters.storeId && !rec.response.verified) {
          return false;
        }
        if (filters.category && rec.response.category !== filters.category) return false;
        if (mfrLower && !rec.response.manufacturer.toLowerCase().includes(mfrLower) && !rec.response.brand.toLowerCase().includes(mfrLower)) {
          return false;
        }
        if (filters.candidates.length > 0 && filters.candidates.includes(rec.response.barcode.toUpperCase())) {
          return true;
        }
        if (filters.normOem && (rec.normalized_oem_number === filters.normOem || rec.normalized_cross_refs.includes(filters.normOem))) {
          return true;
        }
        if (filters.normPart && (rec.normalized_part_number === filters.normPart || rec.normalized_cross_refs.includes(filters.normPart))) {
          return true;
        }
        if (qLower) {
          const normQ = normalizePartOrOemNumber(filters.query);
          return (
            rec.response.product_name.toLowerCase().includes(qLower) ||
            rec.response.brand.toLowerCase().includes(qLower) ||
            rec.response.manufacturer.toLowerCase().includes(qLower) ||
            (normQ.length >= 3 && (rec.normalized_part_number.includes(normQ) || rec.normalized_oem_number.includes(normQ)))
          );
        }
        return Boolean(mfrLower && !filters.candidates.length && !filters.normOem && !filters.normPart && !qLower);
      });
    }

    let q = db
      .from('automotive_parts')
      .select(
        '*, fitments:automotive_vehicle_fitments(make_name, model_name, variant_name, year_from, year_to, fitment_position, verified), cross_refs:automotive_cross_references(reference_part_number, normalized_reference_number, brand_name, reference_type, verified)'
      )
      .limit(25);

    if (filters.storeId) {
      q = q.or(`is_public_reference.eq.true,store_id.eq.${filters.storeId}`);
    } else {
      q = q.eq('is_public_reference', true);
    }

    if (filters.category) {
      q = q.eq('category', filters.category);
    }
    if (filters.manufacturer) {
      const safeMfr = sanitizePostgrestSearch(filters.manufacturer);
      if (safeMfr) q = q.ilike('manufacturer', `%${safeMfr}%`);
    }
    if (filters.candidates.length > 0) {
      q = q.in('barcode', filters.candidates);
    } else if (filters.normOem) {
      q = q.eq('normalized_oem_number', filters.normOem);
    } else if (filters.normPart) {
      q = q.eq('normalized_part_number', filters.normPart);
    } else if (filters.query) {
      const safeQ = sanitizePostgrestSearch(filters.query);
      if (safeQ) {
        q = q.or(`product_name.ilike.%${safeQ}%,part_number.ilike.%${safeQ}%,oem_number.ilike.%${safeQ}%,brand.ilike.%${safeQ}%`);
      }
    }

    const { data } = await q;
    return (data || []).map((row: Record<string, unknown>) => {
      const fitments = Array.isArray(row.fitments)
        ? (row.fitments as Array<Record<string, unknown>>).map((f) => ({
            make: String(f.make_name || ''),
            model: String(f.model_name || ''),
            variant: f.variant_name ? String(f.variant_name) : undefined,
            year_from: f.year_from != null ? Number(f.year_from) : null,
            year_to: f.year_to != null ? Number(f.year_to) : null,
            fitment_position: f.fitment_position ? String(f.fitment_position) : null,
            verified: Boolean(f.verified),
          }))
        : [];
      const crossRefs = Array.isArray(row.cross_refs)
        ? (row.cross_refs as Array<Record<string, unknown>>).map((c) => String(c.normalized_reference_number || ''))
        : [];

      const response: AutomotiveProductResponse = {
        barcode: String(row.barcode || ''),
        product_name: String(row.product_name || ''),
        brand: String(row.brand || ''),
        manufacturer: String(row.manufacturer || ''),
        part_number: String(row.part_number || ''),
        oem_number: String(row.oem_number || ''),
        category: String(row.category || 'Car Spare Parts'),
        image_url: String(row.image_url || ''),
        compatible_vehicles: fitments,
        description: String(row.description || ''),
        source: String(row.source_code || 'quiker_auto_catalog'),
        source_url: String(row.source_url || ''),
        source_license: String(row.source_license || 'Tenant Private Inventory'),
        verified: Boolean(row.verified),
      };

      return {
        id: String(row.id),
        store_id: row.store_id ? String(row.store_id) : null,
        product_id: row.product_id ? String(row.product_id) : null,
        normalized_part_number: String(row.normalized_part_number || ''),
        normalized_oem_number: String(row.normalized_oem_number || ''),
        normalized_cross_refs: crossRefs,
        response,
      };
    });
  }

  async registerAutomotivePart(input: RegisterAutomotivePartInput): Promise<{
    automotivePart: AutomotiveProductResponse;
    id: string;
    productId: string | null;
  }> {
    const storeId = await sharedBarcodeLookupService.resolveStoreIdForUser(input.user_id, input.store_id, input.accessToken);
    const parsedBarcode = input.barcode ? parseAndValidateBarcode(input.barcode) : null;
    if (parsedBarcode && parsedBarcode.identifierType === 'INVALID') {
      throw new AppError(parsedBarcode.validationReason || 'Invalid barcode', 400, 'INVALID_BARCODE');
    }

    const cleanBarcode = parsedBarcode?.cleanCode || (input.barcode || '').trim();
    const normPart = normalizePartOrOemNumber(input.part_number);
    const normOem = normalizePartOrOemNumber(input.oem_number);
    const compat: CompatibleVehicleEntry[] = (input.compatible_vehicles || []).map((v) => ({
      make: v.make.trim(),
      model: v.model.trim(),
      variant: v.variant?.trim(),
      year_from: v.year_from ?? null,
      year_to: v.year_to ?? null,
      fitment_position: v.fitment_position ?? null,
      verified: true,
    }));

    const response: AutomotiveProductResponse = {
      barcode: cleanBarcode,
      product_name: input.product_name.trim(),
      brand: input.brand?.trim() || '',
      manufacturer: input.manufacturer?.trim() || input.brand?.trim() || '',
      part_number: input.part_number?.trim() || '',
      oem_number: input.oem_number?.trim() || '',
      category: input.category,
      image_url: input.image_url?.trim() || '',
      compatible_vehicles: compat,
      description: input.description?.trim() || '',
      source: 'quiker_auto_catalog',
      source_url: '',
      source_license: 'Tenant Private Inventory',
      verified: true,
    };

    const db = getEffectiveDbClient(input.accessToken);
    if (!isSupabaseConfigured() || !db) {
      const id = crypto.randomUUID();
      const productId = input.selling_price ? crypto.randomUUID() : null;
      this.inMemoryParts.unshift({
        id,
        store_id: storeId || 'local-store',
        product_id: productId,
        normalized_part_number: normPart,
        normalized_oem_number: normOem,
        normalized_cross_refs: (input.cross_references || []).map((c) => normalizePartOrOemNumber(c.part_number)),
        response,
      });
      return { automotivePart: response, id, productId };
    }

    if (!storeId) {
      throw new AppError('Authorized store workspace is required.', 400, 'STORE_REQUIRED');
    }

    let productId: string | null = null;
    if (input.selling_price && input.selling_price > 0) {
      const { data: prodRow } = await db
        .from('products')
        .insert([
          {
            store_id: storeId,
            name: response.product_name,
            brand: response.brand || null,
            category: response.category,
            sku: response.part_number || response.oem_number || null,
            barcode: cleanBarcode || null,
            purchase_price: input.purchase_price ?? 0,
            selling_price: input.selling_price,
            stock_quantity: input.quantity ?? 0,
            unit: input.unit || 'Piece',
            image_url: response.image_url || null,
            is_active: true,
          },
        ])
        .select('id')
        .single();
      productId = prodRow?.id || null;
    }

    const { data: autoRow, error: autoErr } = await db
      .from('automotive_parts')
      .insert([
        {
          store_id: storeId,
          product_id: productId,
          barcode: cleanBarcode || null,
          normalized_gtin: parsedBarcode?.canonicalGtin14 || null,
          product_name: response.product_name,
          brand: response.brand || null,
          manufacturer: response.manufacturer || null,
          part_number: response.part_number || null,
          normalized_part_number: normPart || null,
          oem_number: response.oem_number || null,
          normalized_oem_number: normOem || null,
          category: response.category,
          is_oem: Boolean(input.is_oem),
          description: response.description || null,
          image_url: response.image_url || null,
          source_code: 'quiker_auto_catalog',
          source_license: 'Tenant Private Inventory',
          verified: true,
        },
      ])
      .select('id')
      .single();

    if (autoErr || !autoRow) {
      throw new AppError(autoErr?.message || 'Failed to save automotive part', 400, 'AUTO_PART_SAVE_FAILED', autoErr);
    }

    if (cleanBarcode) {
      await db.from('automotive_part_barcodes').upsert(
        [
          {
            automotive_part_id: autoRow.id,
            barcode: cleanBarcode,
            normalized_gtin: parsedBarcode?.canonicalGtin14 || null,
            symbology: parsedBarcode?.symbology || 'EAN_13',
            is_primary: true,
          },
        ],
        { onConflict: 'automotive_part_id,barcode' }
      );
    }

    if (normOem) {
      await db.from('automotive_oem_numbers').upsert(
        [
          {
            automotive_part_id: autoRow.id,
            oem_number: response.oem_number,
            normalized_oem_number: normOem,
            is_primary: true,
          },
        ],
        { onConflict: 'automotive_part_id,normalized_oem_number' }
      );
    }

    if (input.cross_references && input.cross_references.length > 0) {
      await db.from('automotive_cross_references').upsert(
        input.cross_references.map((c) => ({
          automotive_part_id: autoRow.id,
          reference_part_number: c.part_number.trim(),
          normalized_reference_number: normalizePartOrOemNumber(c.part_number),
          brand_name: c.brand_name?.trim() || null,
          verified: true,
          source_code: 'quiker_auto_catalog',
        })),
        { onConflict: 'automotive_part_id,normalized_reference_number' }
      );
    }

    if (compat.length > 0) {
      await db.from('automotive_vehicle_fitments').insert(
        compat.map((v) => ({
          automotive_part_id: autoRow.id,
          make_name: v.make,
          model_name: v.model,
          variant_name: v.variant || null,
          year_from: v.year_from ?? null,
          year_to: v.year_to ?? null,
          fitment_position: v.fitment_position || null,
          verified: true,
          source_code: 'quiker_auto_catalog',
        }))
      );
    }

    return { automotivePart: response, id: autoRow.id, productId };
  }

  getCategoriesAndManufacturers() {
    return {
      categories: AUTOMOTIVE_CATEGORIES,
      manufacturers: REFERENCE_INDIAN_OEM_MANUFACTURERS,
    };
  }
}

export const sharedAutomotiveBarcodeService = new AutomotiveBarcodeLookupService();
