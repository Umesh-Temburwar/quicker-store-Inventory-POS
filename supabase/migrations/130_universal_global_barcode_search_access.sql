-- ============================================================================
-- PHASE 130 — UNIVERSAL BARCODE SEARCH ACCESS FOR ALL AUTHORIZED USERS
-- File: supabase/migrations/130_universal_global_barcode_search_access.sql
-- ============================================================================
-- PURPOSE:
--   Grants every authorized QUIKER user (regardless of store, business type, or
--   state/location) read access to APPROVED global catalogue metadata and the
--   shared barcode lookup pipeline, while strictly preserving store-level
--   isolation for private stock quantities, purchase/selling prices, suppliers,
--   sales, customers, and unapproved pending submissions.
-- ============================================================================

BEGIN;

-- 0. PREREQUISITE GUARD
DO $$
BEGIN
    IF to_regclass('public.catalogue_products') IS NULL
       OR to_regclass('public.catalogue_product_barcodes') IS NULL
       OR to_regclass('public.products') IS NULL THEN
        RAISE EXCEPTION 'Migration 130 prerequisites missing: core catalogue/products tables required.';
    END IF;
END $$;

-- 1. ADD GLOBAL SUBMISSION AUDIT COLUMNS (NON-DESTRUCTIVE)
ALTER TABLE public.catalogue_products
    ADD COLUMN IF NOT EXISTS submitted_by_store_id UUID REFERENCES public.stores(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_catalogue_products_approved_gtin
    ON public.catalogue_products (verification_status, manufacturer_gtin)
    WHERE verification_status = 'approved' AND manufacturer_gtin IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_catalogue_products_approved_name
    ON public.catalogue_products (product_name)
    WHERE verification_status = 'approved';

-- 2. SEED OPENTGINDB IN PROVIDER CONFIGS (DISABLED UNTIL USER ID IS CONFIGURED)
DO $$
BEGIN
    IF to_regclass('public.product_sources') IS NOT NULL
       AND to_regclass('public.api_provider_configs') IS NOT NULL THEN
        INSERT INTO public.api_provider_configs (
            provider_id, enabled, priority, category_scopes, timeout_ms,
            per_minute_limit, daily_limit, monthly_limit, cache_ttl_seconds,
            requires_api_key, commercial_approved, notes
        ) VALUES (
            'opengtindb', FALSE, 95, ARRAY['general', 'grocery'], 4500,
            NULL, NULL, NULL, 604800,
            TRUE, FALSE, 'Requires OPENGTINDB_USER_ID & OPENGTINDB_ENABLED=true in backend env; write access read-only degraded.'
        )
        ON CONFLICT (provider_id) DO NOTHING;
    END IF;
END $$;

-- 3. AUTHORIZED USER HELPER (ANY ACTIVE QUIKER STORE USER REGARDLESS OF LOCATION)
CREATE OR REPLACE FUNCTION public.is_authorized_quiker_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT auth.uid() IS NOT NULL
       AND (
           public.is_super_admin()
           OR EXISTS (
               SELECT 1
               FROM public.profiles pr
               WHERE (pr.id = auth.uid() OR pr.auth_user_id = auth.uid())
                 AND COALESCE(pr.is_active, TRUE) = TRUE
           )
           OR EXISTS (
               SELECT 1
               FROM public.business_memberships bm
               WHERE bm.auth_user_id = auth.uid()
                 AND bm.status = 'active'
           )
       );
$$;

REVOKE ALL ON FUNCTION public.is_authorized_quiker_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_authorized_quiker_user() TO authenticated, service_role;

-- 4. CROSS-STORE GLOBAL CATALOGUE RLS (APPROVED METADATA ONLY)
ALTER TABLE public.catalogue_products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS catalogue_products_state_read ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_products_universal_global_read ON public.catalogue_products;
CREATE POLICY catalogue_products_universal_global_read
ON public.catalogue_products FOR SELECT
TO authenticated
USING (
    public.is_super_admin()
    OR (
        verification_status = 'approved'
        AND public.is_authorized_quiker_user()
    )
    OR (
        verification_status = 'pending'
        AND submitted_by = auth.uid()
    )
);

-- Authorized users may submit unknown products strictly as 'pending' (never self-approve!)
DROP POLICY IF EXISTS catalogue_products_submit_pending ON public.catalogue_products;
CREATE POLICY catalogue_products_submit_pending
ON public.catalogue_products FOR INSERT
TO authenticated
WITH CHECK (
    public.is_super_admin()
    OR (
        public.is_authorized_quiker_user()
        AND verification_status = 'pending'
        AND submitted_by = auth.uid()
    )
);

ALTER TABLE public.catalogue_product_barcodes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS catalogue_barcodes_state_read ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS catalogue_barcodes_universal_global_read ON public.catalogue_product_barcodes;
CREATE POLICY catalogue_barcodes_universal_global_read
ON public.catalogue_product_barcodes FOR SELECT
TO authenticated
USING (
    public.is_super_admin()
    OR (
        public.is_authorized_quiker_user()
        AND EXISTS (
            SELECT 1
            FROM public.catalogue_products cp
            WHERE cp.id = catalogue_product_barcodes.catalogue_product_id
              AND cp.verification_status = 'approved'
        )
    )
);

DROP POLICY IF EXISTS catalogue_barcodes_submit_pending ON public.catalogue_product_barcodes;
CREATE POLICY catalogue_barcodes_submit_pending
ON public.catalogue_product_barcodes FOR INSERT
TO authenticated
WITH CHECK (
    public.is_super_admin()
    OR (
        public.is_authorized_quiker_user()
        AND EXISTS (
            SELECT 1
            FROM public.catalogue_products cp
            WHERE cp.id = catalogue_product_barcodes.catalogue_product_id
              AND cp.verification_status = 'pending'
              AND cp.submitted_by = auth.uid()
        )
    )
);

-- 5. REBUILD `fn_lookup_global_product` FOR ALL AUTHORIZED STORES & LOCATIONS
--    Priority 1 & 2: Caller's own authorized store inventory (stock & private price included).
--    Priority 3 & 4: Approved QUIKER Global Catalogue across ALL stores/states (metadata only).
CREATE OR REPLACE FUNCTION public.fn_lookup_global_product(
    p_barcode TEXT,
    p_store_id UUID DEFAULT NULL
)
RETURNS TABLE (
    product_id UUID, product_name TEXT, barcode TEXT, brand TEXT, category TEXT,
    unit TEXT, purchase_price NUMERIC, selling_price NUMERIC, stock_quantity NUMERIC,
    min_stock_alert NUMERIC, shelf_life_days INTEGER, image_url TEXT,
    is_active BOOLEAN, created_at TIMESTAMPTZ, source TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store    UUID;
    v_barcodes TEXT[];
BEGIN
    IF NOT public.is_authorized_quiker_user() THEN
        RETURN;
    END IF;

    v_store := public.fn_resolve_authorized_store(p_store_id);
    v_barcodes := public.fn_barcode_lookup_candidates(p_barcode);
    IF cardinality(v_barcodes) = 0 THEN
        RETURN;
    END IF;

    -- PRIORITY 1: Caller's own authorized store product_barcodes
    IF v_store IS NOT NULL THEN
        RETURN QUERY
        SELECT p.id, p.name::TEXT, pb.barcode::TEXT, p.brand::TEXT, p.category::TEXT, p.unit::TEXT,
               p.purchase_price, p.selling_price, p.stock_quantity, p.min_stock_alert,
               p.shelf_life_days, p.image_url::TEXT, p.is_active, p.created_at, 'product_barcodes'::TEXT
        FROM public.product_barcodes pb
        JOIN public.products p ON p.id = pb.product_id
        WHERE p.store_id = v_store
          AND pb.store_id = v_store
          AND UPPER(REGEXP_REPLACE(TRIM(pb.barcode), '[\s\-]+', '', 'g')) = ANY(v_barcodes)
        ORDER BY COALESCE(p.is_active, TRUE) DESC, p.updated_at DESC NULLS LAST
        LIMIT 1;
        IF FOUND THEN RETURN; END IF;

        -- PRIORITY 2: Caller's own authorized store products
        RETURN QUERY
        SELECT p.id, p.name::TEXT, p.barcode::TEXT, p.brand::TEXT, p.category::TEXT, p.unit::TEXT,
               p.purchase_price, p.selling_price, p.stock_quantity, p.min_stock_alert,
               p.shelf_life_days, p.image_url::TEXT, p.is_active, p.created_at, 'products'::TEXT
        FROM public.products p
        WHERE p.store_id = v_store
          AND p.barcode IS NOT NULL
          AND UPPER(REGEXP_REPLACE(TRIM(p.barcode), '[\s\-]+', '', 'g')) = ANY(v_barcodes)
        ORDER BY COALESCE(p.is_active, TRUE) DESC, p.updated_at DESC NULLS LAST
        LIMIT 1;
        IF FOUND THEN RETURN; END IF;
    END IF;

    -- PRIORITY 3: Approved Global Catalogue barcodes (metadata only, ZERO stock/prices from other stores!)
    RETURN QUERY
    SELECT cp.id, cp.product_name::TEXT, cpb.barcode_value::TEXT, cp.brand::TEXT, cp.category::TEXT,
           COALESCE(NULLIF(TRIM(cp.unit), ''), 'Piece')::TEXT,
           NULL::NUMERIC, NULL::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
           cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue_barcode'::TEXT
    FROM public.catalogue_product_barcodes cpb
    JOIN public.catalogue_products cp ON cp.id = cpb.catalogue_product_id
    WHERE UPPER(REGEXP_REPLACE(TRIM(cpb.barcode_value), '[\s\-]+', '', 'g')) = ANY(v_barcodes)
      AND cp.verification_status = 'approved'
    ORDER BY cpb.is_primary DESC, cp.created_at DESC
    LIMIT 1;
    IF FOUND THEN RETURN; END IF;

    -- PRIORITY 4: Approved Global Catalogue direct GTIN (metadata only)
    RETURN QUERY
    SELECT cp.id, cp.product_name::TEXT, cp.manufacturer_gtin::TEXT, cp.brand::TEXT, cp.category::TEXT,
           COALESCE(NULLIF(TRIM(cp.unit), ''), 'Piece')::TEXT,
           NULL::NUMERIC, NULL::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
           cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue'::TEXT
    FROM public.catalogue_products cp
    WHERE cp.manufacturer_gtin IS NOT NULL
      AND UPPER(REGEXP_REPLACE(TRIM(cp.manufacturer_gtin), '[\s\-]+', '', 'g')) = ANY(v_barcodes)
      AND cp.verification_status = 'approved'
    ORDER BY cp.created_at DESC
    LIMIT 1;

    RETURN;
END;
$$;

-- 6. ALLOW ANY AUTHORIZED STORE TO ADOPT ANY APPROVED GLOBAL CATALOGUE PRODUCT
CREATE OR REPLACE FUNCTION public.fn_adopt_catalogue_product_into_store(
    p_catalogue_product_id UUID    DEFAULT NULL,
    p_barcode              TEXT    DEFAULT NULL,
    p_selling_price        NUMERIC DEFAULT NULL,
    p_purchase_price       NUMERIC DEFAULT NULL,
    p_initial_qty          NUMERIC DEFAULT 0,
    p_unit                 TEXT    DEFAULT NULL,
    p_name                 TEXT    DEFAULT NULL,
    p_category             TEXT    DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store      UUID;
    v_barcode    TEXT;
    v_candidates TEXT[];
    v_cp_id      UUID;
    v_name       TEXT;
    v_brand      TEXT;
    v_category   TEXT;
    v_cp_unit    TEXT;
    v_unit       TEXT;
    v_image      TEXT;
    v_existing   UUID;
    v_new_id     UUID;
BEGIN
    v_store := public.fn_resolve_authorized_store(NULL);
    IF v_store IS NULL THEN
        RAISE EXCEPTION 'FORBIDDEN: Authorized store context required.' USING ERRCODE = '42501';
    END IF;

    v_barcode := NULLIF(REGEXP_REPLACE(TRIM(COALESCE(p_barcode, '')), '[\s\-]+', '', 'g'), '');
    v_candidates := public.fn_barcode_lookup_candidates(v_barcode);

    IF p_catalogue_product_id IS NOT NULL THEN
        SELECT cp.id, cp.product_name, cp.brand, cp.category, cp.unit, cp.image_url
          INTO v_cp_id, v_name, v_brand, v_category, v_cp_unit, v_image
        FROM public.catalogue_products cp
        WHERE cp.id = p_catalogue_product_id
          AND cp.verification_status = 'approved'
        LIMIT 1;
    END IF;

    IF v_cp_id IS NULL AND cardinality(v_candidates) > 0 THEN
        SELECT cp.id, cp.product_name, cp.brand, cp.category, cp.unit, cp.image_url
          INTO v_cp_id, v_name, v_brand, v_category, v_cp_unit, v_image
        FROM public.catalogue_product_barcodes cpb
        JOIN public.catalogue_products cp ON cp.id = cpb.catalogue_product_id
        WHERE UPPER(REGEXP_REPLACE(TRIM(cpb.barcode_value), '[\s\-]+', '', 'g')) = ANY(v_candidates)
          AND cp.verification_status = 'approved'
        ORDER BY cpb.is_primary DESC
        LIMIT 1;

        IF v_cp_id IS NULL THEN
            SELECT cp.id, cp.product_name, cp.brand, cp.category, cp.unit, cp.image_url
              INTO v_cp_id, v_name, v_brand, v_category, v_cp_unit, v_image
            FROM public.catalogue_products cp
            WHERE cp.manufacturer_gtin IS NOT NULL
              AND UPPER(REGEXP_REPLACE(TRIM(cp.manufacturer_gtin), '[\s\-]+', '', 'g')) = ANY(v_candidates)
              AND cp.verification_status = 'approved'
            LIMIT 1;
        END IF;
    END IF;

    IF v_cp_id IS NULL THEN
        RAISE EXCEPTION 'Approved global catalogue product not found'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_barcode IS NULL THEN
        SELECT cpb.barcode_value INTO v_barcode
        FROM public.catalogue_product_barcodes cpb
        WHERE cpb.catalogue_product_id = v_cp_id
        ORDER BY cpb.is_primary DESC, cpb.created_at
        LIMIT 1;

        IF v_barcode IS NULL THEN
            SELECT cp.manufacturer_gtin INTO v_barcode
            FROM public.catalogue_products cp WHERE cp.id = v_cp_id;
        END IF;
    END IF;

    v_name     := COALESCE(NULLIF(TRIM(p_name), ''), v_name);
    v_category := COALESCE(NULLIF(TRIM(p_category), ''), v_category, 'General Retail');
    v_unit     := COALESCE(NULLIF(TRIM(p_unit), ''), NULLIF(TRIM(v_cp_unit), ''), 'Piece');

    IF v_name IS NULL THEN
        RAISE EXCEPTION 'Catalogue product name is missing; cannot adopt into inventory'
            USING ERRCODE = 'P0002';
    END IF;

    IF cardinality(v_candidates) > 0 THEN
        SELECT p.id INTO v_existing
        FROM public.products p
        WHERE p.store_id = v_store
          AND p.barcode IS NOT NULL
          AND UPPER(REGEXP_REPLACE(TRIM(p.barcode), '[\s\-]+', '', 'g')) = ANY(v_candidates)
        LIMIT 1;

        IF v_existing IS NULL THEN
            SELECT pb.product_id INTO v_existing
            FROM public.product_barcodes pb
            WHERE pb.store_id = v_store
              AND UPPER(REGEXP_REPLACE(TRIM(pb.barcode), '[\s\-]+', '', 'g')) = ANY(v_candidates)
            LIMIT 1;
        END IF;
    END IF;

    IF v_existing IS NULL THEN
        SELECT p.id INTO v_existing
        FROM public.products p
        WHERE p.store_id = v_store AND p.catalogue_product_id = v_cp_id
        LIMIT 1;
    END IF;

    IF v_existing IS NOT NULL THEN
        RETURN jsonb_build_object(
            'product_id',           v_existing,
            'created',              FALSE,
            'barcode',              v_barcode,
            'catalogue_product_id', v_cp_id
        );
    END IF;

    INSERT INTO public.products (
        store_id, name, brand, category, unit, purchase_price, selling_price,
        stock_quantity, min_stock_alert, shelf_life_days, has_expiry, barcode,
        image_url, is_active, catalogue_product_id
    ) VALUES (
        v_store, v_name, v_brand, v_category, v_unit,
        COALESCE(p_purchase_price, 0), COALESCE(p_selling_price, 0),
        GREATEST(COALESCE(p_initial_qty, 0), 0), 5, 7, TRUE, v_barcode,
        v_image, TRUE, v_cp_id
    )
    RETURNING id INTO v_new_id;

    RETURN jsonb_build_object(
        'product_id',           v_new_id,
        'created',              TRUE,
        'barcode',              v_barcode,
        'catalogue_product_id', v_cp_id,
        'product_name',         v_name
    );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_lookup_global_product(TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_adopt_catalogue_product_into_store(UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_lookup_global_product(TEXT, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_adopt_catalogue_product_into_store(UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- 7. EXPLICIT TABLE PRIVILEGES FOR PHASE 128 & 129 TABLES
--    Fixes "permission denied for table product_sources / api_provider_configs / automotive_*"
DO $$
DECLARE
    v_tbl TEXT;
    v_all_tables TEXT[] := ARRAY[
        'public.product_brands',
        'public.product_images',
        'public.product_sources',
        'public.product_source_records',
        'public.api_provider_configs',
        'public.api_rate_limits',
        'public.api_response_cache',
        'public.barcode_lookup_logs',
        'public.barcode_unknown_queue',
        'public.automotive_data_sources',
        'public.automotive_manufacturers',
        'public.automotive_brands',
        'public.automotive_vehicle_models',
        'public.automotive_vehicle_variants',
        'public.automotive_parts',
        'public.automotive_part_barcodes',
        'public.automotive_oem_numbers',
        'public.automotive_cross_references',
        'public.automotive_vehicle_fitments',
        'public.automotive_part_images'
    ];
    v_read_only_auth TEXT[] := ARRAY[
        'public.product_brands',
        'public.product_sources',
        'public.product_source_records',
        'public.api_provider_configs',
        'public.automotive_data_sources',
        'public.automotive_manufacturers',
        'public.automotive_brands',
        'public.automotive_vehicle_models',
        'public.automotive_vehicle_variants'
    ];
    v_rls_rw_auth TEXT[] := ARRAY[
        'public.product_images',
        'public.barcode_lookup_logs',
        'public.barcode_unknown_queue',
        'public.automotive_parts',
        'public.automotive_part_barcodes',
        'public.automotive_oem_numbers',
        'public.automotive_cross_references',
        'public.automotive_vehicle_fitments',
        'public.automotive_part_images'
    ];
BEGIN
    FOREACH v_tbl IN ARRAY v_all_tables LOOP
        IF to_regclass(v_tbl) IS NOT NULL THEN
            EXECUTE format('GRANT ALL ON TABLE %s TO service_role;', v_tbl);
            EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, anon;', v_tbl);
        END IF;
    END LOOP;

    FOREACH v_tbl IN ARRAY v_read_only_auth LOOP
        IF to_regclass(v_tbl) IS NOT NULL THEN
            EXECUTE format('GRANT SELECT ON TABLE %s TO authenticated;', v_tbl);
        END IF;
    END LOOP;

    FOREACH v_tbl IN ARRAY v_rls_rw_auth LOOP
        IF to_regclass(v_tbl) IS NOT NULL THEN
            EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %s TO authenticated;', v_tbl);
        END IF;
    END LOOP;

    GRANT SELECT, INSERT ON TABLE public.catalogue_products TO authenticated;
    GRANT ALL ON TABLE public.catalogue_products TO service_role;
    GRANT SELECT, INSERT ON TABLE public.catalogue_product_barcodes TO authenticated;
    GRANT ALL ON TABLE public.catalogue_product_barcodes TO service_role;
END $$;

COMMIT;
