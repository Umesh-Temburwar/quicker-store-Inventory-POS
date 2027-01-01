/**
 * Yogeshwari Dairy Shop ERP - Barcode Lookup & Resolution Service
 * 
 * Provides robust barcode lookup with:
 * - Leading zero normalization (e.g. '890610501822' <-> '0890610501822')
 * - Direct Supabase table queries on `product_barcodes` and `products`
 * - Fallback to RPC function `fn_search_product_by_barcode`
 * - Consistent mapping to `Product` model
 */

import { supabase } from './supabase';
import { getApiBaseUrl } from './apiBase';
import { sanitizePostgrestSearch } from './sanitize';
import {
  PRODUCT_BARCODE_SELECT_COLS,
  PRODUCT_CATALOGUE_SELECT_COLS
} from './supabaseColumns';
import { Product, ProductCategory, ProductUnit } from '../types';
import { validateBarcode, BarcodeValidationResult } from '../utils/barcodeChecksum';

export interface Gs1ExtractedMetadata {
  gtin?: string;
  batchNo?: string;
  expiryDate?: string;
  mfgDate?: string;
  serialNumber?: string;
  count?: number;
  netWeightKg?: number;
}

export interface MatchedSourceSummary {
  sourceCode: string;
  displayName: string;
  productName: string;
  brand?: string;
  imageUrl?: string;
  sourceLicense: string;
  verified: boolean;
  confidenceScore: number;
}

export interface BarcodeSearchResult {
  found: boolean;
  product: Product | null;
  barcode: string;
  source: 'product_barcodes' | 'products' | 'rpc' | 'local' | 'catalogue';
  validation?: BarcodeValidationResult;
  externalSource?: string;
  externalLicense?: string;
  confidenceScore?: number;
  verified?: boolean;
  matchedScope?: string;
  manufacturer?: string;
  matchedSources?: MatchedSourceSummary[];
  providersQueried?: string[];
  attributes?: Record<string, string | number | boolean | string[]>;
  gs1Data?: Gs1ExtractedMetadata | null;
  backendError?: string;
  backendHttpStatus?: number;
}

const SOURCE_LABELS: Record<string, string> = {
  internal_catalog: 'QUIKER Global Catalogue',
  open_food_facts: 'Open Food Facts',
  open_beauty_facts: 'Open Beauty Facts',
  open_products_facts: 'Open Products Facts',
  open_pet_food_facts: 'Open Pet Food Facts',
  wikidata: 'Wikidata',
  openfda_ndc: 'openFDA NDC',
  dailymed: 'DailyMed',
  open_library: 'Open Library',
  google_books: 'Google Books',
  upcitemdb: 'UPCitemdb',
  barcode_lookup: 'Barcode Lookup',
  ean_search: 'EAN-Search',
  go_upc: 'Go-UPC',
  opengtindb: 'OpenGTINDB',
};

export function formatBarcodeSourceLabel(
  sourceCode?: string,
  matchedScope?: string
): string {
  if (matchedScope === 'organization_inventory' || sourceCode === 'products' || sourceCode === 'product_barcodes' || sourceCode === 'local') {
    return 'Your Store Inventory';
  }
  if (matchedScope === 'global_catalog' || sourceCode === 'catalogue') {
    return 'QUIKER Global Catalogue';
  }
  if (sourceCode && SOURCE_LABELS[sourceCode]) {
    return SOURCE_LABELS[sourceCode];
  }
  return sourceCode || 'QUIKER Global Catalogue';
}

/**
 * PHASE 110 — a STATE catalogue search result enriched with non-identifying
 * availability metadata. The server NEVER returns another state's products, so
 * `regionScope` is scoped to the caller's own business state only:
 *   own_store / same_city / same_district / same_state.
 * `same_country` / `global` are retained as legacy union members ONLY for
 * backward compatibility with cached payloads; they are never produced by the
 * Phase 110 RPCs (world-wide / country-wide fallback removed).
 */
export interface GlobalCatalogueProduct extends Product {
  regionScope?: 'own_store' | 'same_city' | 'same_district' | 'same_state' | 'same_country' | 'global';
  matchRank?: number;
  contributionCount?: number;
  contributionCountry?: string;
  contributionState?: string;
  contributionCity?: string;
}

/**
 * PHASE 107 / 110 — client-side mirror of public.fn_is_publishable_barcode():
 * only valid GS1 numeric barcodes (EAN-8/UPC-12/EAN-13/GTIN-14 with a correct
 * check digit) or genuine alphanumeric manufacturer codes may be published to the
 * shared STATE catalogue. Store-generated internal / variable-weight barcodes
 * (GS1 prefix '2') are rejected so they are NEVER published to the catalogue.
 */
export function isPublishableBarcode(rawBarcode: string): boolean {
  const code = (rawBarcode || '').trim().toUpperCase();
  if (!code) return false;

  if (/^\d+$/.test(code)) {
    if (![8, 12, 13, 14].includes(code.length)) return false;
    // GS1 restricted-distribution / variable-weight / internal prefixes
    if (code.startsWith('2') || code.startsWith('02') || code.startsWith('20') || code.startsWith('22')) {
      return false;
    }
    let sum = 0;
    const len = code.length;
    for (let i = 0; i < len - 1; i++) {
      const digit = parseInt(code[i], 10);
      const dist = len - (i + 1); // distance from the check digit
      sum += dist % 2 === 1 ? digit * 3 : digit * 1;
    }
    const check = (10 - (sum % 10)) % 10;
    return check === parseInt(code[len - 1], 10);
  }

  if (/^[A-Z0-9\-_]{6,32}$/.test(code)) {
    if (/^(INT|STORE|LOCAL|SKU|POS|TEMP|TEST)[-_]?\d+$/.test(code)) return false;
    return true;
  }

  return false;
}

/**
 * Normalize raw barcode input (strip spaces/hyphens, uppercase).
 */
export function normalizeBarcodeInput(rawBarcode: string): string {
  return (rawBarcode || '').replace(/[\s\-]+/g, '').trim().toUpperCase();
}

/**
 * Generate variations of a barcode to handle leading zero & GTIN-8/12/13/14 differences
 * e.g., '890610501822' -> ['890610501822', '0890610501822', '00890610501822']
 * Rejects empty and all-zero codes so bogus matches never occur.
 */
export function getBarcodeCandidates(rawBarcode: string): string[] {
  const clean = normalizeBarcodeInput(rawBarcode);
  if (!clean) return [];

  if (/^\d+$/.test(clean)) {
    const noZero = clean.replace(/^0+/, '');
    if (!noZero) return [];

    const candidates = new Set<string>([clean, noZero]);
    if (clean.length < 14) candidates.add('0' + clean);
    if (clean.length < 13) candidates.add('00' + clean);
    if (noZero.length <= 8) candidates.add(noZero.padStart(8, '0'));
    if (noZero.length <= 12) candidates.add(noZero.padStart(12, '0'));
    if (noZero.length <= 13) candidates.add(noZero.padStart(13, '0'));
    if (noZero.length <= 14) candidates.add(noZero.padStart(14, '0'));
    return Array.from(candidates);
  }

  return [clean];
}

/**
 * Check whether a stored product barcode matches any normalized candidate.
 */
export function productBelongsToBarcode(
  productBarcode: string | null | undefined,
  candidates: string[]
): boolean {
  if (!productBarcode || candidates.length === 0) return false;
  const normalized = normalizeBarcodeInput(productBarcode);
  if (!normalized) return false;
  return candidates.includes(normalized);
}

/**
 * Lookup product across all barcode tables in Supabase
 * PHASE 102 / 110: Prioritizes the caller's STATE Shared Catalogue (own state) for
 * in-state product discovery; world-wide / cross-state fallback is removed.
 */
export async function searchProductByBarcodeOnline(
  rawBarcode: string,
  options?: { industry?: string; category?: string; storeId?: string; preferExternal?: boolean }
): Promise<BarcodeSearchResult> {
  const clean = normalizeBarcodeInput(rawBarcode);
  if (!clean || !supabase) {
    return { found: false, product: null, barcode: clean, source: 'local' };
  }

  const candidates = getBarcodeCandidates(clean);
  if (candidates.length === 0) {
    return { found: false, product: null, barcode: clean, source: 'local' };
  }

  // ============================================================================
  // PHASE 102 / 110 — UNIFIED STATE CATALOGUE LOOKUP (PRIORITY #1)
  // ============================================================================
  // This RPC function searches BOTH tenant inventory AND the caller's STATE
  // catalogue in the correct priority order while respecting RLS policies:
  // 1. Tenant's product_barcodes (own inventory)
  // 2. Tenant's products table (own inventory)
  // 3. catalogue_product_barcodes approved for the caller's state
  // 4. catalogue_products approved for the caller's state
  //
  // PHASE 110 — world-wide / country-wide / cross-state fallback is REMOVED.
  // A state's products are never visible to another state's businesses.
  //
  // Benefits:
  // - Single database round-trip instead of multiple fallback queries
  // - Automatic RLS enforcement (authenticated users see only their state's approved catalogue)
  // - In-state product discovery (new accounts can find manufacturer barcodes)
  // - Preserves tenant isolation (own inventory checked first)
  // ============================================================================
  try {
    const { data: lookupData, error: lookupErr } = await supabase.rpc(
      'fn_lookup_global_product',
      { 
        p_barcode: clean,
        p_store_id: null // Let RLS handle store context automatically
      }
    );

    if (!lookupErr && lookupData && lookupData.length > 0) {
      const row = lookupData[0];
      
      // Determine if result came from tenant inventory or the state catalogue
      const isFromCatalogue = row.source === 'catalogue' || row.source === 'catalogue_barcode';
      const isTenantInventory = row.source === 'product_barcodes' || row.source === 'products';
      
      const prod: Product = {
        id: row.product_id,
        name: row.product_name,
        category: (row.category as ProductCategory) || 'Bakery & Extras',
        unit: (row.unit as ProductUnit) || 'Piece',
        brand: row.brand || undefined,
        purchase_price: Number(row.purchase_price || 0),
        selling_price: Number(row.selling_price || 0),
        stock_quantity: isFromCatalogue ? 0 : Number(row.stock_quantity || 0), // Catalogue has zero stock
        min_stock_alert: Number(row.min_stock_alert || 5),
        shelf_life_days: Number(row.shelf_life_days || 7),
        barcode: row.barcode || clean,
        image_url: row.image_url || undefined,
        is_active: row.is_active ?? true,
        created_at: row.created_at || new Date().toISOString()
      };

      return {
        found: true,
        product: prod,
        barcode: row.barcode || clean,
        source: isFromCatalogue ? 'catalogue' : (isTenantInventory ? row.source as any : 'rpc'),
        validation: validateBarcode(row.barcode || clean)
      };
    }
  } catch (err) {
    console.warn('[BarcodeService] fn_lookup_global_product error:', err);
    // Continue to legacy fallback methods if RPC fails
  }

  // ============================================================================
  // LEGACY FALLBACK METHODS (PHASE 101 AND EARLIER)
  // ============================================================================
  // These are retained for backward compatibility and emergency fallback
  // If Migration 102 hasn't been applied yet, these will still work
  // ============================================================================

  // 1. Direct query on public.product_barcodes joining products
  try {
    const { data, error } = await supabase
      .from('product_barcodes')
      .select(`
        barcode,
        product_id,
        products (
          id,
          name,
          category,
          unit,
          purchase_price,
          selling_price,
          stock_quantity,
          min_stock_alert,
          shelf_life_days,
          brand,
          barcode,
          image_url,
          is_active,
          created_at
        )
      `)
      .in('barcode', candidates)
      .limit(1);

    if (!error && data && data.length > 0) {
      const match = data[0];
      const p = match.products as any;
      if (p) {
        const prod: Product = {
          id: p.id,
          name: p.name,
          category: (p.category as ProductCategory) || 'Bakery & Extras',
          unit: (p.unit as ProductUnit) || 'Piece',
          purchase_price: Number(p.purchase_price || 0),
          selling_price: Number(p.selling_price || 0),
          stock_quantity: Number(p.stock_quantity || 0),
          min_stock_alert: Number(p.min_stock_alert || 5),
          shelf_life_days: Number(p.shelf_life_days || 7),
          brand: p.brand || undefined,
          barcode: match.barcode || p.barcode || clean,
          image_url: p.image_url || undefined,
          is_active: p.is_active ?? true,
          created_at: p.created_at || new Date().toISOString()
        };
        return { found: true, product: prod, barcode: match.barcode, source: 'product_barcodes' };
      }
    }
  } catch (err) {
    console.warn('[BarcodeService] product_barcodes lookup error:', err);
  }

  // 2. Direct query on public.products table (explicit slim columns, incl. out-of-stock)
  try {
    const { data: pData, error: pErr } = await supabase
      .from('products')
      .select(PRODUCT_BARCODE_SELECT_COLS)
      .in('barcode', candidates)
      .limit(1);

    if (!pErr && pData && pData.length > 0) {
      const p = pData[0];
      const prod: Product = {
        id: p.id,
        name: p.name,
        category: (p.category as ProductCategory) || 'Bakery & Extras',
        unit: (p.unit as ProductUnit) || 'Piece',
        purchase_price: Number(p.purchase_price || 0),
        selling_price: Number(p.selling_price || 0),
        stock_quantity: Number(p.stock_quantity || 0),
        min_stock_alert: Number(p.min_stock_alert || 5),
        shelf_life_days: Number(p.shelf_life_days || 7),
        brand: p.brand || undefined,
        barcode: p.barcode || clean,
        image_url: p.image_url || undefined,
        is_active: p.is_active ?? true,
        created_at: p.created_at || new Date().toISOString()
      };
      return { found: true, product: prod, barcode: p.barcode || clean, source: 'products' };
    }
  } catch (err) {
    console.warn('[BarcodeService] products table lookup error:', err);
  }

  // 3. Call legacy RPC fn_search_product_by_barcode
  try {
    const { data: rpcData, error: rpcErr } = await supabase.rpc(
      'fn_search_product_by_barcode',
      { p_barcode: clean }
    );

    if (!rpcErr && rpcData && rpcData.length > 0 && rpcData[0].found) {
      const row = rpcData[0];
      const prod: Product = {
        id: row.product_id,
        name: row.product_name,
        category: (row.category as ProductCategory) || 'Bakery & Extras',
        unit: (row.unit as ProductUnit) || 'Piece',
        brand: row.brand || undefined,
        purchase_price: Number(row.purchase_price || 0),
        selling_price: Number(row.selling_price || 0),
        stock_quantity: Number(row.current_stock || 0),
        min_stock_alert: 5,
        barcode: row.barcode || clean,
        image_url: row.image_url || undefined,
        is_active: true,
        created_at: new Date().toISOString()
      };
      return { found: true, product: prod, barcode: row.barcode || clean, source: 'rpc' };
    }
  } catch (err) {
    console.warn('[BarcodeService] RPC lookup fallback error:', err);
  }

  // 4. Direct lookup in legacy product_catalogue table (explicit columns)
  try {
    const { data: catData, error: catErr } = await supabase
      .from('product_catalogue')
      .select(PRODUCT_CATALOGUE_SELECT_COLS)
      .in('barcode', candidates)
      .limit(1);

    if (!catErr && catData && catData.length > 0) {
      const c = catData[0];
      const prod: Product = {
        id: c.id,
        name: c.product_name,
        category: (c.category as ProductCategory) || 'Bakery & Extras',
        unit: (c.quantity_unit as ProductUnit) || 'Piece',
        purchase_price: 0,
        selling_price: Number(c.selling_price || c.mrp || 0),
        stock_quantity: 0, // CATALOGUE HAS ZERO STOCK BY DEFINITION
        min_stock_alert: 5,
        brand: c.brand || undefined,
        barcode: c.barcode || clean,
        image_url: c.image_url || undefined,
        is_active: true,
        created_at: c.created_at || new Date().toISOString()
      };
      return {
        found: true,
        product: prod,
        barcode: c.barcode || clean,
        source: 'catalogue',
        validation: validateBarcode(clean)
      };
    }
  } catch (err) {
    console.warn('[BarcodeService] product_catalogue table lookup error:', err);
  }

  // 5. Partial match on barcode substring or product name (for torn/damaged labels)
  const safeClean = sanitizePostgrestSearch(clean);
  if (safeClean.length >= 4) {
    try {
      const { data: partData, error: partErr } = await supabase
        .from('products')
        .select(PRODUCT_BARCODE_SELECT_COLS)
        .or(`barcode.ilike.%${safeClean}%,name.ilike.%${safeClean}%`)
        .limit(1);

      if (!partErr && partData && partData.length > 0) {
        const p = partData[0];
        const prod: Product = {
          id: p.id,
          name: p.name,
          category: (p.category as ProductCategory) || 'Bakery & Extras',
          unit: (p.unit as ProductUnit) || 'Piece',
          purchase_price: Number(p.purchase_price || 0),
          selling_price: Number(p.selling_price || 0),
          stock_quantity: Number(p.stock_quantity || 0),
          min_stock_alert: Number(p.min_stock_alert || 5),
          shelf_life_days: Number(p.shelf_life_days || 7),
          brand: p.brand || undefined,
          barcode: p.barcode || clean,
          image_url: p.image_url || undefined,
          is_active: p.is_active ?? true,
          created_at: p.created_at || new Date().toISOString()
        };
        return {
          found: true,
          product: prod,
          barcode: p.barcode || clean,
          source: 'products',
          validation: validateBarcode(p.barcode || clean)
        };
      }
    } catch (err) {
      console.warn('[BarcodeService] partial search fallback error:', err);
    }
  }

  // 6. Universal Multi-Industry Barcode Database Engine (Backend Express API fallback)
  try {
    const engineRes = await lookupBarcodeViaUniversalEngine(clean, options);
    if (engineRes.found && engineRes.product) {
      return engineRes;
    }
    if (engineRes.gs1Data || engineRes.backendError) {
      return {
        found: false,
        product: null,
        barcode: engineRes.barcode || clean,
        source: 'local',
        validation: validateBarcode(engineRes.barcode || clean),
        gs1Data: engineRes.gs1Data,
        backendError: engineRes.backendError,
        backendHttpStatus: engineRes.backendHttpStatus,
      };
    }
  } catch {
    // Non-blocking when offline or backend unreachable
  }

  return {
    found: false,
    product: null,
    barcode: clean,
    source: 'local',
    validation: validateBarcode(clean)
  };
}

async function getBackendAuthHeaders(): Promise<Record<string, string> | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return null;
    return {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
  } catch {
    return null;
  }
}

export async function lookupBarcodeViaUniversalEngine(
  barcode: string,
  options?: {
    industry?: string;
    category?: string;
    storeId?: string;
    preferExternal?: boolean;
    includeExternal?: boolean;
  }
): Promise<BarcodeSearchResult> {
  const clean = normalizeBarcodeInput(barcode);
  const headers = await getBackendAuthHeaders();
  if (!headers || !clean) {
    return { found: false, product: null, barcode: clean, source: 'local' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10500);
  try {
    const res = await fetch(`${getApiBaseUrl()}/barcode/lookup`, {
      method: 'POST',
      signal: controller.signal,
      headers,
      body: JSON.stringify({
        barcode: barcode.trim(),
        ...(options?.storeId ? { store_id: options.storeId } : {}),
        ...(options?.industry ? { industry: options.industry } : {}),
        ...(options?.category ? { category: options.category } : {}),
        ...(options?.preferExternal ? { prefer_external: true } : {}),
        ...(options?.includeExternal ? { include_external: true } : {}),
      }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      const errMsg =
        errBody?.error?.message ||
        `Barcode lookup backend returned HTTP ${res.status}`;
      return {
        found: false,
        product: null,
        barcode: clean,
        source: 'local',
        backendError: errMsg,
        backendHttpStatus: res.status,
      };
    }
    const json = (await res.json()) as {
      data?: {
        found?: boolean;
        matchedScope?: string;
        gs1Data?: Gs1ExtractedMetadata | null;
        parsed?: { cleanCode?: string };
        localProduct?: { id?: string; selling_price?: number; stock_quantity?: number; unit?: string } | null;
        providersQueried?: string[];
        sourceRecords?: Array<{
          sourceCode?: string;
          displayName?: string;
          sourceLicense?: string;
          confidenceScore?: number;
          product?: {
            product_name?: string;
            brand?: string;
            image_url?: string;
            verified?: boolean;
          };
        }>;
        product?: {
          barcode?: string;
          product_name?: string;
          brand?: string;
          category?: string;
          description?: string;
          image_url?: string;
          manufacturer?: string;
          country?: string;
          quantity?: string;
          unit?: string;
          source?: string;
          source_license?: string;
          confidence_score?: number;
          verified?: boolean;
          attributes?: Record<string, string | number | boolean | string[]>;
        } | null;
      };
    };

    const payload = json?.data;
    const p = payload?.product;
    const resolvedBarcode = payload?.parsed?.cleanCode || p?.barcode || clean;

    if (!payload?.found || !p || !p.product_name) {
      return {
        found: false,
        product: null,
        barcode: resolvedBarcode,
        source: 'local',
        validation: validateBarcode(resolvedBarcode),
        gs1Data: payload?.gs1Data || null,
      };
    }

    const isOrgHit = payload.matchedScope === 'organization_inventory' && payload.localProduct?.id;
    const mappedProduct: Product = {
      id: isOrgHit ? String(payload.localProduct!.id) : `ext-${resolvedBarcode}`,
      name: p.product_name,
      brand: p.brand || undefined,
      category: (p.category as ProductCategory) || 'General Retail',
      unit: (p.unit as ProductUnit) || 'Piece',
      pack_size: p.quantity || undefined,
      purchase_price: 0,
      selling_price: isOrgHit ? Number(payload.localProduct?.selling_price || 0) : 0,
      stock_quantity: isOrgHit ? Number(payload.localProduct?.stock_quantity || 0) : 0,
      min_stock_alert: 5,
      barcode: p.barcode || resolvedBarcode,
      image_url: p.image_url || undefined,
      source: p.source || undefined,
      image_attribution: p.source_license || undefined,
      is_active: true,
      created_at: new Date().toISOString(),
    };

    return {
      found: true,
      product: mappedProduct,
      barcode: p.barcode || resolvedBarcode,
      source: isOrgHit ? 'products' : 'catalogue',
      validation: validateBarcode(p.barcode || resolvedBarcode),
      externalSource: p.source,
      externalLicense: p.source_license,
      confidenceScore: p.confidence_score,
      verified:
        isOrgHit ||
        payload.matchedScope === 'global_catalog' ||
        Boolean(p.verified),
      matchedScope: payload.matchedScope,
      manufacturer: p.manufacturer || undefined,
      matchedSources: Array.isArray(payload.sourceRecords)
        ? payload.sourceRecords.map((sr) => ({
            sourceCode: String(sr.sourceCode || ''),
            displayName: String(sr.displayName || sr.sourceCode || ''),
            productName: String(sr.product?.product_name || ''),
            brand: sr.product?.brand || undefined,
            imageUrl: sr.product?.image_url || undefined,
            sourceLicense: String(sr.sourceLicense || ''),
            verified: Boolean(sr.product?.verified),
            confidenceScore: Number(sr.confidenceScore || 0),
          }))
        : undefined,
      providersQueried: payload.providersQueried,
      attributes: p.attributes,
      gs1Data: payload.gs1Data || null,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Barcode lookup request timed out after 10.5s'
        : err instanceof Error
        ? err.message
        : 'Barcode backend unreachable';
    return { found: false, product: null, barcode: clean, source: 'local', backendError: msg };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchBarcodeIntegrationsDashboard(storeId?: string) {
  const headers = await getBackendAuthHeaders();
  if (!headers) throw new Error('Authentication required');
  const qs = storeId ? `?store_id=${encodeURIComponent(storeId)}` : '';
  const res = await fetch(`${getApiBaseUrl()}/integrations${qs}`, { headers });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.error?.message || 'Failed to load integrations status');
  return json.data;
}

export async function toggleBarcodeProviderEnabled(providerId: string, enabled: boolean) {
  const headers = await getBackendAuthHeaders();
  if (!headers) throw new Error('Authentication required');
  const res = await fetch(`${getApiBaseUrl()}/integrations/providers/${encodeURIComponent(providerId)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ enabled }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.error?.message || 'Failed to update provider');
  return json.data;
}

export async function fetchBarcodeLookupHistory(storeId?: string, limit = 50) {
  const headers = await getBackendAuthHeaders();
  if (!headers) return [];
  const params = new URLSearchParams({ limit: String(limit) });
  if (storeId) params.set('store_id', storeId);
  const res = await fetch(`${getApiBaseUrl()}/barcode/history?${params.toString()}`, { headers });
  if (!res.ok) return [];
  const json = await res.json();
  return json?.data?.items || [];
}

export async function searchGlobalCatalogue(queryText: string, limit = 30): Promise<
  Array<{
    id: string;
    barcode: string;
    product_name: string;
    brand: string;
    category: string;
    manufacturer: string;
    unit: string;
    image_url: string;
    source: string;
    source_license: string;
    verified: boolean;
  }>
> {
  const headers = await getBackendAuthHeaders();
  if (!headers || !queryText.trim()) return [];
  const params = new URLSearchParams({ q: queryText.trim(), limit: String(limit) });
  const res = await fetch(`${getApiBaseUrl()}/barcode/global-search?${params.toString()}`, { headers });
  if (!res.ok) return [];
  const json = await res.json();
  return json?.data?.items || [];
}

export async function submitProductForGlobalVerification(input: {
  barcode: string;
  product_name: string;
  brand?: string;
  category: string;
  manufacturer?: string;
  unit?: string;
  description?: string;
  image_url?: string;
  store_id?: string;
}) {
  const headers = await getBackendAuthHeaders();
  if (!headers) throw new Error('Authentication required');
  const res = await fetch(`${getApiBaseUrl()}/barcode/submit-global`, {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.error?.message || 'Failed to submit for global verification');
  return json.data as { id: string; verificationStatus: 'pending' | 'approved' };
}

export async function fetchUnknownBarcodesQueue(storeId?: string, limit = 50) {
  const headers = await getBackendAuthHeaders();
  if (!headers) return [];
  const params = new URLSearchParams({ limit: String(limit) });
  if (storeId) params.set('store_id', storeId);
  const res = await fetch(`${getApiBaseUrl()}/barcode/unknown?${params.toString()}`, { headers });
  if (!res.ok) return [];
  const json = await res.json();
  return json?.data?.items || [];
}

/**
 * PHASE 110 — STATE product search across own store + the SHARED STATE catalogue.
 * Priority 1: own-store products. Priority 2: approved shared products belonging
 * to the SAME country + state as the active business workspace. World-wide,
 * country-wide and cross-state fallback have been REMOVED server-side, and the
 * authorized state is derived from the authenticated business workspace (never
 * from client-supplied country/state/store). District / city only influence the
 * ordering WITHIN the authorized state. Server-side pagination via offset.
 * Other states' and other stores' business data are never returned.
 */
export async function searchGlobalProducts(
  query: string,
  storeId?: string,
  limit = 30,
  offset = 0
): Promise<GlobalCatalogueProduct[]> {
  const q = query.trim();
  if (!supabase || q.length < 2) return [];

  const mapRows = (rows: Array<Record<string, unknown>>): GlobalCatalogueProduct[] =>
    rows.map((row) => ({
      id: String(row.product_id),
      name: String(row.product_name),
      category: (row.category as ProductCategory) || 'Bakery & Extras',
      unit: (row.unit as ProductUnit) || 'Piece',
      brand: (row.brand as string) || undefined,
      purchase_price: Number(row.purchase_price || 0),
      selling_price: Number(row.selling_price || 0),
      stock_quantity: Number(row.stock_quantity || 0),
      min_stock_alert: Number(row.min_stock_alert || 5),
      shelf_life_days: Number(row.shelf_life_days || 7),
      barcode: (row.barcode as string) || undefined,
      image_url: (row.image_url as string) || undefined,
      is_active: (row.is_active as boolean) ?? true,
      created_at: (row.created_at as string) || new Date().toISOString(),
      regionScope: (row.region_scope as GlobalCatalogueProduct['regionScope']) || undefined,
      matchRank: row.match_rank != null ? Number(row.match_rank) : undefined,
      contributionCount: row.contribution_count != null ? Number(row.contribution_count) : undefined,
      contributionCountry: (row.contribution_country as string) || undefined,
      contributionState: (row.contribution_state as string) || undefined,
      contributionCity: (row.contribution_city as string) || undefined
    }));

  // PHASE 107 — location-aware search (server-side ranked + paginated)
  try {
    const { data, error } = await supabase.rpc('fn_search_global_products_v2', {
      p_query: q,
      p_store_id: storeId ?? null,
      p_limit: limit,
      p_offset: offset
    });
    if (!error && data) {
      return mapRows(data as Array<Record<string, unknown>>);
    }
  } catch (err) {
    console.warn('[BarcodeService] fn_search_global_products_v2 error, falling back:', err);
  }

  // Fallback — Phase 103/104 RPC (no region metadata)
  try {
    const { data, error } = await supabase.rpc('fn_search_global_products', {
      p_query: q,
      p_store_id: storeId ?? null,
      p_limit: limit
    });
    if (error || !data) return [];
    return mapRows(data as Array<Record<string, unknown>>);
  } catch (err) {
    console.warn('[BarcodeService] fn_search_global_products error:', err);
    return [];
  }
}

export async function listMaharashtraOutOfStockCatalogueProducts(input: {
  limit?: number;
  offset?: number;
  category?: string;
  brand?: string;
} = {}): Promise<{ products: GlobalCatalogueProduct[]; totalCount: number; error?: string }> {
  if (!supabase) return { products: [], totalCount: 0, error: 'Database client unavailable' };

  try {
    const { data, error } = await supabase.rpc('fn_list_maharashtra_catalogue_out_of_stock', {
      p_limit: input.limit ?? 50,
      p_offset: input.offset ?? 0,
      p_category: input.category && input.category !== 'All' ? input.category : null,
      p_brand: input.brand && input.brand !== 'All' ? input.brand : null
    });
    if (error || !data) {
      if (error) console.warn('[BarcodeService] Maharashtra catalogue list failed:', error.message);
      return {
        products: [],
        totalCount: 0,
        error: error?.message || 'Unable to load Maharashtra catalogue products'
      };
    }

    const rows = data as Array<Record<string, unknown>>;
    return {
      products: rows.map((row) => ({
        id: String(row.product_id),
        name: String(row.product_name),
        category: (row.category as ProductCategory) || 'Bakery & Extras',
        unit: (row.unit as ProductUnit) || 'Piece',
        brand: (row.brand as string) || undefined,
        purchase_price: 0,
        selling_price: 0,
        stock_quantity: 0,
        min_stock_alert: 5,
        shelf_life_days: 7,
        barcode: (row.barcode as string) || undefined,
        image_url: (row.image_url as string) || undefined,
        is_active: true,
        created_at: (row.created_at as string) || new Date().toISOString()
      })),
      totalCount: Number(rows[0]?.total_count || 0)
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to load Maharashtra catalogue products';
    console.warn('[BarcodeService] Maharashtra catalogue list error:', err);
    return { products: [], totalCount: 0, error: msg };
  }
}

export async function fetchMaharashtraOutOfStockCatalogueCount(): Promise<{
  count: number | null;
  error?: string;
}> {
  if (!supabase) return { count: null, error: 'Database client unavailable' };
  try {
    const { data, error } = await supabase.rpc('fn_get_maharashtra_catalogue_out_of_stock_count');
    if (error) {
      console.warn('[BarcodeService] Maharashtra catalogue count failed:', error.message);
      return { count: null, error: error.message };
    }
    return { count: Number(data ?? 0) };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to fetch Maharashtra catalogue count';
    console.warn('[BarcodeService] Maharashtra catalogue count error:', err);
    return { count: null, error: msg };
  }
}

export async function getMaharashtraOutOfStockCatalogueCount(): Promise<number> {
  const res = await fetchMaharashtraOutOfStockCatalogueCount();
  return res.count ?? 0;
}

/**
 * PHASE 107 — record the authenticated store's registered business location
 * against a catalogue product (server resolves the store & its location; no
 * client location/identity is trusted). Idempotent; reuses the same catalogue id.
 * Best-effort: returns null on failure and never throws.
 */
export async function recordCatalogueContribution(input: {
  catalogueProductId?: string;
  barcode?: string;
  unit?: string;
  packSize?: string;
  subcategory?: string;
  barcodeType?: string;
}): Promise<{ recorded: boolean; regionScope?: string; contributionCount?: number } | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('fn_record_catalogue_contribution', {
      p_catalogue_product_id: input.catalogueProductId || null,
      p_barcode: input.barcode?.trim() || null,
      p_unit: input.unit || null,
      p_pack_size: input.packSize || null,
      p_subcategory: input.subcategory || null,
      p_barcode_type: input.barcodeType || null
    });
    if (error || !data) return null;
    const row = (Array.isArray(data) ? data[0] : data) as {
      recorded?: boolean;
      region_scope?: string;
      contribution_count?: number;
    } | null;
    return {
      recorded: !!row?.recorded,
      regionScope: row?.region_scope,
      contributionCount: row?.contribution_count != null ? Number(row.contribution_count) : undefined
    };
  } catch (err) {
    console.warn('[BarcodeService] fn_record_catalogue_contribution error:', err);
    return null;
  }
}

/**
 * PHASE 107 — "Report Incorrect Product". Records a report for super-admin
 * moderation. Best-effort: returns false on failure and never throws.
 */
export async function reportIncorrectCatalogueProduct(input: {
  catalogueProductId?: string;
  barcode?: string;
  reason: string;
  details?: string;
}): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { error } = await supabase.rpc('fn_report_incorrect_product', {
      p_catalogue_product_id: input.catalogueProductId || null,
      p_barcode: input.barcode?.trim() || null,
      p_reason: input.reason || null,
      p_details: input.details?.trim() || null
    });
    return !error;
  } catch (err) {
    console.warn('[BarcodeService] fn_report_incorrect_product error:', err);
    return false;
  }
}

/**
 * PHASE 110 — state catalogue cache namespace.
 * All client-side state-catalogue artifacts MUST be namespaced so that results
 * for Business A (e.g. Maharashtra) can never be shown for Business B (e.g.
 * Gujarat) after a workspace switch. `clearStateCatalogueCache()` is invoked on
 * every workspace switch (see WorkspaceContext.switchWorkspace) to guarantee no
 * cross-state leakage through cached search results or offline storage.
 */
export const STATE_CATALOGUE_CACHE_PREFIX = 'ydo_state_catalogue_cache';
/** Phase 107 legacy un-namespaced keys, removed on switch. */
const LEGACY_STATE_CATALOGUE_KEYS = ['ydo_pending_catalogue_publishes'];

export function clearStateCatalogueCache(): void {
  try {
    const toRemove: string[] = [...LEGACY_STATE_CATALOGUE_KEYS];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(STATE_CATALOGUE_CACHE_PREFIX)) {
        toRemove.push(key);
      }
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* storage unavailable — ignore */
  }
}
