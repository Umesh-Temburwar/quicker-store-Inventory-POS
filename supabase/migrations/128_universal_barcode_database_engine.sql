-- ============================================================================
-- PHASE 128 — UNIVERSAL BARCODE DATABASE ENGINE (MULTI-INDUSTRY)
-- File: supabase/migrations/128_universal_barcode_database_engine.sql
-- ============================================================================
-- PURPOSE:
--   Extends QUIKER ERP's PostgreSQL schema with a production-ready, multi-tenant,
--   license-aware Universal Barcode Database Engine supporting all 18 business
--   verticals (grocery, pharma, auto, electronics, hardware, garments, books,
--   agriculture, stationery, toys, sports, pet food, industrial, etc.).
--
-- DESIGN & SECURITY GUARANTEES:
--   * Strictly additive & idempotent — never deletes existing records or
--     overwrites existing barcode mappings.
--   * Preserves store-level tenant isolation (private stock, purchase price,
--     selling price, supplier & customer data NEVER enter global catalogue tables).
--   * Stores NO secret API keys in DB tables (credentials live only in backend .env).
--   * Preserves individual `product_source_records` with source attribution &
--     dataset license metadata so incompatible licenses (e.g. ODbL vs proprietary)
--     are never stripped or merged without provenance.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. PREREQUISITE GUARD
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_missing TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF to_regclass('public.stores') IS NULL THEN v_missing := array_append(v_missing, 'public.stores'); END IF;
    IF to_regclass('public.products') IS NULL THEN v_missing := array_append(v_missing, 'public.products'); END IF;
    IF to_regclass('public.product_barcodes') IS NULL THEN v_missing := array_append(v_missing, 'public.product_barcodes'); END IF;
    IF to_regclass('public.catalogue_products') IS NULL THEN v_missing := array_append(v_missing, 'public.catalogue_products'); END IF;
    IF to_regclass('public.catalogue_product_barcodes') IS NULL THEN v_missing := array_append(v_missing, 'public.catalogue_product_barcodes'); END IF;

    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Migration 128 prerequisites missing: %', array_to_string(v_missing, ', ');
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. ADDITIVE ENRICHMENT ON GLOBAL CATALOGUE TABLES
-- ----------------------------------------------------------------------------
ALTER TABLE public.catalogue_products
    ADD COLUMN IF NOT EXISTS gtin_normalized VARCHAR(14),
    ADD COLUMN IF NOT EXISTS symbology VARCHAR(32),
    ADD COLUMN IF NOT EXISTS identifier_type VARCHAR(32),
    ADD COLUMN IF NOT EXISTS industry_category VARCHAR(64),
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS manufacturer TEXT,
    ADD COLUMN IF NOT EXISTS country VARCHAR(120),
    ADD COLUMN IF NOT EXISTS quantity_label TEXT,
    ADD COLUMN IF NOT EXISTS unit VARCHAR(64),
    ADD COLUMN IF NOT EXISTS ingredients JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS nutrition JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS source_code VARCHAR(64),
    ADD COLUMN IF NOT EXISTS source_url TEXT,
    ADD COLUMN IF NOT EXISTS source_license VARCHAR(128),
    ADD COLUMN IF NOT EXISTS confidence_score NUMERIC(5,2) NOT NULL DEFAULT 0;

ALTER TABLE public.catalogue_product_barcodes
    ADD COLUMN IF NOT EXISTS normalized_gtin VARCHAR(14),
    ADD COLUMN IF NOT EXISTS gs1_company_prefix VARCHAR(16),
    ADD COLUMN IF NOT EXISTS symbology VARCHAR(32);

-- Expand allowed barcode_type constraint safely if legacy check exists
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.catalogue_product_barcodes'::regclass
          AND conname = 'catalogue_product_barcodes_barcode_type_check'
    ) THEN
        ALTER TABLE public.catalogue_product_barcodes
            DROP CONSTRAINT catalogue_product_barcodes_barcode_type_check;
    END IF;
    ALTER TABLE public.catalogue_product_barcodes
        ADD CONSTRAINT catalogue_product_barcodes_barcode_type_check
        CHECK (barcode_type IN (
            'EAN-8', 'EAN-13', 'UPC-12', 'UPC-A', 'UPC-E',
            'GTIN-8', 'GTIN-12', 'GTIN-13', 'GTIN-14',
            'ISBN-10', 'ISBN-13', 'ITF-14',
            'CODE-128', 'CODE_128', 'CODE_39', 'QR', 'QR_CODE',
            'DATA_MATRIX', 'GS1_128', 'GS1_DATAMATRIX', 'GS1_DIGITAL_LINK', 'OTHER'
        ));
EXCEPTION WHEN OTHERS THEN
    -- Keep existing data safe if legacy rows contain another value
    NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_catalogue_products_gtin_normalized
    ON public.catalogue_products (gtin_normalized)
    WHERE gtin_normalized IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_catalogue_products_industry_category
    ON public.catalogue_products (industry_category)
    WHERE industry_category IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_catalogue_product_barcodes_norm_gtin
    ON public.catalogue_product_barcodes (normalized_gtin)
    WHERE normalized_gtin IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. PRODUCT BRANDS & IMAGES NORMALIZED METADATA (IF NOT PRESENT)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_brands (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    manufacturer TEXT,
    country VARCHAR(120),
    logo_url TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.product_images (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    catalogue_product_id UUID REFERENCES public.catalogue_products(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE CASCADE,
    image_url TEXT NOT NULL,
    source_code VARCHAR(64),
    source_license VARCHAR(128),
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    width INT,
    height INT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT product_images_target_check CHECK (
        catalogue_product_id IS NOT NULL OR product_id IS NOT NULL
    )
);

CREATE INDEX IF NOT EXISTS idx_product_images_catalogue_id
    ON public.product_images (catalogue_product_id)
    WHERE catalogue_product_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_product_images_product_id
    ON public.product_images (product_id)
    WHERE product_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 3. DATA SOURCES & ATTRIBUTION REGISTRY (`product_sources`, `product_source_records`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_sources (
    source_code VARCHAR(64) PRIMARY KEY,
    display_name TEXT NOT NULL,
    base_url TEXT NOT NULL,
    license_class CHAR(1) NOT NULL CHECK (license_class IN ('A', 'B', 'C', 'D', 'E', 'F', 'G')),
    source_license TEXT NOT NULL,
    commercial_allowed BOOLEAN NOT NULL DEFAULT FALSE,
    redistribution_allowed BOOLEAN NOT NULL DEFAULT FALSE,
    attribution_required BOOLEAN NOT NULL DEFAULT FALSE,
    attribution_text TEXT,
    terms_url TEXT,
    status VARCHAR(48) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'evaluation_only', 'non_commercial_restricted', 'read_only_degraded', 'requires_enterprise_license', 'discontinued')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ensure legacy or partially created tables also widen `status` before seed INSERTs
ALTER TABLE public.product_sources
    ALTER COLUMN status TYPE VARCHAR(48);

INSERT INTO public.product_sources (
    source_code, display_name, base_url, license_class, source_license,
    commercial_allowed, redistribution_allowed, attribution_required,
    attribution_text, terms_url, status
) VALUES
    ('internal_catalog', 'Quiker Organization & Shared Catalogue', 'internal://supabase', 'A', 'Tenant Private + Verified State Catalogue', TRUE, FALSE, FALSE, NULL, NULL, 'active'),
    ('open_food_facts', 'Open Food Facts', 'https://world.openfoodfacts.org', 'B', 'ODbL 1.0 / DbCL 1.0 / CC-BY-SA 3.0 (images)', TRUE, TRUE, TRUE, 'Contains data from Open Food Facts, available under the Open Database License (ODbL).', 'https://world.openfoodfacts.org/terms-of-use', 'active'),
    ('open_beauty_facts', 'Open Beauty Facts', 'https://world.openbeautyfacts.org', 'B', 'ODbL 1.0 / DbCL 1.0 / CC-BY-SA 3.0 (images)', TRUE, TRUE, TRUE, 'Contains data from Open Beauty Facts, available under the Open Database License (ODbL).', 'https://world.openbeautyfacts.org/terms-of-use', 'active'),
    ('open_products_facts', 'Open Products Facts', 'https://world.openproductsfacts.org', 'B', 'ODbL 1.0 / DbCL 1.0 / CC-BY-SA 3.0 (images)', TRUE, TRUE, TRUE, 'Contains data from Open Products Facts, available under the Open Database License (ODbL).', 'https://world.openproductsfacts.org/terms-of-use', 'active'),
    ('open_pet_food_facts', 'Open Pet Food Facts', 'https://world.openpetfoodfacts.org', 'B', 'ODbL 1.0 / DbCL 1.0 / CC-BY-SA 3.0 (images)', TRUE, TRUE, TRUE, 'Contains data from Open Pet Food Facts, available under the Open Database License (ODbL).', 'https://world.openpetfoodfacts.org/terms-of-use', 'active'),
    ('wikidata', 'Wikidata (P3962 GTIN)', 'https://query.wikidata.org', 'A', 'CC0 1.0 Universal (Public Domain Dedication)', TRUE, TRUE, FALSE, 'Metadata sourced from Wikidata (CC0 1.0).', 'https://www.wikidata.org/wiki/Wikidata:Licensing', 'active'),
    ('openfda_ndc', 'openFDA Drug & NDC Directory', 'https://api.fda.gov/drug/ndc.json', 'A', 'U.S. Federal Public Domain', TRUE, TRUE, TRUE, 'Pharmaceutical metadata from openFDA (not for standalone clinical use).', 'https://open.fda.gov/terms/', 'active'),
    ('dailymed', 'NIH DailyMed SPL API', 'https://dailymed.nlm.nih.gov/dailymed/services/v2', 'A', 'U.S. Federal Public Domain (NLM/NIH)', TRUE, TRUE, TRUE, 'Drug labeling metadata from NIH DailyMed.', 'https://dailymed.nlm.nih.gov/dailymed/terms-of-use.cfm', 'active'),
    ('open_library', 'Open Library Books API', 'https://openlibrary.org', 'D', 'Open Metadata (Public-Good Non-Bulk API Policy)', FALSE, TRUE, TRUE, 'Book metadata from Open Library (Internet Archive).', 'https://openlibrary.org/developers/api', 'non_commercial_restricted'),
    ('google_books', 'Google Books API v1', 'https://www.googleapis.com/books/v1', 'D', 'Google APIs Terms (No paid app fee without agreement)', FALSE, FALSE, TRUE, 'Book metadata via Google Books API.', 'https://developers.google.com/books/terms', 'non_commercial_restricted'),
    ('upcitemdb', 'UPCitemdb', 'https://api.upcitemdb.com', 'C', 'Trial/Evaluation (100/day) or Paid DEV/PRO API', FALSE, FALSE, FALSE, 'Product metadata via UPCitemdb.', 'https://www.upcitemdb.com/wp/terms-of-service/', 'evaluation_only'),
    ('barcode_lookup', 'Barcode Lookup v3', 'https://api.barcodelookup.com/v3', 'E', 'Commercial Subscription API', TRUE, FALSE, FALSE, 'Product data via Barcode Lookup.', 'https://www.barcodelookup.com/api-terms', 'active'),
    ('ean_search', 'EAN-Search API', 'https://api.ean-search.org', 'E', 'Commercial Subscription API', TRUE, FALSE, FALSE, 'Product data via EAN-Search.', 'https://www.ean-search.org/ean-database-api.html', 'active'),
    ('go_upc', 'Go-UPC API v1', 'https://go-upc.com/api/v1', 'E', 'Commercial Subscription API', TRUE, FALSE, FALSE, 'Product data via Go-UPC.', 'https://go-upc.com/terms', 'active'),
    ('opengtindb', 'OpenGTINDB', 'https://opengtindb.org', 'C', 'GNU Free Documentation License (Read-Only Degraded)', TRUE, TRUE, TRUE, 'Product data under GNU FDL from OpenGTINDB.', 'https://opengtindb.org/', 'read_only_degraded'),
    ('verified_by_gs1', 'Verified by GS1', 'https://www.gs1.org/services/verified-by-gs1', 'F', 'GS1 Member Organization Enterprise License', FALSE, FALSE, TRUE, 'GS1 Verified GTIN Registry.', 'https://www.gs1.org/services/verified-by-gs1', 'requires_enterprise_license'),
    ('gepir', 'GS1 GEPIR (Retired)', 'https://www.gs1.org', 'G', 'Discontinued (Replaced by Verified by GS1)', FALSE, FALSE, FALSE, NULL, NULL, 'discontinued')
ON CONFLICT (source_code) DO UPDATE SET
    display_name = EXCLUDED.display_name,
    base_url = EXCLUDED.base_url,
    license_class = EXCLUDED.license_class,
    source_license = EXCLUDED.source_license,
    commercial_allowed = EXCLUDED.commercial_allowed,
    redistribution_allowed = EXCLUDED.redistribution_allowed,
    attribution_required = EXCLUDED.attribution_required,
    attribution_text = EXCLUDED.attribution_text,
    terms_url = EXCLUDED.terms_url,
    status = EXCLUDED.status,
    updated_at = NOW();

CREATE TABLE IF NOT EXISTS public.product_source_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    catalogue_product_id UUID REFERENCES public.catalogue_products(id) ON DELETE CASCADE,
    source_code VARCHAR(64) NOT NULL REFERENCES public.product_sources(source_code) ON DELETE RESTRICT,
    barcode VARCHAR(64) NOT NULL,
    normalized_gtin VARCHAR(14),
    product_name TEXT NOT NULL,
    brand TEXT,
    category TEXT,
    description TEXT,
    image_url TEXT,
    manufacturer TEXT,
    country VARCHAR(120),
    quantity_label TEXT,
    unit VARCHAR(64),
    source_url TEXT,
    source_license TEXT NOT NULL,
    confidence_score NUMERIC(5,2) NOT NULL DEFAULT 0,
    verified BOOLEAN NOT NULL DEFAULT FALSE,
    has_conflict BOOLEAN NOT NULL DEFAULT FALSE,
    normalized_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ,
    CONSTRAINT uq_product_source_record UNIQUE (source_code, barcode)
);

CREATE INDEX IF NOT EXISTS idx_psr_barcode ON public.product_source_records (barcode);
CREATE INDEX IF NOT EXISTS idx_psr_norm_gtin ON public.product_source_records (normalized_gtin) WHERE normalized_gtin IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_psr_catalogue_id ON public.product_source_records (catalogue_product_id) WHERE catalogue_product_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 4. PROVIDER CONFIGS, RATE LIMITS, RESPONSE CACHE, LOOKUP LOGS, UNKNOWN QUEUE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.api_provider_configs (
    provider_id VARCHAR(64) PRIMARY KEY REFERENCES public.product_sources(source_code) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    priority INT NOT NULL DEFAULT 100,
    category_scopes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    timeout_ms INT NOT NULL DEFAULT 4500,
    per_minute_limit INT,
    daily_limit INT,
    monthly_limit INT,
    cache_ttl_seconds INT NOT NULL DEFAULT 604800,
    requires_api_key BOOLEAN NOT NULL DEFAULT FALSE,
    commercial_approved BOOLEAN NOT NULL DEFAULT FALSE,
    last_sync_at TIMESTAMPTZ,
    notes TEXT,
    updated_by UUID,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.api_provider_configs (
    provider_id, enabled, priority, category_scopes, timeout_ms,
    per_minute_limit, daily_limit, monthly_limit, cache_ttl_seconds,
    requires_api_key, commercial_approved, notes
) VALUES
    ('open_food_facts', TRUE, 10, ARRAY['grocery', 'food', 'dairy', 'restaurant', 'general'], 4500, 20, NULL, NULL, 604800, FALSE, TRUE, 'Free commercial ODbL with attribution; custom User-Agent required.'),
    ('open_beauty_facts', TRUE, 15, ARRAY['cosmetics', 'beauty', 'personal_care', 'pharmacy_otc'], 4500, 20, NULL, NULL, 604800, FALSE, TRUE, 'Free commercial ODbL with attribution.'),
    ('open_products_facts', TRUE, 20, ARRAY['household', 'electronics', 'hardware', 'clothing', 'stationery', 'toys', 'sports', 'agriculture', 'industrial', 'auto', 'general'], 4500, 20, NULL, NULL, 604800, FALSE, TRUE, 'Free commercial ODbL with attribution.'),
    ('open_pet_food_facts', TRUE, 25, ARRAY['pet_food', 'animal'], 4500, 20, NULL, NULL, 604800, FALSE, TRUE, 'Free commercial ODbL with attribution.'),
    ('openfda_ndc', TRUE, 30, ARRAY['pharma', 'medical', 'pharmacy'], 4500, 240, 1000, NULL, 1209600, FALSE, TRUE, 'Public domain; 1,000/day keyless or 120,000/day with free OPENFDA_API_KEY.'),
    ('dailymed', TRUE, 35, ARRAY['pharma', 'medical', 'pharmacy'], 4500, 60, NULL, NULL, 1209600, FALSE, TRUE, 'NIH/NLM SPL API; public domain; gentle pacing enforced.'),
    ('wikidata', TRUE, 45, ARRAY['books', 'electronics', 'auto', 'hardware', 'grocery', 'general'], 6000, 30, NULL, NULL, 1209600, FALSE, TRUE, 'CC0 1.0 Public Domain via SPARQL wdt:P3962; custom User-Agent required.'),
    ('open_library', FALSE, 50, ARRAY['books', 'publications', 'stationery'], 4500, 120, NULL, NULL, 2592000, FALSE, FALSE, 'Public-good API; disabled for heavy commercial deployments unless approved via BARCODE_ENABLE_OPEN_LIBRARY.'),
    ('google_books', FALSE, 55, ARRAY['books', 'publications'], 4500, 60, 1000, NULL, 2592000, TRUE, FALSE, 'Requires GOOGLE_BOOKS_API_KEY & compliance with Google Books Terms before commercial enablement.'),
    ('upcitemdb', FALSE, 60, ARRAY['general', 'electronics', 'hardware', 'auto', 'clothing', 'toys', 'sports'], 4500, 6, 100, NULL, 604800, FALSE, FALSE, 'Trial tier limited to 100/day & evaluation only; set UPCITEMDB_API_KEY for commercial DEV/PRO.'),
    ('barcode_lookup', FALSE, 70, ARRAY['general', 'electronics', 'hardware', 'auto', 'clothing', 'books', 'toys', 'sports'], 4500, 100, NULL, 5000, 604800, TRUE, FALSE, 'Commercial API requiring BARCODE_LOOKUP_API_KEY.'),
    ('ean_search', FALSE, 75, ARRAY['general', 'electronics', 'hardware', 'auto', 'books'], 4500, 60, NULL, 5000, 604800, TRUE, FALSE, 'Commercial API requiring EAN_SEARCH_API_KEY.'),
    ('go_upc', FALSE, 80, ARRAY['general', 'electronics', 'hardware', 'auto', 'books'], 4500, 120, NULL, 5000, 604800, TRUE, FALSE, 'Commercial API requiring GO_UPC_API_KEY (2 req/sec limit).')
ON CONFLICT (provider_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.api_rate_limits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id VARCHAR(64) NOT NULL REFERENCES public.product_sources(source_code) ON DELETE CASCADE,
    window_key VARCHAR(32) NOT NULL,
    window_type VARCHAR(16) NOT NULL CHECK (window_type IN ('minute', 'day', 'month')),
    request_count INT NOT NULL DEFAULT 0,
    limit_max INT,
    remaining_quota INT,
    reset_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_api_rate_limit UNIQUE (provider_id, window_key, window_type)
);

CREATE INDEX IF NOT EXISTS idx_api_rate_limits_provider_reset
    ON public.api_rate_limits (provider_id, reset_at DESC);

CREATE TABLE IF NOT EXISTS public.api_response_cache (
    cache_key TEXT PRIMARY KEY,
    barcode VARCHAR(64) NOT NULL,
    normalized_gtin VARCHAR(14),
    provider_id VARCHAR(64) NOT NULL REFERENCES public.product_sources(source_code) ON DELETE CASCADE,
    found BOOLEAN NOT NULL DEFAULT FALSE,
    http_status INT NOT NULL DEFAULT 200,
    response_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    hit_count INT NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_response_cache_barcode
    ON public.api_response_cache (barcode, provider_id);

CREATE INDEX IF NOT EXISTS idx_api_response_cache_expires
    ON public.api_response_cache (expires_at);

CREATE TABLE IF NOT EXISTS public.barcode_lookup_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID REFERENCES public.stores(id) ON DELETE SET NULL,
    branch_id UUID,
    user_id UUID,
    raw_barcode TEXT NOT NULL,
    normalized_barcode VARCHAR(64),
    symbology VARCHAR(32) NOT NULL DEFAULT 'UNKNOWN',
    identifier_type VARCHAR(32) NOT NULL DEFAULT 'UNKNOWN',
    industry_hint VARCHAR(64),
    matched_scope VARCHAR(32) NOT NULL DEFAULT 'not_found',
    provider_id VARCHAR(64),
    cache_hit BOOLEAN NOT NULL DEFAULT FALSE,
    found BOOLEAN NOT NULL DEFAULT FALSE,
    confidence_score NUMERIC(5,2) NOT NULL DEFAULT 0,
    response_time_ms INT NOT NULL DEFAULT 0,
    status VARCHAR(24) NOT NULL DEFAULT 'ok',
    error_code VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_barcode_lookup_logs_created
    ON public.barcode_lookup_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_barcode_lookup_logs_store_created
    ON public.barcode_lookup_logs (store_id, created_at DESC)
    WHERE store_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_barcode_lookup_logs_provider
    ON public.barcode_lookup_logs (provider_id, created_at DESC)
    WHERE provider_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.barcode_unknown_queue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE,
    raw_barcode TEXT NOT NULL,
    normalized_barcode VARCHAR(64) NOT NULL,
    symbology VARCHAR(32) NOT NULL DEFAULT 'UNKNOWN',
    industry_hint VARCHAR(64),
    scan_count INT NOT NULL DEFAULT 1,
    status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'registered', 'published', 'ignored')),
    registered_product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    catalogue_product_id UUID REFERENCES public.catalogue_products(id) ON DELETE SET NULL,
    last_seen_by UUID,
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_unknown_barcode_per_store UNIQUE (store_id, normalized_barcode)
);

CREATE INDEX IF NOT EXISTS idx_barcode_unknown_queue_store_status
    ON public.barcode_unknown_queue (store_id, status, last_seen_at DESC);

-- ----------------------------------------------------------------------------
-- 5. NON-DESTRUCTIVE COMPATIBILITY VIEWS FOR STANDARDIZED NAMING
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_organizations AS
SELECT
    s.id,
    s.name,
    COALESCE(bs.primary_business_type, 'mixed_retail') AS business_type,
    s.country_code,
    s.state_code,
    s.is_active,
    s.created_at
FROM public.stores s
LEFT JOIN public.business_settings bs ON bs.store_id = s.id;

CREATE OR REPLACE VIEW public.v_inventory_balances AS
SELECT
    p.id AS product_id,
    p.store_id AS organization_id,
    p.name,
    p.barcode,
    p.stock_quantity,
    p.min_stock_alert AS reorder_level,
    p.unit,
    p.is_active,
    p.updated_at
FROM public.products p;

-- ----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY & ORGANIZATION ISOLATION
-- ----------------------------------------------------------------------------
ALTER TABLE public.product_brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_source_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_provider_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_response_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barcode_lookup_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barcode_unknown_queue ENABLE ROW LEVEL SECURITY;

-- Public-metadata tables: authenticated read, Super Admin / backend write
DROP POLICY IF EXISTS product_sources_select_auth ON public.product_sources;
CREATE POLICY product_sources_select_auth ON public.product_sources
    FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS product_source_records_select_auth ON public.product_source_records;
CREATE POLICY product_source_records_select_auth ON public.product_source_records
    FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS product_brands_select_auth ON public.product_brands;
CREATE POLICY product_brands_select_auth ON public.product_brands
    FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS api_provider_configs_select_auth ON public.api_provider_configs;
CREATE POLICY api_provider_configs_select_auth ON public.api_provider_configs
    FOR SELECT TO authenticated USING (TRUE);

-- Store-scoped operational tables: strictly isolated per store membership or super_admin
DROP POLICY IF EXISTS product_images_store_read ON public.product_images;
CREATE POLICY product_images_store_read ON public.product_images
    FOR SELECT TO authenticated
    USING (
        catalogue_product_id IS NOT NULL
        OR EXISTS (
            SELECT 1 FROM public.products p
            WHERE p.id = product_images.product_id
              AND (
                  p.store_id = public.fn_resolve_authorized_store(p.store_id)
                  OR public.is_super_admin()
              )
        )
    );

DROP POLICY IF EXISTS barcode_lookup_logs_store_iso ON public.barcode_lookup_logs;
CREATE POLICY barcode_lookup_logs_store_iso ON public.barcode_lookup_logs
    FOR SELECT TO authenticated
    USING (
        public.is_super_admin()
        OR (
            store_id IS NOT NULL
            AND store_id = public.fn_resolve_authorized_store(store_id)
        )
    );

DROP POLICY IF EXISTS barcode_unknown_queue_store_iso ON public.barcode_unknown_queue;
CREATE POLICY barcode_unknown_queue_store_iso ON public.barcode_unknown_queue
    FOR ALL TO authenticated
    USING (
        public.is_super_admin()
        OR (
            store_id IS NOT NULL
            AND store_id = public.fn_resolve_authorized_store(store_id)
        )
    )
    WITH CHECK (
        public.is_super_admin()
        OR (
            store_id IS NOT NULL
            AND store_id = public.fn_resolve_authorized_store(store_id)
        )
    );

-- Rate limits & response cache contain operational API metadata: backend service_role or super_admin only
DROP POLICY IF EXISTS api_rate_limits_super_admin ON public.api_rate_limits;
CREATE POLICY api_rate_limits_super_admin ON public.api_rate_limits
    FOR ALL TO authenticated
    USING (public.is_super_admin())
    WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS api_response_cache_super_admin ON public.api_response_cache;
CREATE POLICY api_response_cache_super_admin ON public.api_response_cache
    FOR ALL TO authenticated
    USING (public.is_super_admin())
    WITH CHECK (public.is_super_admin());

COMMIT;
