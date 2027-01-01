-- ============================================================================
-- PHASE 129 — AUTOMOTIVE SPARE PARTS BARCODE & FITMENT DATABASE MODULE
-- File: supabase/migrations/129_automotive_spare_parts_barcode_module.sql
-- ============================================================================
-- PURPOSE:
--   Adds dedicated Automotive Spare Parts identification, OEM/aftermarket cross-
--   referencing, and vehicle compatibility tables connected safely to QUIKER's
--   existing `products`, `catalogue_products`, `stores`, and `product_sources`.
--
-- DESIGN & LICENSE COMPLIANCE:
--   * Strictly additive & idempotent — preserves all existing rows & FKs.
--   * Never stores unverified OEM portals as free APIs; records exact licensing
--     & commercial access rules in `public.automotive_data_sources`.
--   * Enforces store-level tenant isolation on store-scoped automotive parts
--     while keeping global/verified vehicle & OEM reference metadata readable.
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
    IF to_regclass('public.catalogue_products') IS NULL THEN v_missing := array_append(v_missing, 'public.catalogue_products'); END IF;

    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Migration 129 prerequisites missing: %', array_to_string(v_missing, ', ');
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. AUTOMOTIVE DATA SOURCES REGISTRY
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.automotive_data_sources (
    source_code VARCHAR(64) PRIMARY KEY,
    display_name TEXT NOT NULL,
    provider_type VARCHAR(32) NOT NULL CHECK (provider_type IN ('vehicle_vin_api', 'barcode_open', 'barcode_commercial', 'automotive_epc_paid', 'oem_reference_only', 'internal_store')),
    base_url TEXT NOT NULL,
    is_free_api BOOLEAN NOT NULL DEFAULT FALSE,
    commercial_allowed BOOLEAN NOT NULL DEFAULT FALSE,
    requires_api_key BOOLEAN NOT NULL DEFAULT FALSE,
    supports_barcode_lookup BOOLEAN NOT NULL DEFAULT FALSE,
    supports_oem_lookup BOOLEAN NOT NULL DEFAULT FALSE,
    supports_vin_decode BOOLEAN NOT NULL DEFAULT FALSE,
    supports_vehicle_fitment BOOLEAN NOT NULL DEFAULT FALSE,
    source_license TEXT NOT NULL,
    attribution_text TEXT,
    rate_limit_notes TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'commercial_license_required', 'evaluation_only', 'reference_only')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.automotive_data_sources (
    source_code, display_name, provider_type, base_url, is_free_api, commercial_allowed,
    requires_api_key, supports_barcode_lookup, supports_oem_lookup, supports_vin_decode,
    supports_vehicle_fitment, source_license, attribution_text, rate_limit_notes, status
) VALUES
    ('quiker_auto_catalog', 'QUIKER Store & Global Automotive Catalog', 'internal_store', 'internal://supabase', TRUE, TRUE, FALSE, TRUE, TRUE, FALSE, TRUE, 'Tenant Private + Verified Quiker Reference', NULL, 'Local PostgreSQL indexed lookup', 'active'),
    ('nhtsa_vpic', 'NHTSA vPIC Vehicle API', 'vehicle_vin_api', 'https://vpic.nhtsa.dot.gov/api', TRUE, TRUE, FALSE, FALSE, FALSE, TRUE, FALSE, 'U.S. Government Public Open Data', 'Vehicle identification & manufacturer specifications provided by NHTSA vPIC API.', 'No hard daily quota; ~1,000-2,000 req/min smooth; NOT a retail spare-parts barcode API.', 'active'),
    ('open_products_facts', 'Open Products Facts', 'barcode_open', 'https://world.openproductsfacts.org', TRUE, TRUE, FALSE, TRUE, FALSE, FALSE, FALSE, 'ODbL 1.0 / DbCL / CC-BY-SA', 'Contains data from Open Products Facts (ODbL).', 'Custom User-Agent required; ~20 req/min; limited packaged auto accessory coverage.', 'active'),
    ('wikidata', 'Wikidata Automotive Knowledge Graph (P3962)', 'barcode_open', 'https://query.wikidata.org', TRUE, TRUE, FALSE, TRUE, FALSE, FALSE, FALSE, 'CC0 1.0 Universal Public Domain', 'Metadata sourced from Wikidata (CC0 1.0).', 'Custom User-Agent required; 60s query timeout.', 'active'),
    ('upcitemdb', 'UPCitemdb', 'barcode_commercial', 'https://api.upcitemdb.com', FALSE, FALSE, FALSE, TRUE, FALSE, FALSE, FALSE, 'Evaluation Trial (100/day) or Paid DEV/PRO Plan', 'Product data via UPCitemdb.', 'Free trial strictly 100/day evaluation only; packaged accessories/oils without fitment.', 'evaluation_only'),
    ('ean_search', 'EAN-Search API', 'barcode_commercial', 'https://api.ean-search.org', FALSE, TRUE, TRUE, TRUE, FALSE, FALSE, FALSE, 'Paid Commercial API (€19/mo+)', 'Product data via EAN-Search.', 'No permanent free tier.', 'commercial_license_required'),
    ('autorox_api', 'Autorox Spares & Vehicle Catalog API', 'automotive_epc_paid', 'https://www.autorox.ai/developers-api', FALSE, TRUE, TRUE, FALSE, TRUE, TRUE, TRUE, 'Commercial Partner Agreement (Custom Quote)', 'Automotive catalog via Autorox.', 'No free public tier; requires demo approval & OAuth/API key.', 'commercial_license_required'),
    ('tecdoc_web_service', 'TecDoc / TecAlliance Web Service', 'automotive_epc_paid', 'https://webservice.tecalliance.services', FALSE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, 'Proprietary Annual Commercial License', 'Data by TecDoc / TecAlliance.', 'Mandatory TecAlliance license + Provider ID + API key / IP whitelist.', 'commercial_license_required'),
    ('indian_oem_reference', 'Indian OEM Reference Portals (Hero, Honda, Bajaj, TVS, Royal Enfield, Suzuki, Yamaha, Maruti, Tata, Mahindra)', 'oem_reference_only', 'internal://oem-reference', FALSE, FALSE, FALSE, FALSE, TRUE, FALSE, TRUE, 'Manufacturer Proprietary Reference Only (No Public Free API)', NULL, 'Do not scrape OEM websites; use authorized distributor feeds or verified manual/PDF registration.', 'reference_only')
ON CONFLICT (source_code) DO UPDATE SET
    display_name = EXCLUDED.display_name,
    is_free_api = EXCLUDED.is_free_api,
    commercial_allowed = EXCLUDED.commercial_allowed,
    supports_barcode_lookup = EXCLUDED.supports_barcode_lookup,
    supports_oem_lookup = EXCLUDED.supports_oem_lookup,
    supports_vin_decode = EXCLUDED.supports_vin_decode,
    supports_vehicle_fitment = EXCLUDED.supports_vehicle_fitment,
    source_license = EXCLUDED.source_license,
    rate_limit_notes = EXCLUDED.rate_limit_notes,
    status = EXCLUDED.status,
    updated_at = NOW();

-- ----------------------------------------------------------------------------
-- 2. MANUFACTURERS, BRANDS, MODELS & VARIANTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.automotive_manufacturers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    normalized_name TEXT NOT NULL UNIQUE,
    country VARCHAR(120) DEFAULT 'India',
    manufacturer_type VARCHAR(24) NOT NULL DEFAULT 'oem_vehicle' CHECK (manufacturer_type IN ('oem_vehicle', 'aftermarket_parts', 'tyre_battery_lube', 'tractor_agri')),
    website_url TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.automotive_manufacturers (name, normalized_name, country, manufacturer_type) VALUES
    ('Hero MotoCorp', 'hero_motocorp', 'India', 'oem_vehicle'),
    ('Honda Motorcycle & Scooter India / Honda Cars', 'honda', 'Japan / India', 'oem_vehicle'),
    ('Bajaj Auto', 'bajaj_auto', 'India', 'oem_vehicle'),
    ('TVS Motor Company', 'tvs_motor', 'India', 'oem_vehicle'),
    ('Royal Enfield', 'royal_enfield', 'India', 'oem_vehicle'),
    ('Suzuki Motorcycle / Suzuki', 'suzuki', 'Japan / India', 'oem_vehicle'),
    ('Yamaha Motor', 'yamaha', 'Japan / India', 'oem_vehicle'),
    ('Maruti Suzuki', 'maruti_suzuki', 'India', 'oem_vehicle'),
    ('Tata Motors', 'tata_motors', 'India', 'oem_vehicle'),
    ('Mahindra & Mahindra', 'mahindra', 'India', 'oem_vehicle'),
    ('Ashok Leyland', 'ashok_leyland', 'India', 'oem_vehicle'),
    ('Swaraj Tractors', 'swaraj_tractors', 'India', 'tractor_agri'),
    ('Sonalika Tractors', 'sonalika_tractors', 'India', 'tractor_agri'),
    ('Bosch Automotive', 'bosch', 'Germany / India', 'aftermarket_parts'),
    ('UNO Minda', 'uno_minda', 'India', 'aftermarket_parts'),
    ('Gabriel India', 'gabriel', 'India', 'aftermarket_parts'),
    ('Exide Industries', 'exide', 'India', 'tyre_battery_lube'),
    ('Amaron (Amara Raja)', 'amaron', 'India', 'tyre_battery_lube'),
    ('MRF Tyres', 'mrf', 'India', 'tyre_battery_lube'),
    ('CEAT Tyres', 'ceat', 'India', 'tyre_battery_lube'),
    ('Castrol', 'castrol', 'United Kingdom / India', 'tyre_battery_lube')
ON CONFLICT (normalized_name) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.automotive_brands (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    manufacturer_id UUID REFERENCES public.automotive_manufacturers(id) ON DELETE SET NULL,
    is_oem BOOLEAN NOT NULL DEFAULT FALSE,
    logo_url TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.automotive_vehicle_models (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    manufacturer_id UUID NOT NULL REFERENCES public.automotive_manufacturers(id) ON DELETE CASCADE,
    model_name TEXT NOT NULL,
    vehicle_type VARCHAR(32) NOT NULL CHECK (vehicle_type IN ('motorcycle', 'scooter', 'car', 'truck_bus', 'tractor_agri', 'three_wheeler', 'other')),
    year_from INT,
    year_to INT,
    source_code VARCHAR(64) REFERENCES public.automotive_data_sources(source_code) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_auto_vehicle_model UNIQUE (manufacturer_id, model_name, vehicle_type)
);

CREATE TABLE IF NOT EXISTS public.automotive_vehicle_variants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_model_id UUID NOT NULL REFERENCES public.automotive_vehicle_models(id) ON DELETE CASCADE,
    variant_name TEXT NOT NULL,
    engine_spec TEXT,
    fuel_type VARCHAR(32),
    year_from INT,
    year_to INT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_auto_vehicle_variant UNIQUE (vehicle_model_id, variant_name)
);

-- ----------------------------------------------------------------------------
-- 3. AUTOMOTIVE PARTS & LINKAGES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.automotive_parts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    catalogue_product_id UUID REFERENCES public.catalogue_products(id) ON DELETE SET NULL,
    barcode VARCHAR(64),
    normalized_gtin VARCHAR(14),
    product_name TEXT NOT NULL,
    brand TEXT,
    brand_id UUID REFERENCES public.automotive_brands(id) ON DELETE SET NULL,
    manufacturer TEXT,
    manufacturer_id UUID REFERENCES public.automotive_manufacturers(id) ON DELETE SET NULL,
    part_number TEXT,
    normalized_part_number TEXT,
    oem_number TEXT,
    normalized_oem_number TEXT,
    category VARCHAR(64) NOT NULL CHECK (category IN (
        'Motorcycle Spare Parts',
        'Scooter Spare Parts',
        'Bike Accessories',
        'Car Spare Parts',
        'Truck & Bus Parts',
        'Tractor & Agricultural Vehicle Parts',
        'Engine Components',
        'Brake Systems',
        'Clutch Components',
        'Filters & Bearings',
        'Batteries',
        'Tyres & Tubes',
        'Electrical Components',
        'Lubricants',
        'Body Parts',
        'OEM & Aftermarket Accessories'
    )),
    is_oem BOOLEAN NOT NULL DEFAULT FALSE,
    description TEXT,
    image_url TEXT,
    source_code VARCHAR(64) NOT NULL DEFAULT 'quiker_auto_catalog' REFERENCES public.automotive_data_sources(source_code) ON DELETE RESTRICT,
    source_url TEXT,
    source_license TEXT NOT NULL DEFAULT 'Tenant Private Inventory',
    verified BOOLEAN NOT NULL DEFAULT FALSE,
    is_public_reference BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auto_parts_store ON public.automotive_parts (store_id) WHERE store_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_auto_parts_product ON public.automotive_parts (product_id) WHERE product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_auto_parts_barcode ON public.automotive_parts (barcode) WHERE barcode IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_auto_parts_norm_gtin ON public.automotive_parts (normalized_gtin) WHERE normalized_gtin IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_auto_parts_norm_part ON public.automotive_parts (normalized_part_number) WHERE normalized_part_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_auto_parts_norm_oem ON public.automotive_parts (normalized_oem_number) WHERE normalized_oem_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.automotive_part_barcodes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    automotive_part_id UUID NOT NULL REFERENCES public.automotive_parts(id) ON DELETE CASCADE,
    barcode VARCHAR(64) NOT NULL,
    normalized_gtin VARCHAR(14),
    symbology VARCHAR(32) DEFAULT 'EAN_13',
    is_primary BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_auto_part_barcode UNIQUE (automotive_part_id, barcode)
);

CREATE INDEX IF NOT EXISTS idx_auto_part_barcodes_val ON public.automotive_part_barcodes (barcode);
CREATE INDEX IF NOT EXISTS idx_auto_part_barcodes_gtin ON public.automotive_part_barcodes (normalized_gtin) WHERE normalized_gtin IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.automotive_oem_numbers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    automotive_part_id UUID NOT NULL REFERENCES public.automotive_parts(id) ON DELETE CASCADE,
    manufacturer_id UUID REFERENCES public.automotive_manufacturers(id) ON DELETE SET NULL,
    oem_number TEXT NOT NULL,
    normalized_oem_number TEXT NOT NULL,
    is_primary BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_auto_oem_num UNIQUE (automotive_part_id, normalized_oem_number)
);

CREATE INDEX IF NOT EXISTS idx_auto_oem_norm ON public.automotive_oem_numbers (normalized_oem_number);

CREATE TABLE IF NOT EXISTS public.automotive_cross_references (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    automotive_part_id UUID NOT NULL REFERENCES public.automotive_parts(id) ON DELETE CASCADE,
    reference_part_number TEXT NOT NULL,
    normalized_reference_number TEXT NOT NULL,
    brand_name TEXT,
    reference_type VARCHAR(32) NOT NULL DEFAULT 'aftermarket_equivalent' CHECK (reference_type IN ('aftermarket_equivalent', 'oem_equivalent', 'supersedes', 'superseded_by', 'interchange')),
    verified BOOLEAN NOT NULL DEFAULT FALSE,
    source_code VARCHAR(64) REFERENCES public.automotive_data_sources(source_code) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_auto_cross_ref UNIQUE (automotive_part_id, normalized_reference_number)
);

CREATE INDEX IF NOT EXISTS idx_auto_cross_ref_norm ON public.automotive_cross_references (normalized_reference_number);

CREATE TABLE IF NOT EXISTS public.automotive_vehicle_fitments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    automotive_part_id UUID NOT NULL REFERENCES public.automotive_parts(id) ON DELETE CASCADE,
    manufacturer_id UUID REFERENCES public.automotive_manufacturers(id) ON DELETE SET NULL,
    vehicle_model_id UUID REFERENCES public.automotive_vehicle_models(id) ON DELETE SET NULL,
    vehicle_variant_id UUID REFERENCES public.automotive_vehicle_variants(id) ON DELETE SET NULL,
    make_name TEXT NOT NULL,
    model_name TEXT NOT NULL,
    variant_name TEXT,
    year_from INT,
    year_to INT,
    fitment_position TEXT,
    verified BOOLEAN NOT NULL DEFAULT FALSE,
    source_code VARCHAR(64) REFERENCES public.automotive_data_sources(source_code) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auto_fitments_part ON public.automotive_vehicle_fitments (automotive_part_id);
CREATE INDEX IF NOT EXISTS idx_auto_fitments_make_model ON public.automotive_vehicle_fitments (make_name, model_name);

CREATE TABLE IF NOT EXISTS public.automotive_part_images (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    automotive_part_id UUID NOT NULL REFERENCES public.automotive_parts(id) ON DELETE CASCADE,
    image_url TEXT NOT NULL,
    source_code VARCHAR(64) REFERENCES public.automotive_data_sources(source_code) ON DELETE SET NULL,
    source_license TEXT,
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (STORE ISOLATION + SAFE REFERENCE READ)
-- ----------------------------------------------------------------------------
ALTER TABLE public.automotive_data_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automotive_manufacturers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automotive_brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automotive_vehicle_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automotive_vehicle_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automotive_parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automotive_part_barcodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automotive_oem_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automotive_cross_references ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automotive_vehicle_fitments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automotive_part_images ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS auto_sources_select_auth ON public.automotive_data_sources;
CREATE POLICY auto_sources_select_auth ON public.automotive_data_sources FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS auto_mfr_select_auth ON public.automotive_manufacturers;
CREATE POLICY auto_mfr_select_auth ON public.automotive_manufacturers FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS auto_brands_select_auth ON public.automotive_brands;
CREATE POLICY auto_brands_select_auth ON public.automotive_brands FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS auto_models_select_auth ON public.automotive_vehicle_models;
CREATE POLICY auto_models_select_auth ON public.automotive_vehicle_models FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS auto_variants_select_auth ON public.automotive_vehicle_variants;
CREATE POLICY auto_variants_select_auth ON public.automotive_vehicle_variants FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS auto_parts_store_iso ON public.automotive_parts;
CREATE POLICY auto_parts_store_iso ON public.automotive_parts
    FOR ALL TO authenticated
    USING (
        public.is_super_admin()
        OR is_public_reference = TRUE
        OR (store_id IS NOT NULL AND store_id = public.fn_resolve_authorized_store(store_id))
    )
    WITH CHECK (
        public.is_super_admin()
        OR (store_id IS NOT NULL AND store_id = public.fn_resolve_authorized_store(store_id))
    );

DROP POLICY IF EXISTS auto_part_barcodes_iso ON public.automotive_part_barcodes;
CREATE POLICY auto_part_barcodes_iso ON public.automotive_part_barcodes
    FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.automotive_parts ap
            WHERE ap.id = automotive_part_barcodes.automotive_part_id
              AND (public.is_super_admin() OR ap.is_public_reference = TRUE OR (ap.store_id IS NOT NULL AND ap.store_id = public.fn_resolve_authorized_store(ap.store_id)))
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.automotive_parts ap
            WHERE ap.id = automotive_part_barcodes.automotive_part_id
              AND (public.is_super_admin() OR (ap.store_id IS NOT NULL AND ap.store_id = public.fn_resolve_authorized_store(ap.store_id)))
        )
    );

DROP POLICY IF EXISTS auto_oem_numbers_iso ON public.automotive_oem_numbers;
CREATE POLICY auto_oem_numbers_iso ON public.automotive_oem_numbers
    FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.automotive_parts ap
            WHERE ap.id = automotive_oem_numbers.automotive_part_id
              AND (public.is_super_admin() OR ap.is_public_reference = TRUE OR (ap.store_id IS NOT NULL AND ap.store_id = public.fn_resolve_authorized_store(ap.store_id)))
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.automotive_parts ap
            WHERE ap.id = automotive_oem_numbers.automotive_part_id
              AND (public.is_super_admin() OR (ap.store_id IS NOT NULL AND ap.store_id = public.fn_resolve_authorized_store(ap.store_id)))
        )
    );

DROP POLICY IF EXISTS auto_cross_refs_iso ON public.automotive_cross_references;
CREATE POLICY auto_cross_refs_iso ON public.automotive_cross_references
    FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.automotive_parts ap
            WHERE ap.id = automotive_cross_references.automotive_part_id
              AND (public.is_super_admin() OR ap.is_public_reference = TRUE OR (ap.store_id IS NOT NULL AND ap.store_id = public.fn_resolve_authorized_store(ap.store_id)))
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.automotive_parts ap
            WHERE ap.id = automotive_cross_references.automotive_part_id
              AND (public.is_super_admin() OR (ap.store_id IS NOT NULL AND ap.store_id = public.fn_resolve_authorized_store(ap.store_id)))
        )
    );

DROP POLICY IF EXISTS auto_fitments_iso ON public.automotive_vehicle_fitments;
CREATE POLICY auto_fitments_iso ON public.automotive_vehicle_fitments
    FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.automotive_parts ap
            WHERE ap.id = automotive_vehicle_fitments.automotive_part_id
              AND (public.is_super_admin() OR ap.is_public_reference = TRUE OR (ap.store_id IS NOT NULL AND ap.store_id = public.fn_resolve_authorized_store(ap.store_id)))
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.automotive_parts ap
            WHERE ap.id = automotive_vehicle_fitments.automotive_part_id
              AND (public.is_super_admin() OR (ap.store_id IS NOT NULL AND ap.store_id = public.fn_resolve_authorized_store(ap.store_id)))
        )
    );

DROP POLICY IF EXISTS auto_images_iso ON public.automotive_part_images;
CREATE POLICY auto_images_iso ON public.automotive_part_images
    FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.automotive_parts ap
            WHERE ap.id = automotive_part_images.automotive_part_id
              AND (public.is_super_admin() OR ap.is_public_reference = TRUE OR (ap.store_id IS NOT NULL AND ap.store_id = public.fn_resolve_authorized_store(ap.store_id)))
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.automotive_parts ap
            WHERE ap.id = automotive_part_images.automotive_part_id
              AND (public.is_super_admin() OR (ap.store_id IS NOT NULL AND ap.store_id = public.fn_resolve_authorized_store(ap.store_id)))
        )
    );

COMMIT;
