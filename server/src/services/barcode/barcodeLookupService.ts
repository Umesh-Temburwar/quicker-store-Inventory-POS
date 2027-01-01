import crypto from 'crypto';
import { getEffectiveDbClient, hasServiceRoleKey, isSupabaseConfigured, supabaseAdmin } from '../../config/supabase.js';
import { AppError } from '../../utils/AppError.js';
import { sanitizePostgrestSearch } from '../../utils/sanitize.js';
import {
  BarcodeLookupContext,
  BarcodeLookupResponse,
  BarcodeSymbology,
  BusinessIndustry,
  ProviderStatusSnapshot,
  SourceRecordEntry,
  StandardProductResponse,
} from '../../types/barcode.js';
import { detectIndustryFromHints, parseAndValidateBarcode } from '../../utils/barcodeParser.js';
import { PROVIDER_METADATA_MATRIX, getProviderMetadata } from './providerRegistry.js';
import { sharedBarcodeCache } from './cacheStore.js';
import { resolveMatchedProviderRecords } from './matchingEngine.js';
import { BaseBarcodeProviderAdapter, setProviderRuntimeOverride } from './adapters/baseAdapter.js';
import {
  OpenBeautyFactsAdapter,
  OpenFoodFactsAdapter,
  OpenPetFoodFactsAdapter,
  OpenProductsFactsAdapter,
} from './adapters/openFactsAdapter.js';
import { GoogleBooksAdapter, OpenLibraryAdapter } from './adapters/booksAdapters.js';
import { DailyMedAdapter, OpenFdaNdcAdapter } from './adapters/pharmaAdapters.js';
import { WikidataAdapter } from './adapters/wikidataAdapter.js';
import {
  BarcodeLookupAdapter,
  EANSearchAdapter,
  GoUPCAdapter,
  OpenGtindbAdapter,
  UPCitemdbAdapter,
} from './adapters/commercialAdapters.js';
import { initialProducts, initialCategories, initialBrands, initialUnits, initialBatches } from '../storeFallback.js';

export interface LookupLogItem {
  id: string;
  store_id: string | null;
  user_id: string | null;
  raw_barcode: string;
  normalized_barcode: string;
  symbology: string;
  identifier_type: string;
  industry_hint: string | null;
  matched_scope: string;
  provider_id: string | null;
  cache_hit: boolean;
  found: boolean;
  confidence_score: number;
  response_time_ms: number;
  status: string;
  created_at: string;
}

export interface UnknownBarcodeEntry {
  raw_barcode: string;
  normalized_barcode: string;
  symbology: string;
  industry_hint: string | null;
  store_id: string | null;
  scan_count: number;
  status: 'open' | 'registered' | 'published' | 'ignored';
  first_seen_at: string;
  last_seen_at: string;
}

export interface ManualRegistrationInput {
  barcode: string;
  product_name: string;
  brand?: string;
  category: string;
  sku?: string;
  manufacturer?: string;
  purchase_price: number;
  selling_price: number;
  tax_percent?: number;
  quantity?: number;
  unit?: string;
  image_url?: string;
  supplier_name?: string;
  batch_no?: string;
  expiry_date?: string;
  publish_to_shared_catalogue?: boolean;
  store_id?: string;
  user_id?: string;
  user_role?: string;
  accessToken?: string;
}

export interface GlobalSubmissionInput {
  barcode: string;
  product_name: string;
  brand?: string;
  category: string;
  manufacturer?: string;
  unit?: string;
  description?: string;
  image_url?: string;
  store_id?: string;
  user_id?: string;
  user_role?: string;
  accessToken?: string;
}

const ADAPTER_INSTANCES: readonly BaseBarcodeProviderAdapter[] = [
  new OpenFoodFactsAdapter(),
  new OpenBeautyFactsAdapter(),
  new OpenProductsFactsAdapter(),
  new OpenPetFoodFactsAdapter(),
  new OpenFdaNdcAdapter(),
  new DailyMedAdapter(),
  new WikidataAdapter(),
  new OpenLibraryAdapter(),
  new GoogleBooksAdapter(),
  new UPCitemdbAdapter(),
  new BarcodeLookupAdapter(),
  new EANSearchAdapter(),
  new GoUPCAdapter(),
  new OpenGtindbAdapter(),
];

interface InMemoryStoreRecord {
  id: string;
  store_id: string;
  name: string;
  brand: string;
  category: string;
  sku: string;
  barcode: string;
  purchase_price: number;
  selling_price: number;
  stock_quantity: number;
  unit: string;
  image_url: string;
  supplier_name?: string;
  created_at: string;
}

interface InMemoryGlobalRecord {
  id: string;
  verification_status: 'pending' | 'approved' | 'rejected';
  submitted_by_store_id: string | null;
  product: StandardProductResponse;
}

export class BarcodeLookupService {
  private readonly adapters: readonly BaseBarcodeProviderAdapter[];
  private readonly recentLogs: LookupLogItem[] = [];
  private readonly unknownQueue = new Map<string, UnknownBarcodeEntry>();
  private readonly inMemoryStoreProducts: InMemoryStoreRecord[] = [];
  private readonly inMemoryGlobalCatalog: InMemoryGlobalRecord[] = [];
  private providerConfigsHydrated = false;
  private inMemoryTelemetry = {
    totalSearches: 0,
    successfulLookups: 0,
    failedLookups: 0,
    internalHits: 0,
    externalHits: 0,
    cacheHits: 0,
  };

  constructor(adapters: readonly BaseBarcodeProviderAdapter[] = ADAPTER_INSTANCES) {
    this.adapters = adapters;
  }

  getAdapters(): readonly BaseBarcodeProviderAdapter[] {
    return this.adapters;
  }

  private async syncProviderConfigsFromDb(accessToken?: string): Promise<void> {
    if (this.providerConfigsHydrated || !isSupabaseConfigured()) return;
    const db = getEffectiveDbClient(accessToken);
    if (!db) return;
    try {
      const { data, error } = await db
        .from('api_provider_configs')
        .select('provider_id, enabled, priority, timeout_ms');
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          if (row?.provider_id) {
            setProviderRuntimeOverride(String(row.provider_id), {
              enabledOverride: typeof row.enabled === 'boolean' ? row.enabled : undefined,
              priorityOverride: typeof row.priority === 'number' ? row.priority : undefined,
              timeoutMs: typeof row.timeout_ms === 'number' && row.timeout_ms > 0 ? row.timeout_ms : undefined,
            });
          }
        }
        this.providerConfigsHydrated = true;
      }
    } catch {
      // Non-blocking fallback to in-memory registry defaults
    }
  }

  /**
   * Resolves the caller's authorized store ID safely when omitted from API calls.
   */
  async resolveStoreIdForUser(
    userId?: string,
    requestedStoreId?: string,
    accessToken?: string,
    authUserId?: string
  ): Promise<string | undefined> {
    const db = getEffectiveDbClient(accessToken);
    const effectiveAuthId = authUserId || userId;
    if (!isSupabaseConfigured() || !db || !effectiveAuthId) {
      return requestedStoreId;
    }

    if (requestedStoreId) {
      const idFilter =
        userId && authUserId && userId !== authUserId
          ? `auth_user_id.eq.${authUserId},auth_user_id.eq.${userId}`
          : `auth_user_id.eq.${effectiveAuthId}`;

      const { data: bizMember } = await db
        .from('business_memberships')
        .select('store_id')
        .or(idFilter)
        .eq('store_id', requestedStoreId)
        .eq('status', 'active')
        .maybeSingle();
      if (bizMember?.store_id) return bizMember.store_id;

      const memberFilter =
        userId && authUserId && userId !== authUserId
          ? `user_id.eq.${userId},user_id.eq.${authUserId}`
          : `user_id.eq.${effectiveAuthId}`;

      const { data: member } = await db
        .from('store_memberships')
        .select('store_id')
        .or(memberFilter)
        .eq('store_id', requestedStoreId)
        .eq('is_active', true)
        .maybeSingle();
      if (member?.store_id) return member.store_id;

      const profFilter =
        userId && authUserId && userId !== authUserId
          ? `id.eq.${userId},auth_user_id.eq.${authUserId}`
          : `id.eq.${effectiveAuthId},auth_user_id.eq.${effectiveAuthId}`;

      const { data: prof } = await db
        .from('profiles')
        .select('store_id, role')
        .or(profFilter)
        .limit(1)
        .maybeSingle();
      if (prof?.role === 'super_admin') return requestedStoreId;
      if (prof?.store_id === requestedStoreId) {
        return requestedStoreId;
      }
      throw new AppError('Unauthorized workspace scope requested', 403, 'FORBIDDEN_STORE');
    }

    const profFilter =
      userId && authUserId && userId !== authUserId
        ? `id.eq.${userId},auth_user_id.eq.${authUserId}`
        : `id.eq.${effectiveAuthId},auth_user_id.eq.${effectiveAuthId}`;

    const { data: prof } = await db
      .from('profiles')
      .select('store_id')
      .or(profFilter)
      .limit(1)
      .maybeSingle();
    if (prof?.store_id) return prof.store_id;

    const { data: bizMember } = await db
      .from('business_memberships')
      .select('store_id')
      .eq('auth_user_id', effectiveAuthId)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle();
    return bizMember?.store_id || undefined;
  }

  /**
   * Step 5: Search strictly within the authenticated organization's own inventory.
   */
  private async lookupOrganizationInventory(
    candidates: string[],
    storeId?: string,
    accessToken?: string
  ): Promise<{ product: StandardProductResponse; localProduct: BarcodeLookupResponse['localProduct'] } | null> {
    if (candidates.length === 0) return null;

    const db = getEffectiveDbClient(accessToken);
    if (!isSupabaseConfigured() || !db) {
      // Strictly check store-scoped in-memory inventory first (cross-store private data NEVER leaks!)
      if (storeId) {
        const scopedMatch = this.inMemoryStoreProducts.find(
          (p) => p.store_id === storeId && candidates.includes(p.barcode.trim().toUpperCase())
        );
        if (scopedMatch) {
          return {
            product: {
              barcode: scopedMatch.barcode,
              product_name: scopedMatch.name,
              brand: scopedMatch.brand,
              category: scopedMatch.category,
              description: '',
              image_url: scopedMatch.image_url,
              manufacturer: scopedMatch.brand,
              country: '',
              quantity: '',
              unit: scopedMatch.unit,
              ingredients: [],
              nutrition: {},
              attributes: { sku: scopedMatch.sku },
              source: 'internal_catalog',
              source_url: '',
              source_license: 'Organization Private Inventory',
              verified: true,
              confidence_score: 100,
            },
            localProduct: {
              id: scopedMatch.id,
              name: scopedMatch.name,
              sku: scopedMatch.sku,
              barcode: scopedMatch.barcode,
              selling_price: scopedMatch.selling_price,
              stock_quantity: scopedMatch.stock_quantity,
              unit: scopedMatch.unit,
            },
          };
        }
      }

      const match = initialProducts.find(
        (p) => p.is_active && p.barcode && candidates.includes(p.barcode.trim().toUpperCase())
      );
      if (!match) return null;
      const cat = initialCategories.find((c) => c.id === match.category_id)?.name || 'General Retail';
      const brand = initialBrands.find((b) => b.id === match.brand_id)?.name || '';
      const unit = initialUnits.find((u) => u.id === match.unit_id)?.name || 'Piece';
      const fallbackStock = initialBatches
        .filter((b) => b.product_id === match.id)
        .reduce((sum, b) => sum + b.qty_remaining, 0);
      return {
        product: {
          barcode: match.barcode || candidates[0],
          product_name: match.name,
          brand,
          category: cat,
          description: '',
          image_url: match.image_url || '',
          manufacturer: brand,
          country: '',
          quantity: '',
          unit,
          ingredients: [],
          nutrition: {},
          attributes: { sku: match.sku },
          source: 'internal_catalog',
          source_url: '',
          source_license: 'Organization Private Inventory',
          verified: true,
          confidence_score: 100,
        },
        localProduct: {
          id: match.id,
          name: match.name,
          sku: match.sku,
          barcode: match.barcode || undefined,
          selling_price: match.selling_price,
          stock_quantity: fallbackStock,
          unit,
        },
      };
    }

    if (!storeId) return null;

    // 1. Store's product_barcodes -> products (strictly filtered by store_id!)
    try {
      const { data: bcRows } = await db
        .from('product_barcodes')
        .select(
          'barcode, products!inner(id, store_id, name, brand, category, unit, pack_size, selling_price, stock_quantity, image_url, barcode, is_active)'
        )
        .in('barcode', candidates)
        .eq('products.store_id', storeId)
        .limit(1);

      const hit = bcRows?.[0] as { barcode?: string; products?: Record<string, unknown> } | undefined;
      const prodRow = hit?.products;
      if (prodRow && prodRow.id) {
        return {
          product: {
            barcode: String(hit?.barcode || prodRow.barcode || candidates[0]),
            product_name: String(prodRow.name || ''),
            brand: String(prodRow.brand || ''),
            category: String(prodRow.category || 'General Retail'),
            description: '',
            image_url: String(prodRow.image_url || ''),
            manufacturer: String(prodRow.brand || ''),
            country: '',
            quantity: String(prodRow.pack_size || ''),
            unit: String(prodRow.unit || 'Piece'),
            ingredients: [],
            nutrition: {},
            attributes: { is_active: Boolean(prodRow.is_active ?? true) },
            source: 'internal_catalog',
            source_url: '',
            source_license: 'Organization Private Inventory',
            verified: true,
            confidence_score: 100,
          },
          localProduct: {
            id: String(prodRow.id),
            name: String(prodRow.name || ''),
            barcode: String(hit?.barcode || prodRow.barcode || candidates[0]),
            selling_price: Number(prodRow.selling_price || 0),
            stock_quantity: Number(prodRow.stock_quantity || 0),
            unit: String(prodRow.unit || 'Piece'),
          },
        };
      }
    } catch {
      // Fallback to direct products table lookup below
    }

    // 2. Direct products table query (strictly filtered by store_id!)
    const { data: prodRows } = await db
      .from('products')
      .select('id, store_id, name, brand, category, unit, pack_size, selling_price, stock_quantity, image_url, barcode, is_active')
      .eq('store_id', storeId)
      .in('barcode', candidates)
      .limit(1);

    const p = prodRows?.[0];
    if (!p) return null;

    return {
      product: {
        barcode: String(p.barcode || candidates[0]),
        product_name: String(p.name || ''),
        brand: String(p.brand || ''),
        category: String(p.category || 'General Retail'),
        description: '',
        image_url: String(p.image_url || ''),
        manufacturer: String(p.brand || ''),
        country: '',
        quantity: String(p.pack_size || ''),
        unit: String(p.unit || 'Piece'),
        ingredients: [],
        nutrition: {},
        attributes: { is_active: Boolean(p.is_active ?? true) },
        source: 'internal_catalog',
        source_url: '',
        source_license: 'Organization Private Inventory',
        verified: true,
        confidence_score: 100,
      },
      localProduct: {
        id: String(p.id),
        name: String(p.name || ''),
        barcode: String(p.barcode || candidates[0]),
        selling_price: Number(p.selling_price || 0),
        stock_quantity: Number(p.stock_quantity || 0),
        unit: String(p.unit || 'Piece'),
      },
    };
  }

  /**
   * Step 6: Search internal global catalogue (metadata only — never stock/prices/suppliers).
   */
  private async lookupGlobalCatalogue(
    candidates: string[],
    canonicalGtin14: string | null,
    accessToken?: string
  ): Promise<{ product: StandardProductResponse; sourceRecords: SourceRecordEntry[] } | null> {
    const db = getEffectiveDbClient(accessToken);
    if (!isSupabaseConfigured() || !db) {
      const hit = this.inMemoryGlobalCatalog.find(
        (g) =>
          g.verification_status === 'approved' &&
          candidates.includes(g.product.barcode.trim().toUpperCase())
      );
      if (!hit) return null;
      return {
        product: hit.product,
        sourceRecords: [
          {
            sourceCode: 'internal_catalog',
            displayName: 'QUIKER Global Catalogue',
            licenseClass: 'A',
            sourceLicense: hit.product.source_license,
            attributionText: null,
            commercialAllowed: true,
            fetchedAt: new Date().toISOString(),
            confidenceScore: 95,
            product: hit.product,
          },
        ],
      };
    }
    if (candidates.length === 0) return null;

    try {
      const { data: barcodeMatches } = await db
        .from('catalogue_product_barcodes')
        .select(
          'barcode_value, catalogue_products!inner(id, product_name, brand, category, manufacturer_gtin, image_url, description, manufacturer, country, quantity_label, unit, ingredients, nutrition, attributes, source_code, source_url, source_license, confidence_score, verification_status)'
        )
        .in('barcode_value', candidates)
        .eq('catalogue_products.verification_status', 'approved')
        .limit(1);

      let row = (barcodeMatches?.[0] as { barcode_value?: string; catalogue_products?: Record<string, unknown> } | undefined)
        ?.catalogue_products;
      let matchedBarcode = (barcodeMatches?.[0] as { barcode_value?: string } | undefined)?.barcode_value;

      if (!row) {
        const orFilters = [`manufacturer_gtin.in.(${candidates.map((c) => `"${c}"`).join(',')})`];
        if (canonicalGtin14) {
          orFilters.push(`gtin_normalized.eq.${canonicalGtin14}`);
        }
        const { data: directRows } = await db
          .from('catalogue_products')
          .select(
            'id, product_name, brand, category, manufacturer_gtin, image_url, description, manufacturer, country, quantity_label, unit, ingredients, nutrition, attributes, source_code, source_url, source_license, confidence_score, verification_status'
          )
          .eq('verification_status', 'approved')
          .or(orFilters.join(','))
          .limit(1);
        row = directRows?.[0];
        matchedBarcode = row?.manufacturer_gtin ? String(row.manufacturer_gtin) : candidates[0];
      }

      if (!row || !row.product_name) return null;

      const srcCode = String(row.source_code || 'internal_catalog');
      const srcMeta = getProviderMetadata(srcCode);
      const product: StandardProductResponse = {
        barcode: matchedBarcode || candidates[0],
        product_name: String(row.product_name),
        brand: String(row.brand || ''),
        category: String(row.category || 'General Retail'),
        description: String(row.description || ''),
        image_url: String(row.image_url || ''),
        manufacturer: String(row.manufacturer || row.brand || ''),
        country: String(row.country || ''),
        quantity: String(row.quantity_label || ''),
        unit: String(row.unit || 'Piece'),
        ingredients: Array.isArray(row.ingredients) ? (row.ingredients as string[]) : [],
        nutrition: (row.nutrition && typeof row.nutrition === 'object' ? row.nutrition : {}) as Record<string, string | number>,
        attributes: (row.attributes && typeof row.attributes === 'object' ? row.attributes : {}) as Record<string, string | number | boolean | string[]>,
        source: srcCode,
        source_url: String(row.source_url || ''),
        source_license: String(row.source_license || srcMeta?.sourceLicense || 'Quiker Shared Catalogue'),
        verified: true,
        confidence_score: Number(row.confidence_score || 92),
      };

      const sourceRecords: SourceRecordEntry[] = [
        {
          sourceCode: srcCode,
          displayName: srcMeta?.displayName || 'Quiker Shared Catalogue',
          licenseClass: srcMeta?.licenseClass || 'A',
          sourceLicense: product.source_license,
          attributionText: srcMeta?.attributionText || null,
          commercialAllowed: srcMeta?.commercialAllowed ?? true,
          fetchedAt: new Date().toISOString(),
          confidenceScore: product.confidence_score,
          product,
        },
      ];

      return { product, sourceRecords };
    } catch {
      return null;
    }
  }

  /**
   * Step 7: Intelligent selection of eligible providers for the detected industry & identifier type.
   * Never sends internal/restricted codes externally, and never queries irrelevant vertical APIs.
   */
  selectEligibleProviders(
    ctx: BarcodeLookupContext,
    detectedIndustry: string
  ): {
    eligible: BaseBarcodeProviderAdapter[];
    skipped: Array<{ providerId: string; reason: string }>;
  } {
    const skipped: Array<{ providerId: string; reason: string }> = [];
    const eligible: BaseBarcodeProviderAdapter[] = [];

    if (!ctx.parsed.externalSearchable) {
      return {
        eligible: [],
        skipped: [
          {
            providerId: 'all_external',
            reason: ctx.parsed.validationReason || 'Barcode is not an unrestricted global GTIN/ISBN.',
          },
        ],
      };
    }

    const sorted = [...this.adapters].sort((a, b) => a.getPriority() - b.getPriority());

    for (const adapter of sorted) {
      const scopeMatch =
        detectedIndustry === 'general_retail' ||
        adapter.categoryScopes.includes(detectedIndustry) ||
        adapter.categoryScopes.includes('general_retail');

      if (!scopeMatch) {
        skipped.push({
          providerId: adapter.id,
          reason: `Irrelevant for detected industry '${detectedIndustry}'`,
        });
        continue;
      }

      // Skip pharma adapters when barcode is not pharma-prefixed and industry isn't pharma
      if ((adapter.id === 'openfda_ndc' || adapter.id === 'dailymed') && detectedIndustry !== 'pharma') {
        const hasUsPharmaPrefix = ctx.parsed.lookupCandidates.some(
          (c) => (c.length === 12 && c.startsWith('3')) || (c.length === 13 && c.startsWith('03'))
        );
        if (!hasUsPharmaPrefix) {
          skipped.push({ providerId: adapter.id, reason: 'Not a pharma/NDC code' });
          continue;
        }
      }

      // Skip books-only adapters unless identifier is ISBN or industry is books
      if ((adapter.id === 'open_library' || adapter.id === 'google_books') && !ctx.parsed.isbn13 && !ctx.parsed.isbn10 && detectedIndustry !== 'books') {
        skipped.push({ providerId: adapter.id, reason: 'Not an ISBN or books category scan' });
        continue;
      }

      eligible.push(adapter);
    }

    return { eligible, skipped };
  }

  /**
   * Persist verified external product metadata + source provenance safely.
   * Respects incompatible licenses by storing each provider separately in `product_source_records`.
   */
  private async persistExternalLookupRecords(
    primary: StandardProductResponse,
    sourceRecords: SourceRecordEntry[],
    conflictingRecords: SourceRecordEntry[],
    ctx: BarcodeLookupContext,
    industry: string
  ): Promise<void> {
    const db = getEffectiveDbClient(ctx.accessToken);
    if (!isSupabaseConfigured() || !db) return;
    if (!ctx.parsed.hasValidCheckDigit || ctx.parsed.isRestrictedCirculation) return;

    try {
      let catalogueProductId: string | null = null;
      const gtin = ctx.parsed.canonicalGtin14 || primary.barcode;

      const { data: existingCat } = await db
        .from('catalogue_products')
        .select('id, verification_status')
        .or(`manufacturer_gtin.eq.${primary.barcode},gtin_normalized.eq.${gtin}`)
        .limit(1)
        .maybeSingle();

      if (existingCat?.id) {
        catalogueProductId = existingCat.id;
      } else {
        const { data: inserted } = await db
          .from('catalogue_products')
          .insert([
            {
              product_name: primary.product_name,
              brand: primary.brand || null,
              category: primary.category || null,
              manufacturer_gtin: primary.barcode,
              gtin_normalized: ctx.parsed.canonicalGtin14,
              symbology: ctx.parsed.symbology,
              identifier_type: ctx.parsed.identifierType,
              industry_category: industry,
              description: primary.description || null,
              image_url: primary.image_url || null,
              manufacturer: primary.manufacturer || null,
              country: primary.country || null,
              quantity_label: primary.quantity || null,
              unit: primary.unit || 'Piece',
              ingredients: primary.ingredients,
              nutrition: primary.nutrition,
              attributes: primary.attributes,
              source_code: primary.source,
              source_url: primary.source_url || null,
              source_license: primary.source_license,
              confidence_score: primary.confidence_score,
              // External API hits are saved as 'pending' and NEVER auto-approved as verified global records
              verification_status: 'pending',
              verified_at: null,
              source_reference: `API:${primary.source}`,
            },
          ])
          .select('id')
          .maybeSingle();

        catalogueProductId = inserted?.id || null;

        if (catalogueProductId) {
          await db.from('catalogue_product_barcodes').upsert(
            [
              {
                catalogue_product_id: catalogueProductId,
                barcode_value: primary.barcode,
                normalized_gtin: ctx.parsed.canonicalGtin14,
                gs1_company_prefix: ctx.parsed.gs1CompanyPrefixHint,
                symbology: ctx.parsed.symbology,
                barcode_type:
                  ctx.parsed.symbology === 'UPC_A'
                    ? 'UPC-12'
                    : ctx.parsed.symbology === 'EAN_8'
                    ? 'EAN-8'
                    : 'EAN-13',
                is_primary: true,
              },
            ],
            { onConflict: 'barcode_value' }
          );
        }
      }

      const conflictSources = new Set(conflictingRecords.map((r) => r.sourceCode));
      for (const rec of sourceRecords) {
        await db.from('product_source_records').upsert(
          [
            {
              catalogue_product_id: catalogueProductId,
              source_code: rec.sourceCode,
              barcode: rec.product.barcode || primary.barcode,
              normalized_gtin: ctx.parsed.canonicalGtin14,
              product_name: rec.product.product_name,
              brand: rec.product.brand || null,
              category: rec.product.category || null,
              description: rec.product.description || null,
              image_url: rec.product.image_url || null,
              manufacturer: rec.product.manufacturer || null,
              country: rec.product.country || null,
              quantity_label: rec.product.quantity || null,
              unit: rec.product.unit || null,
              source_url: rec.product.source_url || null,
              source_license: rec.sourceLicense,
              confidence_score: rec.confidenceScore,
              verified: rec.product.verified,
              has_conflict: conflictSources.has(rec.sourceCode),
              normalized_payload: rec.product as unknown as Record<string, unknown>,
              fetched_at: rec.fetchedAt,
            },
          ],
          { onConflict: 'source_code,barcode' }
        );
      }

      if (primary.brand && primary.brand.trim().length >= 2) {
        await db
          .from('product_brands')
          .upsert(
            [
              {
                name: primary.brand.trim(),
                manufacturer: primary.manufacturer?.trim() || null,
                country: primary.country?.trim() || null,
              },
            ],
            { onConflict: 'name' }
          );
      }

      if (catalogueProductId && primary.image_url && /^https?:\/\//i.test(primary.image_url)) {
        await db.from('product_images').insert([
          {
            catalogue_product_id: catalogueProductId,
            image_url: primary.image_url,
            source_code: primary.source,
            source_license: primary.source_license,
            is_primary: true,
          },
        ]);
      }
    } catch {
      // Non-blocking audit/global-catalog save
    }
  }

  private async recordLookupLogAndUnknown(
    response: BarcodeLookupResponse,
    storeId?: string,
    userId?: string,
    industryHint?: string,
    accessToken?: string
  ): Promise<void> {
    this.inMemoryTelemetry.totalSearches += 1;
    if (response.found) {
      this.inMemoryTelemetry.successfulLookups += 1;
      if (response.cacheHit) this.inMemoryTelemetry.cacheHits += 1;
      if (
        response.matchedScope === 'organization_inventory' ||
        response.matchedScope === 'global_catalog'
      ) {
        this.inMemoryTelemetry.internalHits += 1;
      } else if (response.matchedScope === 'external_api') {
        this.inMemoryTelemetry.externalHits += 1;
      }
    } else {
      this.inMemoryTelemetry.failedLookups += 1;
    }

    const logItem: LookupLogItem = {
      id: crypto.randomUUID(),
      store_id: storeId || null,
      user_id: userId || null,
      raw_barcode: response.parsed.raw,
      normalized_barcode: response.parsed.cleanCode,
      symbology: response.parsed.symbology,
      identifier_type: response.parsed.identifierType,
      industry_hint: industryHint || null,
      matched_scope: response.matchedScope,
      provider_id: response.product?.source || null,
      cache_hit: response.cacheHit,
      found: response.found,
      confidence_score: response.product?.confidence_score || 0,
      response_time_ms: response.lookupLatencyMs,
      status: response.found ? 'ok' : 'not_found',
      created_at: new Date().toISOString(),
    };

    this.recentLogs.unshift(logItem);
    if (this.recentLogs.length > 200) {
      this.recentLogs.length = 200;
    }

    if (!response.found && response.parsed.cleanCode) {
      const uKey = `${storeId || 'default'}:${response.parsed.cleanCode}`;
      const existing = this.unknownQueue.get(uKey);
      const nowIso = new Date().toISOString();
      this.unknownQueue.set(uKey, {
        raw_barcode: response.parsed.raw,
        normalized_barcode: response.parsed.cleanCode,
        symbology: response.parsed.symbology,
        industry_hint: industryHint || null,
        store_id: storeId || null,
        scan_count: (existing?.scan_count || 0) + 1,
        status: existing?.status || 'open',
        first_seen_at: existing?.first_seen_at || nowIso,
        last_seen_at: nowIso,
      });
    }

    const db = getEffectiveDbClient(accessToken);
    if (!isSupabaseConfigured() || !db) return;

    try {
      await db.from('barcode_lookup_logs').insert([
        {
          store_id: logItem.store_id,
          user_id: logItem.user_id,
          raw_barcode: logItem.raw_barcode,
          normalized_barcode: logItem.normalized_barcode,
          symbology: logItem.symbology,
          identifier_type: logItem.identifier_type,
          industry_hint: logItem.industry_hint,
          matched_scope: logItem.matched_scope,
          provider_id: logItem.provider_id,
          cache_hit: logItem.cache_hit,
          found: logItem.found,
          confidence_score: logItem.confidence_score,
          response_time_ms: logItem.response_time_ms,
          status: logItem.status,
        },
      ]);

      if (!response.found && response.parsed.cleanCode && storeId) {
        await db.from('barcode_unknown_queue').upsert(
          [
            {
              store_id: storeId,
              raw_barcode: response.parsed.raw,
              normalized_barcode: response.parsed.cleanCode,
              symbology: response.parsed.symbology,
              industry_hint: industryHint || null,
              last_seen_by: userId || null,
              last_seen_at: new Date().toISOString(),
            },
          ],
          { onConflict: 'store_id,normalized_barcode' }
        );
      }

      // Persist daily rate-limit usage counters to DB when service role is active
      if (hasServiceRoleKey() && supabaseAdmin && response.providersQueried.length > 0) {
        const dayKey = new Date().toISOString().slice(0, 10);
        const tomorrowReset = new Date(Date.now() + 86_400_000).toISOString();
        for (const pid of response.providersQueried) {
          const adapter = this.adapters.find((a) => a.id === pid);
          const rl = adapter?.getRateLimitStatus();
          if (rl) {
            await supabaseAdmin.from('api_rate_limits').upsert(
              [
                {
                  provider_id: pid,
                  window_key: dayKey,
                  window_type: 'day',
                  request_count: rl.dailyUsed,
                  limit_max: rl.dailyLimit,
                  remaining_quota: rl.remainingQuota,
                  reset_at: tomorrowReset,
                  updated_at: new Date().toISOString(),
                },
              ],
              { onConflict: 'provider_id,window_key,window_type' }
            );
          }
        }
      }
    } catch {
      // Non-blocking DB logging
    }
  }

  /**
   * Main 15-step Centralized Lookup Entrypoint.
   */
  async lookupBarcode(input: {
    barcode: string;
    storeId?: string;
    userId?: string;
    accessToken?: string;
    industryHint?: BusinessIndustry;
    categoryHint?: string;
    countryHint?: string;
    formatHint?: BarcodeSymbology;
    preferExternal?: boolean;
    includeExternal?: boolean;
    bypassCache?: boolean;
  }): Promise<BarcodeLookupResponse> {
    const started = Date.now();
    await this.syncProviderConfigsFromDb(input.accessToken);
    const parsed = parseAndValidateBarcode(input.barcode, input.formatHint);
    const detectedIndustry = detectIndustryFromHints(parsed, input.industryHint, input.categoryHint);

    const ctx: BarcodeLookupContext = {
      rawBarcode: input.barcode,
      parsed,
      storeId: input.storeId,
      userId: input.userId,
      accessToken: input.accessToken,
      industryHint: input.industryHint,
      categoryHint: input.categoryHint,
      countryHint: input.countryHint || 'IN',
      preferExternal: input.preferExternal,
      bypassCache: input.bypassCache,
    };

    const finish = async (res: Omit<BarcodeLookupResponse, 'lookupLatencyMs'>): Promise<BarcodeLookupResponse> => {
      const full: BarcodeLookupResponse = {
        ...res,
        lookupLatencyMs: Date.now() - started,
      };
      await this.recordLookupLogAndUnknown(full, input.storeId, input.userId, detectedIndustry, input.accessToken);
      return full;
    };

    if (!parsed.cleanCode || parsed.identifierType === 'INVALID') {
      return finish({
        found: false,
        product: null,
        matchedScope: 'not_found',
        cacheHit: false,
        parsed,
        gs1Data: parsed.gs1Data,
        sourceRecords: [],
        conflictingRecords: [],
        providersQueried: [],
        providersSkipped: [{ providerId: 'all_external', reason: parsed.validationReason || 'Invalid barcode' }],
        localProduct: null,
        manualRegistrationRequired: true,
      });
    }

    // Step 5 & 6: Organization inventory & Global catalogue
    let internalHit: {
      product: StandardProductResponse;
      matchedScope: 'organization_inventory' | 'global_catalog';
      sourceRecords: SourceRecordEntry[];
      localProduct: BarcodeLookupResponse['localProduct'];
    } | null = null;

    if (!input.preferExternal) {
      const orgHit = await this.lookupOrganizationInventory(parsed.lookupCandidates, input.storeId, input.accessToken);
      if (orgHit) {
        internalHit = {
          product: orgHit.product,
          matchedScope: 'organization_inventory',
          sourceRecords: [
            {
              sourceCode: 'internal_catalog',
              displayName: 'Organization Inventory',
              licenseClass: 'A',
              sourceLicense: 'Organization Private Inventory',
              attributionText: null,
              commercialAllowed: true,
              fetchedAt: new Date().toISOString(),
              confidenceScore: 100,
              product: orgHit.product,
            },
          ],
          localProduct: orgHit.localProduct,
        };
      } else {
        const globalHit = await this.lookupGlobalCatalogue(parsed.lookupCandidates, parsed.canonicalGtin14, input.accessToken);
        if (globalHit) {
          internalHit = {
            product: globalHit.product,
            matchedScope: 'global_catalog',
            sourceRecords: globalHit.sourceRecords,
            localProduct: null,
          };
        }
      }

      if (internalHit && !input.includeExternal) {
        return finish({
          found: true,
          product: internalHit.product,
          matchedScope: internalHit.matchedScope,
          cacheHit: false,
          parsed,
          gs1Data: parsed.gs1Data,
          sourceRecords: internalHit.sourceRecords,
          conflictingRecords: [],
          providersQueried: [],
          providersSkipped: [],
          localProduct: internalHit.localProduct,
          manualRegistrationRequired: false,
        });
      }
    }

    // Step 7: Response cache check (before hitting external APIs)
    const cacheKey = `barcode:${parsed.canonicalGtin14 || parsed.cleanCode}:${detectedIndustry}`;
    if (!input.bypassCache) {
      const cached = await sharedBarcodeCache.get<{
        product: StandardProductResponse | null;
        sourceRecords: SourceRecordEntry[];
        conflictingRecords: SourceRecordEntry[];
      }>(cacheKey, input.accessToken);
      if (cached && (cached.product || !internalHit)) {
        const mergedSources = internalHit
          ? [
              ...internalHit.sourceRecords,
              ...(cached.sourceRecords || []).filter(
                (r) => !internalHit!.sourceRecords.some((i) => i.sourceCode === r.sourceCode)
              ),
            ]
          : cached.sourceRecords || [];
        return finish({
          found: Boolean(internalHit || cached.product),
          product: internalHit ? internalHit.product : cached.product,
          matchedScope: internalHit ? internalHit.matchedScope : cached.product ? 'cache' : 'not_found',
          cacheHit: Boolean(cached.product) && !internalHit,
          parsed,
          gs1Data: parsed.gs1Data,
          sourceRecords: mergedSources,
          conflictingRecords: cached.conflictingRecords || [],
          providersQueried: [],
          providersSkipped: [{ providerId: 'cache', reason: 'Served from response cache' }],
          localProduct: internalHit ? internalHit.localProduct : null,
          manualRegistrationRequired: !internalHit && !cached.product,
        });
      }
    }

    // Step 8: Filter eligible providers & check availability
    const { eligible, skipped } = this.selectEligibleProviders(ctx, detectedIndustry);
    const activeAdapters: BaseBarcodeProviderAdapter[] = [];
    for (const adapter of eligible) {
      const avail = await adapter.checkAvailability();
      if (!avail.available) {
        skipped.push({ providerId: adapter.id, reason: avail.reason || 'Unavailable' });
      } else {
        activeAdapters.push(adapter);
      }
    }

    if (activeAdapters.length === 0) {
      if (internalHit) {
        return finish({
          found: true,
          product: internalHit.product,
          matchedScope: internalHit.matchedScope,
          cacheHit: false,
          parsed,
          gs1Data: parsed.gs1Data,
          sourceRecords: internalHit.sourceRecords,
          conflictingRecords: [],
          providersQueried: [],
          providersSkipped: skipped,
          localProduct: internalHit.localProduct,
          manualRegistrationRequired: false,
        });
      }
      return finish({
        found: false,
        product: null,
        matchedScope: 'not_found',
        cacheHit: false,
        parsed,
        gs1Data: parsed.gs1Data,
        sourceRecords: [],
        conflictingRecords: [],
        providersQueried: [],
        providersSkipped: skipped,
        localProduct: null,
        manualRegistrationRequired: true,
      });
    }

    // Step 9: Deduplicate concurrent lookups + parallel fault-isolated external calls
    const dedupeKey = `inflight:${parsed.canonicalGtin14 || parsed.cleanCode}:${detectedIndustry}`;
    const externalOutcome = await sharedBarcodeCache.dedupeInflight(dedupeKey, async () => {
      const settled = await Promise.allSettled(activeAdapters.map((a) => a.lookupBarcode(ctx)));
      const hits: SourceRecordEntry[] = [];
      const queried: string[] = [];

      settled.forEach((result, idx) => {
        const adapter = activeAdapters[idx];
        queried.push(adapter.id);
        if (result.status === 'fulfilled' && result.value.found && result.value.product) {
          hits.push({
            sourceCode: adapter.id,
            displayName: adapter.displayName,
            licenseClass: adapter.licenseClass,
            sourceLicense: adapter.sourceLicense,
            attributionText: adapter.attributionText,
            commercialAllowed: adapter.commercialAllowed,
            fetchedAt: new Date().toISOString(),
            confidenceScore: 0,
            product: result.value.product,
          });
        }
      });

      const merged = resolveMatchedProviderRecords(hits, parsed);
      return { merged, queried };
    });

    const { merged, queried } = externalOutcome;

      if (merged.primary) {
      await sharedBarcodeCache.set(
        cacheKey,
        {
          product: merged.primary,
          sourceRecords: merged.sourceRecords,
          conflictingRecords: merged.conflictingRecords,
        },
        {
          barcode: parsed.cleanCode,
          normalizedGtin: parsed.canonicalGtin14,
          providerId: merged.primary.source,
          found: true,
          ttlSeconds: getProviderMetadata(merged.primary.source)?.cacheTtlSeconds || 604800,
          accessToken: input.accessToken,
        }
      );

      await this.persistExternalLookupRecords(
        merged.primary,
        merged.sourceRecords,
        merged.conflictingRecords,
        ctx,
        detectedIndustry
      );

      const combinedSources = internalHit
        ? [
            ...internalHit.sourceRecords,
            ...merged.sourceRecords.filter(
              (r) => !internalHit!.sourceRecords.some((i) => i.sourceCode === r.sourceCode)
            ),
          ]
        : merged.sourceRecords;

      return finish({
        found: true,
        product: internalHit ? internalHit.product : merged.primary,
        matchedScope: internalHit ? internalHit.matchedScope : 'external_api',
        cacheHit: false,
        parsed,
        gs1Data: parsed.gs1Data,
        sourceRecords: combinedSources,
        conflictingRecords: merged.conflictingRecords,
        providersQueried: queried,
        providersSkipped: skipped,
        localProduct: internalHit ? internalHit.localProduct : null,
        manualRegistrationRequired: false,
      });
    }

    if (internalHit) {
      return finish({
        found: true,
        product: internalHit.product,
        matchedScope: internalHit.matchedScope,
        cacheHit: false,
        parsed,
        gs1Data: parsed.gs1Data,
        sourceRecords: internalHit.sourceRecords,
        conflictingRecords: [],
        providersQueried: queried,
        providersSkipped: skipped,
        localProduct: internalHit.localProduct,
        manualRegistrationRequired: false,
      });
    }

    // Short negative cache (10 minutes) so repeated misses don't hammer APIs
    await sharedBarcodeCache.set(
      cacheKey,
      { product: null, sourceRecords: [], conflictingRecords: [] },
      {
        barcode: parsed.cleanCode,
        normalizedGtin: parsed.canonicalGtin14,
        providerId: queried[0] || 'internal_catalog',
        found: false,
        ttlSeconds: 600,
        accessToken: input.accessToken,
      }
    );

    return finish({
      found: false,
      product: null,
      matchedScope: 'not_found',
      cacheHit: false,
      parsed,
      gs1Data: parsed.gs1Data,
      sourceRecords: [],
      conflictingRecords: [],
      providersQueried: queried,
      providersSkipped: skipped,
      localProduct: null,
      manualRegistrationRequired: true,
    });
  }

  /**
   * Manual product registration workflow when external DBs do not identify a barcode.
   */
  async registerManualBarcode(input: ManualRegistrationInput) {
    const parsed = parseAndValidateBarcode(input.barcode);
    if (!parsed.cleanCode || parsed.identifierType === 'INVALID') {
      throw new AppError(parsed.validationReason || 'Invalid barcode value', 400, 'INVALID_BARCODE');
    }

    const storeId = await this.resolveStoreIdForUser(input.user_id, input.store_id, input.accessToken);

    // Clear unknown queue entry in memory
    const uKey = `${storeId || 'default'}:${parsed.cleanCode}`;
    const existingUnknown = this.unknownQueue.get(uKey);
    if (existingUnknown) {
      existingUnknown.status = input.publish_to_shared_catalogue ? 'published' : 'registered';
    }

    const db = getEffectiveDbClient(input.accessToken);
    if (!isSupabaseConfigured() || !db) {
      const effectiveStore = storeId || 'local-store';
      const created = {
        id: crypto.randomUUID(),
        store_id: effectiveStore,
        name: input.product_name.trim(),
        brand: input.brand?.trim() || '',
        category: input.category.trim(),
        sku: input.sku?.trim() || `SKU-${parsed.cleanCode.slice(-6)}`,
        barcode: parsed.cleanCode,
        manufacturer: input.manufacturer?.trim() || input.brand?.trim() || '',
        purchase_price: input.purchase_price,
        selling_price: input.selling_price,
        gst_percent: input.tax_percent ?? 0,
        stock_quantity: input.quantity ?? 0,
        unit: input.unit || 'Piece',
        image_url: input.image_url || '',
        created_at: new Date().toISOString(),
      };
      this.inMemoryStoreProducts.unshift({
        ...created,
        supplier_name: input.supplier_name,
      });

      let publishedToCatalogue = false;
      let submissionStatus: 'pending' | 'approved' | null = null;
      if (input.publish_to_shared_catalogue && parsed.externalSearchable) {
        const status = input.user_role === 'super_admin' ? 'approved' : 'pending';
        submissionStatus = status;
        this.inMemoryGlobalCatalog.unshift({
          id: crypto.randomUUID(),
          verification_status: status,
          submitted_by_store_id: effectiveStore,
          product: {
            barcode: parsed.cleanCode,
            product_name: created.name,
            brand: created.brand,
            category: created.category,
            description: '',
            image_url: created.image_url,
            manufacturer: created.manufacturer,
            country: '',
            quantity: '',
            unit: created.unit,
            ingredients: [],
            nutrition: {},
            attributes: {},
            source: 'internal_catalog',
            source_url: '',
            source_license: 'Verified Store Submission',
            verified: status === 'approved',
            confidence_score: status === 'approved' ? 95 : 70,
          },
        });
        publishedToCatalogue = status === 'approved';
      }
      return { product: created, publishedToCatalogue, submissionStatus };
    }

    if (!storeId) {
      throw new AppError('Authorized store workspace is required to register a product.', 400, 'STORE_REQUIRED');
    }

    const { data: createdProd, error: insertErr } = await db
      .from('products')
      .insert([
        {
          store_id: storeId,
          name: input.product_name.trim(),
          brand: input.brand?.trim() || null,
          category: input.category.trim(),
          sku: input.sku?.trim() || null,
          barcode: parsed.cleanCode,
          purchase_price: input.purchase_price,
          selling_price: input.selling_price,
          stock_quantity: input.quantity ?? 0,
          unit: input.unit || 'Piece',
          image_url: input.image_url || null,
          is_active: true,
        },
      ])
      .select('id, store_id, name, brand, category, barcode, purchase_price, selling_price, stock_quantity, unit, image_url, created_at')
      .single();

    if (insertErr) {
      throw new AppError(insertErr.message, 400, 'REGISTRATION_FAILED', insertErr);
    }

    await db.from('product_barcodes').upsert(
      [
        {
          product_id: createdProd.id,
          barcode: parsed.cleanCode,
          barcode_type: parsed.symbology,
          is_primary: true,
          source: 'MANUAL_REGISTRATION',
          is_active: true,
        },
      ],
      { onConflict: 'barcode' }
    );

    if (input.quantity && input.quantity > 0 && input.batch_no) {
      await db.from('batches').insert([
        {
          store_id: storeId,
          product_id: createdProd.id,
          product_name: createdProd.name,
          batch_no: input.batch_no,
          expiry_date: input.expiry_date || null,
          qty_received: input.quantity,
          qty_remaining: input.quantity,
          purchase_price: input.purchase_price,
          selling_price: input.selling_price,
          supplier_name: input.supplier_name || null,
        },
      ]);
    }

    await db
      .from('barcode_unknown_queue')
      .update({
        status: 'registered',
        registered_product_id: createdProd.id,
      })
      .eq('store_id', storeId)
      .eq('normalized_barcode', parsed.cleanCode);

    // Publish metadata-only ONLY if explicitly requested by super_admin/admin and barcode is unrestricted valid GTIN
    let publishedToCatalogue = false;
    if (
      input.publish_to_shared_catalogue &&
      parsed.externalSearchable &&
      (input.user_role === 'super_admin' || input.user_role === 'owner' || input.user_role === 'admin')
    ) {
      const status = input.user_role === 'super_admin' ? 'approved' : 'pending';
      const { data: catRow } = await db
        .from('catalogue_products')
        .upsert(
          [
            {
              product_name: createdProd.name,
              brand: createdProd.brand,
              category: createdProd.category,
              manufacturer_gtin: parsed.cleanCode,
              gtin_normalized: parsed.canonicalGtin14,
              symbology: parsed.symbology,
              identifier_type: parsed.identifierType,
              manufacturer: input.manufacturer?.trim() || createdProd.brand,
              unit: createdProd.unit,
              image_url: createdProd.image_url,
              source_code: 'internal_catalog',
              source_license: 'Verified Store Submission',
              confidence_score: input.user_role === 'super_admin' ? 95 : 70,
              verification_status: status,
            },
          ],
          { onConflict: 'manufacturer_gtin' }
        )
        .select('id')
        .maybeSingle();

      publishedToCatalogue = Boolean(catRow?.id);
    }

    return { product: createdProd, publishedToCatalogue };
  }

  getProvidersOverview(): {
    activeAdapters: ProviderStatusSnapshot[];
    referenceMatrix: typeof PROVIDER_METADATA_MATRIX;
  } {
    return {
      activeAdapters: this.adapters.map((a) => a.getProviderStatus()),
      referenceMatrix: PROVIDER_METADATA_MATRIX,
    };
  }

  async getIntegrationsDashboard(storeId?: string, accessToken?: string) {
    await this.syncProviderConfigsFromDb(accessToken);
    const { activeAdapters, referenceMatrix } = this.getProvidersOverview();
    const cacheStats = sharedBarcodeCache.getStats();

    let totalSearches = this.inMemoryTelemetry.totalSearches;
    let successfulLookups = this.inMemoryTelemetry.successfulLookups;
    let failedLookups = this.inMemoryTelemetry.failedLookups;
    let internalHits = this.inMemoryTelemetry.internalHits;
    let externalHits = this.inMemoryTelemetry.externalHits;
    let cachedProductCount = cacheStats.memoryEntries;
    let unknownBarcodeCount = Array.from(this.unknownQueue.values()).filter((u) => u.status === 'open').length;

    const db = getEffectiveDbClient(accessToken);
    if (isSupabaseConfigured() && db) {
      try {
        let logQuery = db
          .from('barcode_lookup_logs')
          .select('found, matched_scope, cache_hit', { count: 'exact' })
          .limit(500);
        if (storeId) logQuery = logQuery.eq('store_id', storeId);
        const { data: logsData } = await logQuery;

        if (logsData && logsData.length > 0) {
          totalSearches = logsData.length;
          successfulLookups = logsData.filter((l) => l.found).length;
          failedLookups = totalSearches - successfulLookups;
          internalHits = logsData.filter(
            (l) => l.matched_scope === 'organization_inventory' || l.matched_scope === 'global_catalog'
          ).length;
          externalHits = logsData.filter((l) => l.matched_scope === 'external_api').length;
        }

        const { count: dbCacheCount } = await db
          .from('api_response_cache')
          .select('cache_key', { count: 'exact', head: true })
          .gt('expires_at', new Date().toISOString());
        if (typeof dbCacheCount === 'number') cachedProductCount = dbCacheCount;

        let unkQuery = db
          .from('barcode_unknown_queue')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'open');
        if (storeId) unkQuery = unkQuery.eq('store_id', storeId);
        const { count: dbUnknown } = await unkQuery;
        if (typeof dbUnknown === 'number') unknownBarcodeCount = dbUnknown;
      } catch {
        // Keep runtime telemetry fallback cleanly
      }
    }

    return {
      summary: {
        totalSearches,
        successfulLookups,
        failedLookups,
        internalHits,
        externalHits,
        cacheHits: this.inMemoryTelemetry.cacheHits,
        cachedProductCount,
        unknownBarcodeCount,
      },
      providers: activeAdapters,
      providerMatrix: referenceMatrix,
    };
  }

  async toggleProviderConfig(providerId: string, enabled: boolean, userId?: string, accessToken?: string) {
    const adapter = this.adapters.find((a) => a.id === providerId);
    if (!adapter) {
      throw new AppError(`Unknown barcode provider '${providerId}'`, 404, 'PROVIDER_NOT_FOUND');
    }

    setProviderRuntimeOverride(providerId, { enabledOverride: enabled });

    const db = getEffectiveDbClient(accessToken);
    if (isSupabaseConfigured() && db) {
      try {
        await db
          .from('api_provider_configs')
          .update({ enabled, updated_by: userId || null, updated_at: new Date().toISOString() })
          .eq('provider_id', providerId);
      } catch {
        // Keep runtime toggle active
      }
    }

    return adapter.getProviderStatus();
  }

  async getLookupHistory(storeId?: string, limit = 50, accessToken?: string): Promise<LookupLogItem[]> {
    const db = getEffectiveDbClient(accessToken);
    if (isSupabaseConfigured() && db) {
      try {
        let q = db
          .from('barcode_lookup_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(limit);
        if (storeId) q = q.eq('store_id', storeId);
        const { data } = await q;
        if (data && data.length > 0) return data as LookupLogItem[];
      } catch {
        // Fallback to in-memory ring buffer
      }
    }
    return this.recentLogs
      .filter((l) => !storeId || l.store_id === storeId)
      .slice(0, limit);
  }

  async getUnknownBarcodes(storeId?: string, limit = 50, accessToken?: string): Promise<UnknownBarcodeEntry[]> {
    const db = getEffectiveDbClient(accessToken);
    if (isSupabaseConfigured() && db) {
      try {
        let q = db
          .from('barcode_unknown_queue')
          .select('raw_barcode, normalized_barcode, symbology, industry_hint, store_id, scan_count, status, first_seen_at, last_seen_at')
          .eq('status', 'open')
          .order('last_seen_at', { ascending: false })
          .limit(limit);
        if (storeId) q = q.eq('store_id', storeId);
        const { data } = await q;
        if (data && data.length > 0) return data as UnknownBarcodeEntry[];
      } catch {
        // Fallback to in-memory map
      }
    }

    return Array.from(this.unknownQueue.values())
      .filter((u) => u.status === 'open' && (!storeId || u.store_id === storeId))
      .slice(0, limit);
  }

  /**
   * Submits an unknown or store product's non-sensitive metadata for Global Catalogue
   * verification (no stock, prices, suppliers, or store private info is shared).
   */
  async submitForGlobalVerification(input: GlobalSubmissionInput) {
    const parsed = parseAndValidateBarcode(input.barcode);
    if (!parsed.cleanCode || parsed.identifierType === 'INVALID') {
      throw new AppError(parsed.validationReason || 'Invalid barcode value', 400, 'INVALID_BARCODE');
    }

    const storeId = await this.resolveStoreIdForUser(input.user_id, input.store_id, input.accessToken);
    const status: 'pending' | 'approved' = input.user_role === 'super_admin' ? 'approved' : 'pending';

    const uKey = `${storeId || 'default'}:${parsed.cleanCode}`;
    const existingUnknown = this.unknownQueue.get(uKey);
    if (existingUnknown) {
      existingUnknown.status = status === 'approved' ? 'published' : 'registered';
    }

    const db = getEffectiveDbClient(input.accessToken);
    if (!isSupabaseConfigured() || !db) {
      const existingIdx = this.inMemoryGlobalCatalog.findIndex(
        (g) => g.product.barcode.toUpperCase() === parsed.cleanCode.toUpperCase()
      );
      const id = existingIdx >= 0 ? this.inMemoryGlobalCatalog[existingIdx].id : crypto.randomUUID();
      const product: StandardProductResponse = {
        barcode: parsed.cleanCode,
        product_name: input.product_name.trim(),
        brand: input.brand?.trim() || '',
        category: input.category.trim(),
        description: input.description?.trim() || '',
        image_url: input.image_url?.trim() || '',
        manufacturer: input.manufacturer?.trim() || input.brand?.trim() || '',
        country: '',
        quantity: '',
        unit: input.unit?.trim() || 'Piece',
        ingredients: [],
        nutrition: {},
        attributes: {},
        source: 'internal_catalog',
        source_url: '',
        source_license: 'Verified Global Catalogue Submission',
        verified: status === 'approved',
        confidence_score: status === 'approved' ? 95 : 70,
      };
      const rec: InMemoryGlobalRecord = {
        id,
        verification_status: status,
        submitted_by_store_id: storeId || null,
        product,
      };
      if (existingIdx >= 0) this.inMemoryGlobalCatalog[existingIdx] = rec;
      else this.inMemoryGlobalCatalog.unshift(rec);
      return { id, verificationStatus: status, product };
    }

    const { data: existingCat } = await db
      .from('catalogue_products')
      .select('id, verification_status')
      .eq('manufacturer_gtin', parsed.cleanCode)
      .limit(1)
      .maybeSingle();

    if (existingCat?.id && existingCat.verification_status === 'approved') {
      return {
        id: String(existingCat.id),
        verificationStatus: 'approved' as const,
        alreadyVerified: true,
      };
    }

    const { data: upserted, error } = await db
      .from('catalogue_products')
      .upsert(
        [
          {
            product_name: input.product_name.trim(),
            brand: input.brand?.trim() || null,
            category: input.category.trim(),
            manufacturer_gtin: parsed.cleanCode,
            gtin_normalized: parsed.canonicalGtin14,
            symbology: parsed.symbology,
            identifier_type: parsed.identifierType,
            manufacturer: input.manufacturer?.trim() || input.brand?.trim() || null,
            unit: input.unit?.trim() || 'Piece',
            description: input.description?.trim() || null,
            image_url: input.image_url?.trim() || null,
            source_code: 'internal_catalog',
            source_license: 'Submitted Store Product Metadata',
            confidence_score: status === 'approved' ? 95 : 70,
            verification_status: status,
            verified_at: status === 'approved' ? new Date().toISOString() : null,
            submitted_by_store_id: storeId || null,
            submitted_by: input.user_id || null,
          },
        ],
        { onConflict: 'manufacturer_gtin' }
      )
      .select('id')
      .single();

    if (error) {
      throw new AppError(error.message, 400, 'GLOBAL_SUBMISSION_FAILED', error);
    }

    if (parsed.externalSearchable) {
      await db.from('catalogue_product_barcodes').upsert(
        [
          {
            catalogue_product_id: upserted.id,
            barcode_value: parsed.cleanCode,
            normalized_gtin: parsed.canonicalGtin14,
            gs1_company_prefix: parsed.gs1CompanyPrefixHint,
            symbology: parsed.symbology,
            barcode_type:
              parsed.symbology === 'UPC_A'
                ? 'UPC-12'
                : parsed.symbology === 'EAN_8'
                ? 'EAN-8'
                : 'EAN-13',
            is_primary: true,
          },
        ],
        { onConflict: 'barcode_value' }
      );
    }

    if (storeId) {
      await db
        .from('barcode_unknown_queue')
        .update({
          status: status === 'approved' ? 'published' : 'registered',
          catalogue_product_id: upserted.id,
        })
        .eq('store_id', storeId)
        .eq('normalized_barcode', parsed.cleanCode);
    }

    return {
      id: String(upserted.id),
      verificationStatus: status,
    };
  }

  /**
   * Super Admin approval of a pending Global Catalogue submission.
   */
  async approveGlobalSubmission(catalogueProductId: string, userRole?: string, accessToken?: string) {
    if (userRole !== 'super_admin') {
      throw new AppError('Only Super Admin can approve global catalogue entries.', 403, 'FORBIDDEN');
    }

    const db = getEffectiveDbClient(accessToken);
    if (!isSupabaseConfigured() || !db) {
      const idx = this.inMemoryGlobalCatalog.findIndex((g) => g.id === catalogueProductId);
      if (idx < 0) throw new AppError('Global submission not found', 404, 'NOT_FOUND');
      this.inMemoryGlobalCatalog[idx].verification_status = 'approved';
      this.inMemoryGlobalCatalog[idx].product = {
        ...this.inMemoryGlobalCatalog[idx].product,
        verified: true,
        confidence_score: 95,
      };
      return { id: catalogueProductId, verificationStatus: 'approved' as const };
    }

    const { data, error } = await db
      .from('catalogue_products')
      .update({
        verification_status: 'approved',
        verified_at: new Date().toISOString(),
        confidence_score: 95,
      })
      .eq('id', catalogueProductId)
      .select('id, manufacturer_gtin')
      .single();

    if (error || !data) {
      throw new AppError(error?.message || 'Global submission not found', 404, 'NOT_FOUND');
    }
    return { id: String(data.id), verificationStatus: 'approved' as const };
  }

  /**
   * Cross-store read-only search across verified Global Catalogue metadata only.
   * NEVER exposes private store stock, purchase/selling prices, suppliers, or sales.
   */
  async searchGlobalCatalogue(queryText: string, limit = 30, accessToken?: string) {
    const clean = sanitizePostgrestSearch(queryText.trim());
    if (!clean) return { items: [] };

    const db = getEffectiveDbClient(accessToken);
    if (!isSupabaseConfigured() || !db) {
      const lower = clean.toLowerCase();
      const matched = this.inMemoryGlobalCatalog
        .filter(
          (g) =>
            g.verification_status === 'approved' &&
            (g.product.product_name.toLowerCase().includes(lower) ||
              g.product.brand.toLowerCase().includes(lower) ||
              g.product.barcode.toLowerCase().includes(lower) ||
              g.product.category.toLowerCase().includes(lower))
        )
        .slice(0, limit)
        .map((g) => ({ id: g.id, ...g.product }));
      return { items: matched };
    }

    const { data, error } = await db
      .from('catalogue_products')
      .select('id, product_name, brand, category, manufacturer_gtin, manufacturer, unit, image_url, description, source_code, source_license, confidence_score')
      .eq('verification_status', 'approved')
      .or(`product_name.ilike.%${clean}%,manufacturer_gtin.ilike.%${clean}%,brand.ilike.%${clean}%,manufacturer.ilike.%${clean}%`)
      .limit(limit);

    if (error) throw new AppError(error.message, 500, 'DATABASE_ERROR', error);

    const items = (data || []).map((row) => ({
      id: String(row.id),
      barcode: String(row.manufacturer_gtin || ''),
      product_name: String(row.product_name || ''),
      brand: String(row.brand || ''),
      category: String(row.category || 'General Retail'),
      manufacturer: String(row.manufacturer || row.brand || ''),
      unit: String(row.unit || 'Piece'),
      image_url: String(row.image_url || ''),
      description: String(row.description || ''),
      source: String(row.source_code || 'internal_catalog'),
      source_license: String(row.source_license || 'QUIKER Global Catalogue'),
      verified: true,
      confidence_score: Number(row.confidence_score || 92),
    }));

    return { items };
  }

  async searchCombinedProducts(queryText: string, storeId?: string, limit = 30, accessToken?: string) {
    const clean = sanitizePostgrestSearch(queryText.trim());
    if (!clean) return { items: [] };

    const db = getEffectiveDbClient(accessToken);
    if (!isSupabaseConfigured() || !db) {
      const lower = clean.toLowerCase();
      const matched = initialProducts
        .filter(
          (p) =>
            p.is_active &&
            (p.name.toLowerCase().includes(lower) ||
              p.sku.toLowerCase().includes(lower) ||
              (p.barcode && p.barcode.toLowerCase().includes(lower)))
        )
        .slice(0, limit);
      return { items: matched };
    }

    let q = db
      .from('products')
      .select('id, store_id, name, brand, category, unit, barcode, selling_price, stock_quantity, image_url')
      .or(`name.ilike.%${clean}%,barcode.ilike.%${clean}%,brand.ilike.%${clean}%`)
      .limit(limit);
    if (storeId) q = q.eq('store_id', storeId);

    const { data, error } = await q;
    if (error) throw new AppError(error.message, 500, 'DATABASE_ERROR', error);
    return { items: data || [] };
  }
}

export const sharedBarcodeLookupService = new BarcodeLookupService();
