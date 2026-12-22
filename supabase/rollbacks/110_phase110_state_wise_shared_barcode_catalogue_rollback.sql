-- ============================================================================
-- ROLLBACK — PHASE 110 STRICT STATE-WISE SHARED PRODUCT BARCODE CATALOGUE
-- File: supabase/rollbacks/110_phase110_state_wise_shared_barcode_catalogue_rollback.sql
-- ============================================================================
-- Reverses ONLY what Phase 110 added. NON-DESTRUCTIVE to business data:
--   * NO row in public.products / product_barcodes / stock / batches / invoices
--     is ever touched. Legitimate private inventory is fully preserved.
--   * NO canonical catalogue product / barcode row is deleted.
--   * Only DERIVED Phase-110 state-mapping data is removed (catalogue_state_products,
--     catalogue_state_audit, catalogue_states) plus the additive columns/indexes.
--
-- What this rollback restores (back to the immediate pre-110 definitions):
--   * fn_publish_product_to_catalogue        -> Phase 108 version
--   * fn_record_catalogue_contribution       -> Phase 108 version
--   * fn_search_global_products_v2           -> Phase 108 version
--   * fn_lookup_global_product               -> Phase 104 version
--   * fn_search_global_products              -> Phase 104 version
--   * fn_adopt_catalogue_product_into_store  -> Phase 105 version
--   * World-wide RLS read policies on catalogue_products / catalogue_product_barcodes
--     (catalogue_products_read_all, catalogue_barcodes_read_all — Phase 104/106)
--   * Moderation queue policy admin_full_access_moderation (Phase 102)
--
-- WARNING: Running this rollback RE-OPENS world-wide catalogue visibility — the
--          exact isolation Phase 110 introduced is intentionally undone. Only run
--          it if you truly need to revert Phase 110.
--
-- BACK UP FIRST (recommended):
--   CREATE TABLE bkp_110_catalogue_state_products AS SELECT * FROM public.catalogue_state_products;
--   CREATE TABLE bkp_110_stores_state AS SELECT id, state_code, catalogue_state_share_consent,
--          catalogue_state_share_consent_at, catalogue_consent_version FROM public.stores;
--   CREATE TABLE bkp_110_contribution_state AS SELECT id, state_code FROM public.catalogue_contributions;
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. RESTORE WORLD-WIDE RLS READ POLICIES (undo the Phase 110 state boundary)
-- ----------------------------------------------------------------------------
ALTER TABLE public.catalogue_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalogue_product_barcodes ENABLE ROW LEVEL SECURITY;

-- 1.1 catalogue_products — drop state-scoped policies, restore Phase 104/106 policy
DROP POLICY IF EXISTS catalogue_products_state_read ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_products_admin_all  ON public.catalogue_products;

DROP POLICY IF EXISTS catalogue_products_read_all   ON public.catalogue_products;
CREATE POLICY catalogue_products_read_all
ON public.catalogue_products FOR SELECT
TO authenticated
USING (verification_status = 'approved');

-- 1.2 catalogue_product_barcodes — drop state-scoped policies, restore Phase 104/106 policy
DROP POLICY IF EXISTS catalogue_barcodes_state_read ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS catalogue_barcodes_admin_all  ON public.catalogue_product_barcodes;

DROP POLICY IF EXISTS catalogue_barcodes_read_all   ON public.catalogue_product_barcodes;
CREATE POLICY catalogue_barcodes_read_all
ON public.catalogue_product_barcodes FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.catalogue_products cp
        WHERE cp.id = catalogue_product_barcodes.catalogue_product_id
          AND cp.verification_status = 'approved'
    )
);

-- 1.3 catalogue_moderation_queue — restore Phase 102 owner-writable policy
DROP POLICY IF EXISTS catalogue_moderation_admin_all ON public.catalogue_moderation_queue;
DROP POLICY IF EXISTS admin_full_access_moderation   ON public.catalogue_moderation_queue;
CREATE POLICY admin_full_access_moderation
ON public.catalogue_moderation_queue FOR ALL
TO authenticated
USING (public.is_store_owner())
WITH CHECK (public.is_store_owner());

-- 1.4 Phase 110 tables — drop their state-scoped policies BEFORE the helper
--     functions they call. A policy holds a dependency on every function used
--     in its USING / WITH CHECK expression, so it must be removed first
--     (the tables themselves are dropped later in section 9).
--     Guarded so the rollback stays safe / re-runnable if 110 was never applied.
DO $$
BEGIN
    IF to_regclass('public.catalogue_state_products') IS NOT NULL THEN
        DROP POLICY IF EXISTS catalogue_state_products_read        ON public.catalogue_state_products;
        DROP POLICY IF EXISTS catalogue_state_products_admin_write ON public.catalogue_state_products;
    END IF;
    IF to_regclass('public.catalogue_state_audit') IS NOT NULL THEN
        DROP POLICY IF EXISTS catalogue_state_audit_admin_read  ON public.catalogue_state_audit;
        DROP POLICY IF EXISTS catalogue_state_audit_admin_write ON public.catalogue_state_audit;
    END IF;
    IF to_regclass('public.catalogue_states') IS NOT NULL THEN
        DROP POLICY IF EXISTS catalogue_states_read        ON public.catalogue_states;
        DROP POLICY IF EXISTS catalogue_states_admin_write ON public.catalogue_states;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. DROP PHASE 110-ONLY HELPER / RPC FUNCTIONS
--    (safe now: section 1 removed every policy that referenced them)
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.fn_is_product_in_caller_state_catalogue(UUID);
DROP FUNCTION IF EXISTS public.fn_caller_state_code();
DROP FUNCTION IF EXISTS public.fn_caller_country_code();
DROP FUNCTION IF EXISTS public.fn_store_state_scope(UUID);
DROP FUNCTION IF EXISTS public.fn_resolve_state_code(TEXT, TEXT);

DROP FUNCTION IF EXISTS public.fn_set_state_share_consent(BOOLEAN, TEXT);
DROP FUNCTION IF EXISTS public.fn_state_catalogue_summary();
DROP FUNCTION IF EXISTS public.fn_update_business_state(TEXT, TEXT, TEXT);

DROP FUNCTION IF EXISTS public.fn_catalogue_admin_state_stats();
DROP FUNCTION IF EXISTS public.fn_catalogue_admin_unassigned_products(INT);
DROP FUNCTION IF EXISTS public.fn_catalogue_admin_assign_state_product(UUID, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.fn_catalogue_admin_import_state_products(TEXT, TEXT, UUID[]);

-- ----------------------------------------------------------------------------
-- 3. RESTORE fn_publish_product_to_catalogue (Phase 108 version)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_publish_product_to_catalogue(
    p_barcode           TEXT,
    p_product_name      TEXT,
    p_brand             TEXT DEFAULT NULL,
    p_category          TEXT DEFAULT NULL,
    p_manufacturer_gtin TEXT DEFAULT NULL,
    p_image_url         TEXT DEFAULT NULL,
    p_source            TEXT DEFAULT 'user_contribution'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store           UUID;
    v_barcode         TEXT;
    v_gtin            TEXT;
    v_name            TEXT;
    v_cp_id           UUID;
    v_auto            BOOLEAN := TRUE;
    v_status          TEXT;
    v_existing_status TEXT;
    v_type            TEXT;
    v_consent         BOOLEAN := TRUE;
BEGIN
    -- 4.1 Authorized caller store (rejects missing / cross-tenant context)
    v_store := public.fn_resolve_authorized_store(NULL);

    v_barcode := NULLIF(TRIM(p_barcode), '');
    IF v_barcode IS NULL THEN
        RAISE EXCEPTION 'Barcode is required to publish a product' USING ERRCODE = '22023';
    END IF;

    v_name := NULLIF(TRIM(p_product_name), '');
    IF v_name IS NULL THEN
        RAISE EXCEPTION 'Product name is required to publish a product' USING ERRCODE = '22023';
    END IF;

    v_gtin := COALESCE(NULLIF(TRIM(p_manufacturer_gtin), ''), v_barcode);

    -- 4.1b PHASE 108 — CONTRIBUTION CONSENT GATE (server-side, never client-trusted)
    SELECT COALESCE(s.catalogue_contribution_consent, TRUE) INTO v_consent
    FROM public.stores s
    WHERE s.id = v_store;

    IF v_consent IS NOT TRUE THEN
        RETURN jsonb_build_object(
            'catalogue_product_id', NULL,
            'barcode',              v_barcode,
            'verification_status',  'not_published',
            'visible_to_all_users', FALSE,
            'published',            FALSE,
            'reason',               'no_contribution_consent'
        );
    END IF;

    -- 4.2 Auto-publish switch (default TRUE => visible to ALL users immediately)
    SELECT COALESCE((value #>> '{}')::boolean, TRUE) INTO v_auto
    FROM public.catalogue_config
    WHERE key = 'contributions_auto_publish';
    IF v_auto IS NULL THEN
        v_auto := TRUE;
    END IF;

    -- 4.3 Already known catalogue product? (by barcode first, then GTIN)
    SELECT cpb.catalogue_product_id INTO v_cp_id
    FROM public.catalogue_product_barcodes cpb
    WHERE cpb.barcode_value = v_barcode
    LIMIT 1;

    IF v_cp_id IS NULL THEN
        SELECT cp.id INTO v_cp_id
        FROM public.catalogue_products cp
        WHERE cp.manufacturer_gtin IN (v_barcode, v_gtin)
        LIMIT 1;
    END IF;

    IF v_cp_id IS NULL THEN
        -- 4.4a NEW shared catalogue entry
        v_status := CASE WHEN v_auto THEN 'approved' ELSE 'pending' END;

        INSERT INTO public.catalogue_products (
            product_name, brand, category, manufacturer_gtin, image_url,
            verification_status, verified_at, source_reference
        ) VALUES (
            v_name,
            NULLIF(TRIM(p_brand), ''),
            NULLIF(TRIM(p_category), ''),
            v_gtin,
            p_image_url,
            v_status,
            CASE WHEN v_status = 'approved' THEN NOW() ELSE NULL END,
            COALESCE(NULLIF(TRIM(p_source), ''), 'user_contribution')
        )
        RETURNING id INTO v_cp_id;
    ELSE
        -- 4.4b Existing entry: reflect its status; auto-promote pending -> approved
        SELECT verification_status INTO v_existing_status
        FROM public.catalogue_products
        WHERE id = v_cp_id;

        IF v_auto AND v_existing_status = 'pending' THEN
            UPDATE public.catalogue_products
               SET verification_status = 'approved',
                   verified_at = NOW(),
                   updated_at  = NOW()
             WHERE id = v_cp_id;
            v_existing_status := 'approved';
        END IF;

        v_status := COALESCE(v_existing_status, 'pending');
    END IF;

    -- 4.5 Ensure the barcode is linked (idempotent)
    v_type := CASE
        WHEN LENGTH(v_barcode) = 8  THEN 'EAN-8'
        WHEN LENGTH(v_barcode) = 12 THEN 'UPC-12'
        WHEN LENGTH(v_barcode) = 13 THEN 'EAN-13'
        ELSE 'CODE-128'
    END;

    INSERT INTO public.catalogue_product_barcodes (
        catalogue_product_id, barcode_value, barcode_type, is_primary
    ) VALUES (
        v_cp_id, v_barcode, v_type, TRUE
    )
    ON CONFLICT (barcode_value) DO NOTHING;

    -- 4.6 Audit trail (moderation queue keeps a record of every contribution)
    INSERT INTO public.catalogue_moderation_queue (
        product_name, brand, category, manufacturer_gtin, barcode_value, image_url,
        submitted_by, status, reviewed_at
    ) VALUES (
        v_name,
        NULLIF(TRIM(p_brand), ''),
        NULLIF(TRIM(p_category), ''),
        v_gtin,
        v_barcode,
        p_image_url,
        auth.uid(),
        v_status,
        CASE WHEN v_status = 'approved' THEN NOW() ELSE NULL END
    );

    -- 4.7 Link the caller's own product row (if any) to this catalogue entry
    UPDATE public.products p
       SET catalogue_product_id = v_cp_id
     WHERE p.store_id = v_store
       AND p.barcode = v_barcode
       AND (p.catalogue_product_id IS NULL OR p.catalogue_product_id <> v_cp_id);

    RETURN jsonb_build_object(
        'catalogue_product_id', v_cp_id,
        'barcode',              v_barcode,
        'verification_status',  v_status,
        'published',            TRUE,
        'visible_to_all_users', (v_status = 'approved')
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. RESTORE fn_record_catalogue_contribution (Phase 108 version)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_record_catalogue_contribution(
    p_catalogue_product_id UUID DEFAULT NULL,
    p_barcode              TEXT DEFAULT NULL,
    p_unit                 TEXT DEFAULT NULL,
    p_pack_size            TEXT DEFAULT NULL,
    p_subcategory          TEXT DEFAULT NULL,
    p_barcode_type         TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store            UUID;
    v_barcode          TEXT;
    v_cp_id            UUID;
    v_status           TEXT;
    v_catalog_name     TEXT;
    v_local_name       TEXT;
    v_country          TEXT;
    v_country_code     TEXT;
    v_state            TEXT;
    v_district         TEXT;
    v_city             TEXT;
    v_pincode          TEXT;
    v_limit            INT;
    v_recent           INT;
    v_count            INT;
    v_regional_consent BOOLEAN := TRUE;
BEGIN
    -- 10.1 Authorized caller store (rejects missing / cross-tenant context)
    v_store := public.fn_resolve_authorized_store(NULL);

    -- 10.2 Resolve the catalogue product (by id first, then by barcode)
    IF p_catalogue_product_id IS NOT NULL THEN
        SELECT cp.id, cp.verification_status, cp.product_name
          INTO v_cp_id, v_status, v_catalog_name
        FROM public.catalogue_products cp
        WHERE cp.id = p_catalogue_product_id
          AND cp.verification_status = 'approved'
        LIMIT 1;
    END IF;

    IF v_cp_id IS NULL THEN
        v_barcode := NULLIF(TRIM(p_barcode), '');
        IF v_barcode IS NOT NULL THEN
            SELECT cp.id, cp.verification_status, cp.product_name
              INTO v_cp_id, v_status, v_catalog_name
            FROM public.catalogue_product_barcodes cpb
            JOIN public.catalogue_products cp ON cp.id = cpb.catalogue_product_id
            WHERE cpb.barcode_value = v_barcode
              AND cp.verification_status = 'approved'
            LIMIT 1;
        END IF;
    END IF;

    IF v_cp_id IS NULL THEN
        RETURN jsonb_build_object('recorded', FALSE, 'reason', 'catalogue_product_not_found');
    END IF;

    -- 10.3 Resolve the barcode value for this catalogue product
    IF v_barcode IS NULL THEN
        SELECT cpb.barcode_value INTO v_barcode
        FROM public.catalogue_product_barcodes cpb
        WHERE cpb.catalogue_product_id = v_cp_id
        ORDER BY cpb.is_primary DESC, cpb.created_at
        LIMIT 1;
    END IF;

    -- 10.4 Never record contributions for internal / invalid barcodes
    IF v_barcode IS NOT NULL AND NOT public.fn_is_publishable_barcode(v_barcode) THEN
        RETURN jsonb_build_object('recorded', FALSE, 'reason', 'internal_or_invalid_barcode');
    END IF;

    -- 10.5 Rate limiting / spam guard (per store, per hour)
    SELECT COALESCE((value #>> '{}')::int, 60) INTO v_limit
    FROM public.catalogue_config WHERE key = 'contribution_rate_limit_per_hour';
    IF v_limit IS NULL THEN v_limit := 60; END IF;

    SELECT COUNT(*) INTO v_recent
    FROM public.catalogue_contributions cc
    WHERE cc.store_id = v_store
      AND cc.last_seen_at > NOW() - INTERVAL '1 hour';
    IF v_recent >= v_limit THEN
        RAISE EXCEPTION 'Contribution rate limit exceeded. Please try again later.'
            USING ERRCODE = '53400';
    END IF;

    -- 10.6 PHASE 108 — regional contribution consent gate + SERVER-SIDE location.
    --      When consent is withheld, geo metadata is intentionally left NULL so
    --      no regional information about the business is recorded or shared.
    SELECT COALESCE(s.catalogue_regional_consent, TRUE) INTO v_regional_consent
    FROM public.stores s
    WHERE s.id = v_store;

    IF v_regional_consent IS TRUE THEN
        SELECT s.country, s.country_code, s.state, s.district, s.city, s.pincode
          INTO v_country, v_country_code, v_state, v_district, v_city, v_pincode
        FROM public.stores s
        WHERE s.id = v_store;
    END IF;

    -- 10.7 Insert / refresh the contribution (reuse product id, never duplicate)
    INSERT INTO public.catalogue_contributions (
        catalogue_product_id, store_id, country, country_code, state, district, city, pincode,
        contribution_count, first_seen_at, last_seen_at
    ) VALUES (
        v_cp_id, v_store, v_country, v_country_code, v_state, v_district, v_city, v_pincode,
        1, NOW(), NOW()
    )
    ON CONFLICT (catalogue_product_id, store_id) DO UPDATE
        SET contribution_count = public.catalogue_contributions.contribution_count + 1,
            country      = COALESCE(EXCLUDED.country,      public.catalogue_contributions.country),
            country_code = COALESCE(EXCLUDED.country_code, public.catalogue_contributions.country_code),
            state        = COALESCE(EXCLUDED.state,        public.catalogue_contributions.state),
            district     = COALESCE(EXCLUDED.district,     public.catalogue_contributions.district),
            city         = COALESCE(EXCLUDED.city,         public.catalogue_contributions.city),
            pincode      = COALESCE(EXCLUDED.pincode,      public.catalogue_contributions.pincode),
            last_seen_at = NOW();

    -- 10.8 Enrich missing shared metadata (NEVER overwrite approved values)
    UPDATE public.catalogue_products cp
       SET unit         = COALESCE(cp.unit,         NULLIF(TRIM(p_unit), '')),
           pack_size    = COALESCE(cp.pack_size,    NULLIF(TRIM(p_pack_size), '')),
           subcategory  = COALESCE(cp.subcategory,  NULLIF(TRIM(p_subcategory), '')),
           barcode_type = COALESCE(cp.barcode_type, NULLIF(TRIM(p_barcode_type), '')),
           updated_at   = NOW()
     WHERE cp.id = v_cp_id
       AND (cp.unit IS NULL OR cp.pack_size IS NULL OR cp.subcategory IS NULL OR cp.barcode_type IS NULL);

    -- 10.9 Conflict detection: caller's local product name vs approved catalogue name
    IF v_barcode IS NOT NULL THEN
        SELECT p.name INTO v_local_name
        FROM public.products p
        WHERE p.store_id = v_store
          AND p.barcode = v_barcode
        LIMIT 1;

        IF v_local_name IS NOT NULL
           AND lower(TRIM(v_local_name)) <> lower(TRIM(COALESCE(v_catalog_name, v_local_name)))
           AND NOT EXISTS (
               SELECT 1 FROM public.catalogue_conflicts c
               WHERE c.barcode_value = v_barcode
                 AND c.reported_by_store = v_store
                 AND c.status = 'pending'
           ) THEN
            INSERT INTO public.catalogue_conflicts (
                catalogue_product_id, barcode_value, conflicting_product_name,
                existing_product_name, reported_by_store, submitted_by
            ) VALUES (
                v_cp_id, v_barcode, v_local_name, v_catalog_name, v_store, auth.uid()
            );
        END IF;
    END IF;

    -- 10.10 Totals (non-identifying: distinct store count only)
    SELECT COUNT(DISTINCT store_id) INTO v_count
    FROM public.catalogue_contributions WHERE catalogue_product_id = v_cp_id;

    RETURN jsonb_build_object(
        'recorded',            TRUE,
        'catalogue_product_id', v_cp_id,
        'barcode',             v_barcode,
        'region_scope',        CASE WHEN v_regional_consent IS TRUE THEN 'own_region' ELSE 'consent_withheld' END,
        'regional_shared',     (v_regional_consent IS TRUE),
        'contribution_count',  COALESCE(v_count, 1),
        'country',             v_country,
        'state',               v_state,
        'district',            v_district,
        'city',                v_city,
        'verification_status', v_status
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. RESTORE fn_search_global_products_v2 (Phase 108 version)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_search_global_products_v2(
    p_query    TEXT,
    p_store_id UUID DEFAULT NULL,
    p_limit    INT  DEFAULT 30,
    p_offset   INT  DEFAULT 0
)
RETURNS TABLE (
    product_id UUID, product_name TEXT, barcode TEXT, brand TEXT, category TEXT,
    unit TEXT, purchase_price NUMERIC, selling_price NUMERIC, stock_quantity NUMERIC,
    min_stock_alert NUMERIC, shelf_life_days INTEGER, image_url TEXT,
    is_active BOOLEAN, created_at TIMESTAMPTZ, source TEXT,
    region_scope TEXT, match_rank INTEGER, contribution_count INTEGER,
    contribution_country TEXT, contribution_state TEXT, contribution_city TEXT
) AS $$
DECLARE
    v_store        UUID;
    v_q            TEXT;
    v_like         TEXT;
    v_city         TEXT;
    v_district     TEXT;
    v_state        TEXT;
    v_country_code TEXT;
    v_limit        INT := GREATEST(COALESCE(p_limit, 30), 1);
    v_offset       INT := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
    -- Authorized store is mandatory & validated
    v_store := public.fn_resolve_authorized_store(p_store_id);

    v_q := TRIM(p_query);
    IF v_q IS NULL OR LENGTH(v_q) < 2 THEN
        RETURN;
    END IF;
    v_like := '%' || v_q || '%';

    -- Caller store location (used for region ranking; never client-supplied)
    SELECT s.city, s.district, s.state, s.country_code
      INTO v_city, v_district, v_state, v_country_code
    FROM public.stores s
    WHERE s.id = v_store;

    -- PRIORITY 1: own store products — full pricing & stock
    RETURN QUERY
    SELECT p.id, p.name::TEXT, p.barcode::TEXT, p.brand::TEXT, p.category::TEXT, p.unit::TEXT,
           p.purchase_price, p.selling_price, p.stock_quantity, p.min_stock_alert,
           p.shelf_life_days, p.image_url::TEXT, p.is_active, p.created_at, 'own_store'::TEXT,
           'own_store'::TEXT, 1, 1,
           NULL::TEXT, NULL::TEXT, NULL::TEXT
    FROM public.products p
    WHERE p.store_id = v_store
      AND (p.name ILIKE v_like OR p.brand ILIKE v_like OR p.barcode ILIKE v_like)
    ORDER BY (p.stock_quantity > 0) DESC, p.name
    LIMIT v_limit OFFSET v_offset;

    -- PRIORITY 2..6: global shared catalogue with exact location-aware ranking
    RETURN QUERY
    SELECT cp.id, cp.product_name::TEXT, cp.manufacturer_gtin::TEXT, cp.brand::TEXT, cp.category::TEXT,
           COALESCE(cp.unit, 'Piece')::TEXT, NULL::NUMERIC, NULL::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
           cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue'::TEXT,
           (CASE
                WHEN v_city IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(cc.city) = lower(v_city)
                          AND lower(COALESCE(cc.state, '')) = lower(COALESCE(v_state, '')))
                     THEN 'same_city'
                WHEN v_district IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(cc.district) = lower(v_district)
                          AND lower(COALESCE(cc.state, '')) = lower(COALESCE(v_state, '')))
                     THEN 'same_district'
                WHEN v_state IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(cc.state) = lower(v_state))
                     THEN 'same_state'
                WHEN v_country_code IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(COALESCE(cc.country_code, '')) = lower(v_country_code))
                     THEN 'same_country'
                ELSE 'global'
            END)::TEXT,
           (CASE
                WHEN v_city IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(cc.city) = lower(v_city)
                          AND lower(COALESCE(cc.state, '')) = lower(COALESCE(v_state, '')))
                     THEN 2
                WHEN v_district IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(cc.district) = lower(v_district)
                          AND lower(COALESCE(cc.state, '')) = lower(COALESCE(v_state, '')))
                     THEN 3
                WHEN v_state IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(cc.state) = lower(v_state))
                     THEN 4
                WHEN v_country_code IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(COALESCE(cc.country_code, '')) = lower(v_country_code))
                     THEN 5
                ELSE 6
            END)::INTEGER,
           (SELECT COUNT(DISTINCT cc.store_id)::INTEGER
              FROM public.catalogue_contributions cc
             WHERE cc.catalogue_product_id = cp.id),
           rep.country::TEXT, rep.state::TEXT, rep.city::TEXT
    FROM public.catalogue_products cp
    LEFT JOIN LATERAL (
        SELECT cc.country, cc.state, cc.city
        FROM public.catalogue_contributions cc
        WHERE cc.catalogue_product_id = cp.id
        ORDER BY
            (CASE WHEN v_city IS NOT NULL AND lower(cc.city) = lower(v_city) THEN 0
                  WHEN v_state IS NOT NULL AND lower(cc.state) = lower(v_state) THEN 1
                  ELSE 2 END),
            cc.last_seen_at DESC
        LIMIT 1
    ) rep ON TRUE
    WHERE cp.verification_status = 'approved'
      AND (cp.product_name ILIKE v_like OR cp.brand ILIKE v_like OR cp.manufacturer_gtin ILIKE v_like)
      AND NOT EXISTS (
          SELECT 1 FROM public.products p2
          WHERE p2.store_id = v_store
            AND p2.barcode = cp.manufacturer_gtin
      )
    ORDER BY
        (CASE
            WHEN v_city IS NOT NULL AND EXISTS (
                    SELECT 1 FROM public.catalogue_contributions cc
                    WHERE cc.catalogue_product_id = cp.id
                      AND lower(cc.city) = lower(v_city)
                      AND lower(COALESCE(cc.state, '')) = lower(COALESCE(v_state, '')))
                 THEN 2
            WHEN v_district IS NOT NULL AND EXISTS (
                    SELECT 1 FROM public.catalogue_contributions cc
                    WHERE cc.catalogue_product_id = cp.id
                      AND lower(cc.district) = lower(v_district)
                      AND lower(COALESCE(cc.state, '')) = lower(COALESCE(v_state, '')))
                 THEN 3
            WHEN v_state IS NOT NULL AND EXISTS (
                    SELECT 1 FROM public.catalogue_contributions cc
                    WHERE cc.catalogue_product_id = cp.id
                      AND lower(cc.state) = lower(v_state))
                 THEN 4
            WHEN v_country_code IS NOT NULL AND EXISTS (
                    SELECT 1 FROM public.catalogue_contributions cc
                    WHERE cc.catalogue_product_id = cp.id
                      AND lower(COALESCE(cc.country_code, '')) = lower(v_country_code))
                 THEN 5
            ELSE 6
        END),
        cp.product_name
    LIMIT v_limit OFFSET v_offset;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 6. RESTORE fn_lookup_global_product (Phase 104 version — world-wide)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_lookup_global_product(
    p_barcode TEXT,
    p_store_id UUID DEFAULT NULL
)
RETURNS TABLE (
    product_id UUID, product_name TEXT, barcode TEXT, brand TEXT, category TEXT,
    unit TEXT, purchase_price NUMERIC, selling_price NUMERIC, stock_quantity NUMERIC,
    min_stock_alert NUMERIC, shelf_life_days INTEGER, image_url TEXT,
    is_active BOOLEAN, created_at TIMESTAMPTZ, source TEXT
) AS $$
DECLARE
    v_store_id UUID;
    v_barcodes TEXT[];
BEGIN
    -- Authorized store is mandatory & validated (never trusts p_store_id blindly)
    v_store_id := public.fn_resolve_authorized_store(p_store_id);

    v_barcodes := ARRAY[
        TRIM(p_barcode),
        '0' || TRIM(p_barcode),
        '00' || TRIM(p_barcode),
        LTRIM(TRIM(p_barcode), '0')
    ];

    -- PRIORITY 1: authorized store product_barcodes (strictly store-scoped)
    RETURN QUERY
    SELECT p.id, p.name::TEXT, pb.barcode::TEXT, p.brand::TEXT, p.category::TEXT, p.unit::TEXT,
           p.purchase_price, p.selling_price, p.stock_quantity, p.min_stock_alert,
           p.shelf_life_days, p.image_url::TEXT, p.is_active, p.created_at, 'product_barcodes'::TEXT
    FROM public.product_barcodes pb
    JOIN public.products p ON p.id = pb.product_id
    WHERE pb.barcode = ANY(v_barcodes)
      AND p.store_id = v_store_id
    LIMIT 1;
    IF FOUND THEN RETURN; END IF;

    -- PRIORITY 2: authorized store products (strictly store-scoped)
    RETURN QUERY
    SELECT p.id, p.name::TEXT, p.barcode::TEXT, p.brand::TEXT, p.category::TEXT, p.unit::TEXT,
           p.purchase_price, p.selling_price, p.stock_quantity, p.min_stock_alert,
           p.shelf_life_days, p.image_url::TEXT, p.is_active, p.created_at, 'products'::TEXT
    FROM public.products p
    WHERE p.barcode = ANY(v_barcodes)
      AND p.store_id = v_store_id
    LIMIT 1;
    IF FOUND THEN RETURN; END IF;

    -- PRIORITY 3: GLOBAL catalogue barcode (shared metadata, price/stock neutralised)
    RETURN QUERY
    SELECT cp.id, cp.product_name::TEXT, cpb.barcode_value::TEXT, cp.brand::TEXT, cp.category::TEXT,
           'Piece'::TEXT, NULL::NUMERIC, NULL::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
           cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue_barcode'::TEXT
    FROM public.catalogue_product_barcodes cpb
    JOIN public.catalogue_products cp ON cp.id = cpb.catalogue_product_id
    WHERE cpb.barcode_value = ANY(v_barcodes)
      AND cp.verification_status = 'approved'
    LIMIT 1;
    IF FOUND THEN RETURN; END IF;

    -- PRIORITY 4: GLOBAL catalogue by GTIN (shared metadata, price/stock neutralised)
    RETURN QUERY
    SELECT cp.id, cp.product_name::TEXT, cp.manufacturer_gtin::TEXT, cp.brand::TEXT, cp.category::TEXT,
           'Piece'::TEXT, NULL::NUMERIC, NULL::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
           cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue'::TEXT
    FROM public.catalogue_products cp
    WHERE cp.manufacturer_gtin = ANY(v_barcodes)
      AND cp.verification_status = 'approved'
    LIMIT 1;

    RETURN;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 7. RESTORE fn_search_global_products (Phase 104 version — world-wide)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_search_global_products(
    p_query TEXT,
    p_store_id UUID DEFAULT NULL,
    p_limit INT DEFAULT 30
)
RETURNS TABLE (
    product_id UUID, product_name TEXT, barcode TEXT, brand TEXT, category TEXT,
    unit TEXT, purchase_price NUMERIC, selling_price NUMERIC, stock_quantity NUMERIC,
    min_stock_alert NUMERIC, shelf_life_days INTEGER, image_url TEXT,
    is_active BOOLEAN, created_at TIMESTAMPTZ, source TEXT
) AS $$
DECLARE
    v_store UUID;
    v_q     TEXT;
    v_like  TEXT;
BEGIN
    -- Authorized store is mandatory & validated
    v_store := public.fn_resolve_authorized_store(p_store_id);

    v_q := TRIM(p_query);
    IF v_q IS NULL OR LENGTH(v_q) < 2 THEN
        RETURN;
    END IF;
    v_like := '%' || v_q || '%';

    -- PRIORITY 1: own (authorized) store products — full pricing & stock
    RETURN QUERY
    SELECT p.id, p.name::TEXT, p.barcode::TEXT, p.brand::TEXT, p.category::TEXT, p.unit::TEXT,
           p.purchase_price, p.selling_price, p.stock_quantity, p.min_stock_alert,
           p.shelf_life_days, p.image_url::TEXT, p.is_active, p.created_at, 'own_store'::TEXT
    FROM public.products p
    WHERE p.store_id = v_store
      AND (p.name ILIKE v_like OR p.brand ILIKE v_like OR p.barcode ILIKE v_like)
    ORDER BY (p.stock_quantity > 0) DESC, p.name
    LIMIT GREATEST(p_limit, 1);

    -- PRIORITY 2: GLOBAL shared catalogue — all stores' products, business data hidden
    RETURN QUERY
    SELECT cp.id, cp.product_name::TEXT, cp.manufacturer_gtin::TEXT, cp.brand::TEXT, cp.category::TEXT,
           'Piece'::TEXT, NULL::NUMERIC, NULL::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
           cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue'::TEXT
    FROM public.catalogue_products cp
    WHERE cp.verification_status = 'approved'
      AND (cp.product_name ILIKE v_like OR cp.brand ILIKE v_like OR cp.manufacturer_gtin ILIKE v_like)
      AND NOT EXISTS (
          SELECT 1 FROM public.products p2
          WHERE p2.store_id = v_store
            AND p2.barcode = cp.manufacturer_gtin
      )
    ORDER BY cp.product_name
    LIMIT GREATEST(p_limit, 1);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 8. RESTORE fn_adopt_catalogue_product_into_store (Phase 105 version)
-- ----------------------------------------------------------------------------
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
    v_store    UUID;
    v_barcode  TEXT;
    v_cp_id    UUID;
    v_name     TEXT;
    v_brand    TEXT;
    v_category TEXT;
    v_unit     TEXT;
    v_image    TEXT;
    v_existing UUID;
    v_new_id   UUID;
BEGIN
    -- 1.1 Authorized store (rejects missing / cross-tenant context)
    v_store := public.fn_resolve_authorized_store(NULL);

    -- 1.2 Normalise the incoming barcode (leading/trailing spaces only)
    v_barcode := NULLIF(TRIM(p_barcode), '');

    -- 1.3 Resolve the catalogue product — by catalogue id first
    IF p_catalogue_product_id IS NOT NULL THEN
        SELECT cp.id, cp.product_name, cp.brand, cp.category, cp.image_url
        INTO   v_cp_id, v_name, v_brand, v_category, v_image
        FROM   public.catalogue_products cp
        WHERE  cp.id = p_catalogue_product_id
          AND  cp.verification_status = 'approved'
        LIMIT 1;
    END IF;

    -- 1.4 Else resolve by catalogue barcode
    IF v_cp_id IS NULL AND v_barcode IS NOT NULL THEN
        SELECT cp.id, cp.product_name, cp.brand, cp.category, cp.image_url
        INTO   v_cp_id, v_name, v_brand, v_category, v_image
        FROM   public.catalogue_product_barcodes cpb
        JOIN   public.catalogue_products cp ON cp.id = cpb.catalogue_product_id
        WHERE  cpb.barcode_value = v_barcode
          AND  cp.verification_status = 'approved'
        LIMIT 1;
    END IF;

    -- 1.5 Catalogue product must exist and be approved
    IF v_cp_id IS NULL THEN
        RAISE EXCEPTION 'Catalogue product not found or not approved (barcode=%)',
            COALESCE(v_barcode, 'n/a')
            USING ERRCODE = 'P0002';
    END IF;

    -- 1.6 If the barcode is still unknown, derive it from the catalogue
    IF v_barcode IS NULL THEN
        SELECT cpb.barcode_value INTO v_barcode
        FROM   public.catalogue_product_barcodes cpb
        WHERE  cpb.catalogue_product_id = v_cp_id
        ORDER  BY cpb.is_primary DESC, cpb.created_at
        LIMIT 1;

        IF v_barcode IS NULL THEN
            SELECT cp.manufacturer_gtin INTO v_barcode
            FROM   public.catalogue_products cp
            WHERE  cp.id = v_cp_id;
        END IF;
    END IF;

    -- 1.7 Metadata with safe fallbacks (products.category/unit are NOT NULL)
    v_name     := COALESCE(NULLIF(TRIM(p_name), ''), v_name);
    v_category := COALESCE(NULLIF(TRIM(p_category), ''), v_category, 'Bakery & Extras');
    v_unit     := COALESCE(NULLIF(TRIM(p_unit), ''), 'Piece');

    IF v_name IS NULL THEN
        RAISE EXCEPTION 'Catalogue product name is missing; cannot adopt into inventory'
            USING ERRCODE = 'P0002';
    END IF;

    -- 1.8 Idempotency — does THIS store already own this barcode / mapping?
    IF v_barcode IS NOT NULL THEN
        SELECT p.id INTO v_existing
        FROM   public.products p
        WHERE  p.store_id = v_store
          AND  p.barcode  = v_barcode
        LIMIT 1;

        IF v_existing IS NULL THEN
            SELECT pb.product_id INTO v_existing
            FROM   public.product_barcodes pb
            WHERE  pb.store_id = v_store
              AND  pb.barcode  = v_barcode
            LIMIT 1;
        END IF;
    END IF;

    IF v_existing IS NULL THEN
        SELECT p.id INTO v_existing
        FROM   public.products p
        WHERE  p.store_id = v_store
          AND  p.catalogue_product_id = v_cp_id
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

    -- 1.9 Create the REAL, store-scoped tenant product.
    INSERT INTO public.products (
        store_id,
        name,
        brand,
        category,
        unit,
        purchase_price,
        selling_price,
        stock_quantity,
        min_stock_alert,
        shelf_life_days,
        has_expiry,
        barcode,
        image_url,
        is_active,
        catalogue_product_id
    ) VALUES (
        v_store,
        v_name,
        v_brand,
        v_category,
        v_unit,
        COALESCE(p_purchase_price, 0),
        COALESCE(p_selling_price, 0),
        COALESCE(p_initial_qty, 0),
        5,
        7,
        TRUE,
        v_barcode,
        v_image,
        TRUE,
        v_cp_id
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

-- ----------------------------------------------------------------------------
-- 9. DROP PHASE 110 ADDED TABLES (derived state-mapping data only)
--    catalogue_state_products / catalogue_state_audit are dropped FIRST because
--    they reference catalogue_states.
-- ----------------------------------------------------------------------------
DROP TABLE IF EXISTS public.catalogue_state_products;
DROP TABLE IF EXISTS public.catalogue_state_audit;
DROP TABLE IF EXISTS public.catalogue_states;

-- ----------------------------------------------------------------------------
-- 10. DROP PHASE 110 ADDED COLUMNS / INDEXES
-- ----------------------------------------------------------------------------
DROP INDEX IF EXISTS public.idx_stores_state_scope;
DROP INDEX IF EXISTS public.idx_catalogue_contributions_state;

ALTER TABLE public.stores
    DROP COLUMN IF EXISTS state_code,
    DROP COLUMN IF EXISTS catalogue_state_share_consent,
    DROP COLUMN IF EXISTS catalogue_state_share_consent_at,
    DROP COLUMN IF EXISTS catalogue_consent_version;

ALTER TABLE public.catalogue_contributions
    DROP COLUMN IF EXISTS state_code;

-- ----------------------------------------------------------------------------
-- 11. RESTORE GRANTS for the restored RPCs (authenticated only)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_publish_product_to_catalogue(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_record_catalogue_contribution(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_search_global_products_v2(TEXT, UUID, INT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_lookup_global_product(TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_search_global_products(TEXT, UUID, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_adopt_catalogue_product_into_store(UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_publish_product_to_catalogue(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_record_catalogue_contribution(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_search_global_products_v2(TEXT, UUID, INT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_lookup_global_product(TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_search_global_products(TEXT, UUID, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_adopt_catalogue_product_into_store(UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated;

COMMIT;

-- ============================================================================
-- VERIFICATION (run manually after COMMIT)
-- ============================================================================
-- 1. Phase 110 tables must be GONE:
--    SELECT to_regclass('public.catalogue_state_products'),
--           to_regclass('public.catalogue_state_audit'),
--           to_regclass('public.catalogue_states');   -- expect: NULL, NULL, NULL
--
-- 2. Phase 110 columns must be GONE:
--    SELECT column_name FROM information_schema.columns
--     WHERE table_schema='public' AND table_name='stores'
--       AND column_name IN ('state_code','catalogue_state_share_consent',
--                           'catalogue_state_share_consent_at','catalogue_consent_version');
--    -- expect 0 rows
--
-- 3. World-wide read policies restored:
--    SELECT policyname FROM pg_policies
--     WHERE schemaname='public' AND tablename='catalogue_products';  -- expect catalogue_products_read_all
--
-- 4. Restored RPCs present:
--    SELECT proname FROM pg_proc
--     WHERE proname IN ('fn_publish_product_to_catalogue','fn_record_catalogue_contribution',
--                       'fn_search_global_products_v2','fn_lookup_global_product',
--                       'fn_search_global_products','fn_adopt_catalogue_product_into_store');
--    -- expect 6 rows
--
-- 5. Business inventory untouched (sanity):
--    SELECT COUNT(*) FROM public.products;  -- unchanged from before the rollback
-- ============================================================================
