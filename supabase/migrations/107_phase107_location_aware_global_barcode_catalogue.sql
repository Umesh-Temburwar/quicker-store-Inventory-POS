-- ============================================================================
-- PHASE 107 — LOCATION-AWARE COMMUNITY GLOBAL BARCODE CATALOGUE
-- File: supabase/migrations/107_phase107_location_aware_global_barcode_catalogue.sql
-- ============================================================================
-- PREREQUISITE:
--   Phase 102 (global catalogue tables + products.catalogue_product_id) is applied.
--   Phase 106 normally creates public.catalogue_config — this file only needs that
--     TABLE (for the auto-publish + rate-limit settings). If 106 was not applied in
--     this environment, §0b below creates the identical table (idempotent) so Phase
--     107 is runnable standalone. The Phase 106 publish RPC is NOT called here and
--     is NOT modified. (Still run 106 as well — Phase 108 needs its RPC.)
--   Phase 104 / 105 are OPTIONAL for this file — the shared authz helper
--   fn_resolve_authorized_store is (re)created here identically, so Phase 107 is
--   self-sufficient for authorization and search.
--
-- CONTEXT:
--   Phase 105 let a user adopt a shared catalogue product into their store.
--   Phase 106 let any user publish an UNKNOWN barcode to the shared catalogue.
--   BUT the catalogue had no notion of WHERE a product was seen. The same
--   manufacturer barcode can be sold in different cities/states/countries and
--   shops want to see what is available in THEIR OWN region first.
--
-- GOAL (LOCATION-AWARE):
--   1. Capture the authenticated STORE's registered business location
--      (country, country_code, state, district, city, optional PIN) SERVER-SIDE
--      on every contribution — never trust client-supplied location/identity.
--   2. Keep the CONTRIBUTION location separate from the product's manufacturing
--      country / intended sales market.
--   3. Publish validated product metadata to the SHARED global catalogue so every
--      authenticated user can discover it (barcode scan + search), regardless of
--      country/state/city.
--   4. Location-based TEXT SEARCH priority:
--        (1) own store  -> (2) same city/district -> (3) same state
--        -> (4) same country -> (5) other global.
--      Exact verified barcode scans ALWAYS win and ignore geography.
--   5. Multiple location contributions: no duplicate products, reuse the same
--      catalogue_product_id, record extra locations separately, keep counts and
--      first-seen / last-seen timestamps. Approved metadata is never auto-
--      overwritten. Conflicting info is routed to moderation.
--   6. Multi-barcode / regional variants supported via catalogue_product_barcodes.
--      Barcode format + GS1 check digit validated. Store-generated internal and
--      variable-weight local barcodes are NEVER globally published.
--   7. PRIVACY (multi-tenant): never expose owner identity, phone/email, exact
--      address, contributor PIN, GPS, prices, stock, batches/expiry, supplier or
--      sales/profit to other stores. Only non-identifying regional availability
--      metadata is exposed (aggregated). Strict RLS + SECURITY DEFINER + grants.
--   8. SUPER ADMIN analytics/moderation RPCs: country/state/district/city-wise
--      contributions, duplicate barcode detection, incorrect-product reports,
--      pending conflicts. Preserves the Phase 106 auto-publish configuration.
--
-- SAFE / IDEMPOTENT / NON-DESTRUCTIVE:
--   CREATE OR REPLACE / IF NOT EXISTS / guarded DROP. No data is dropped. It does
--   NOT modify the Phase 106 fn_publish_product_to_catalogue (preserved as-is).
--   Incremental & compatible with Phase 102–106.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. GUARD — global catalogue tables must exist (Phase 102)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regclass('public.catalogue_products') IS NULL
       OR to_regclass('public.catalogue_product_barcodes') IS NULL THEN
        RAISE EXCEPTION
            'Phase 107 requires the global catalogue tables. Run 102_phase102_global_barcode_catalogue.sql first.';
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 0b. SELF-HEAL — ensure public.catalogue_config exists (normally Phase 106).
--     Phase 107 only needs the *table*; every RPC it uses is defined in this
--     file. If 106 was not applied in this environment, create the identical
--     structure here so Phase 107 is runnable standalone. Idempotent and a
--     no-op when Phase 106 already created it.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.catalogue_config (
    key        TEXT PRIMARY KEY,
    value      JSONB NOT NULL DEFAULT 'true'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.catalogue_config (key, value)
VALUES ('contributions_auto_publish', 'true'::jsonb)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.catalogue_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS catalogue_config_read ON public.catalogue_config;
CREATE POLICY catalogue_config_read
ON public.catalogue_config FOR SELECT
TO authenticated
USING (TRUE);

DROP POLICY IF EXISTS catalogue_config_admin_write ON public.catalogue_config;
CREATE POLICY catalogue_config_admin_write
ON public.catalogue_config FOR ALL
TO authenticated
USING (public.is_store_owner())
WITH CHECK (public.is_store_owner());

-- ----------------------------------------------------------------------------
-- 1. STORE BUSINESS LOCATION — add country / country_code / district
--    (Phase 85 already provides city, state, pincode, latitude, longitude.)
-- ----------------------------------------------------------------------------
ALTER TABLE public.stores
    ADD COLUMN IF NOT EXISTS country      VARCHAR(100) DEFAULT 'India',
    ADD COLUMN IF NOT EXISTS country_code VARCHAR(3)   DEFAULT 'IN',
    ADD COLUMN IF NOT EXISTS district     VARCHAR(100);

-- Safe backfill (never overwrites existing non-null values)
UPDATE public.stores SET country = 'India' WHERE country IS NULL;
UPDATE public.stores SET country_code = 'IN' WHERE country_code IS NULL;

-- Geographic metadata index for fast region filtering
CREATE INDEX IF NOT EXISTS idx_stores_geo
    ON public.stores (country_code, state, district, city);

-- ----------------------------------------------------------------------------
-- 2. CATALOGUE PRODUCT — extra shared metadata columns (incremental)
--    Contribution location is NOT stored here (it lives in catalogue_contributions
--    so it stays separate from manufacturing country / intended market).
-- ----------------------------------------------------------------------------
ALTER TABLE public.catalogue_products
    ADD COLUMN IF NOT EXISTS barcode_type      TEXT,
    ADD COLUMN IF NOT EXISTS subcategory       TEXT,
    ADD COLUMN IF NOT EXISTS pack_size         TEXT,
    ADD COLUMN IF NOT EXISTS unit              TEXT,
    ADD COLUMN IF NOT EXISTS country_of_origin VARCHAR(100),
    ADD COLUMN IF NOT EXISTS market_scope      VARCHAR(40) DEFAULT 'domestic';

-- ----------------------------------------------------------------------------
-- 3. AUTHORIZATION HELPER (self-sufficient — identical to Phase 104/105/106)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_resolve_authorized_store(p_store_id UUID DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_own      UUID := public.current_user_store_id();
    v_is_super BOOLEAN := public.is_super_admin();
BEGIN
    -- Explicit store target is allowed ONLY for super admins.
    IF v_is_super AND p_store_id IS NOT NULL THEN
        RETURN p_store_id;
    END IF;

    -- Every other caller must belong to a store (reject missing context).
    IF v_own IS NULL THEN
        RAISE EXCEPTION 'No authorized store context for current user'
            USING ERRCODE = '42501';
    END IF;

    -- Reject any attempt to query a store the caller does not belong to.
    IF p_store_id IS NOT NULL AND p_store_id <> v_own THEN
        RAISE EXCEPTION 'Unauthorized cross-tenant store access'
            USING ERRCODE = '42501';
    END IF;

    RETURN v_own;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_resolve_authorized_store(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_resolve_authorized_store(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. BARCODE PUBLISHABILITY — GS1 format + check digit validation
--    Rejects store-generated internal SKUs and variable-weight local barcodes.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_is_publishable_barcode(p_barcode TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_code  TEXT := UPPER(TRIM(COALESCE(p_barcode, '')));
    v_len   INT;
    v_sum   INT := 0;
    v_i     INT;
    v_digit INT;
    v_check INT;
    v_dist  INT;
BEGIN
    IF v_code = '' THEN
        RETURN FALSE;
    END IF;

    v_len := LENGTH(v_code);

    -- ---- Numeric GS1 barcodes: EAN-8 / UPC-12 / EAN-13 / GTIN-14 ----
    IF v_code ~ '^[0-9]+$' THEN
        IF v_len NOT IN (8, 12, 13, 14) THEN
            RETURN FALSE;
        END IF;
        -- GS1 Restricted Distribution (prefix '2'), variable-weight & store
        -- internal / local prefixes must NEVER be published globally.
        IF v_code LIKE '2%' OR v_code LIKE '02%' OR v_code LIKE '20%' OR v_code LIKE '22%' THEN
            RETURN FALSE;
        END IF;

        -- GS1 Modulo-10 check digit: weight 3 for the digit adjacent to the check
        -- digit, alternating 3/1 leftwards (works for EAN-8/12/13/GTIN-14).
        FOR v_i IN 1 .. (v_len - 1) LOOP
            v_digit := SUBSTRING(v_code FROM v_i FOR 1)::INT;
            v_dist  := v_len - v_i;             -- distance from the check digit
            v_sum   := v_sum + (CASE WHEN v_dist % 2 = 1 THEN v_digit * 3 ELSE v_digit * 1 END);
        END LOOP;

        v_check := (10 - (v_sum % 10)) % 10;
        RETURN v_check = SUBSTRING(v_code FROM v_len FOR 1)::INT;
    END IF;

    -- ---- Alphanumeric manufacturer codes (CODE-128) ----
    -- Allowed only when they do not look like a store-internal SKU.
    IF v_code ~ '^[A-Z0-9\-_]{6,32}$' THEN
        IF v_code ~ '^(INT|STORE|LOCAL|SKU|POS|TEMP|TEST)[-_]?[0-9]+$' THEN
            RETURN FALSE;
        END IF;
        RETURN TRUE;
    END IF;

    RETURN FALSE;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. CONTRIBUTION LOCATIONS — one row per (catalogue_product, store)
--    Reuses the SAME catalogue_product_id; extra locations are recorded here.
--    Stores contributor PIN internally for tracking but it is NEVER exposed
--    directly (only via aggregated SECURITY DEFINER RPCs). No owner identity.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.catalogue_contributions (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    catalogue_product_id UUID NOT NULL REFERENCES public.catalogue_products(id) ON DELETE CASCADE,
    store_id             UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    country              VARCHAR(100),
    country_code         VARCHAR(3),
    state                VARCHAR(100),
    district             VARCHAR(100),
    city                 VARCHAR(100),
    pincode              VARCHAR(15),   -- internal tracking only, never exposed
    contribution_count   INTEGER NOT NULL DEFAULT 1,
    first_seen_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT catalogue_contributions_product_store_key
        UNIQUE (catalogue_product_id, store_id)
);

CREATE INDEX IF NOT EXISTS idx_catalogue_contributions_product
    ON public.catalogue_contributions (catalogue_product_id);
CREATE INDEX IF NOT EXISTS idx_catalogue_contributions_store
    ON public.catalogue_contributions (store_id);
CREATE INDEX IF NOT EXISTS idx_catalogue_contributions_geo
    ON public.catalogue_contributions (country_code, state, district, city);

-- ----------------------------------------------------------------------------
-- 6. CONFLICTS — barcode seen with conflicting product info -> moderation
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.catalogue_conflicts (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    catalogue_product_id    UUID REFERENCES public.catalogue_products(id) ON DELETE CASCADE,
    barcode_value           TEXT,
    conflicting_product_name TEXT,
    existing_product_name   TEXT,
    reported_by_store       UUID REFERENCES public.stores(id) ON DELETE SET NULL,
    submitted_by            UUID REFERENCES auth.users(id),
    status                  TEXT NOT NULL DEFAULT 'pending'
                            CHECK (status IN ('pending', 'resolved', 'dismissed')),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catalogue_conflicts_status
    ON public.catalogue_conflicts (status);
CREATE INDEX IF NOT EXISTS idx_catalogue_conflicts_barcode
    ON public.catalogue_conflicts (barcode_value);

-- ----------------------------------------------------------------------------
-- 7. INCORRECT PRODUCT REPORTS ("Report Incorrect Product")
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.catalogue_reports (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    catalogue_product_id UUID REFERENCES public.catalogue_products(id) ON DELETE CASCADE,
    barcode_value        TEXT,
    reason               TEXT,
    details              TEXT,
    reported_by_store    UUID REFERENCES public.stores(id) ON DELETE SET NULL,
    submitted_by         UUID REFERENCES auth.users(id),
    status               TEXT NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending', 'reviewed', 'dismissed')),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catalogue_reports_status
    ON public.catalogue_reports (status);

-- ----------------------------------------------------------------------------
-- 8. RLS — contribution / conflict / report tables are NOT readable directly
--    by regular authenticated users (they contain store_id + contributor PIN).
--    Only super admins may read them; everyone else reads aggregated, non-
--    identifying data through the SECURITY DEFINER RPCs below.
-- ----------------------------------------------------------------------------
ALTER TABLE public.catalogue_contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalogue_conflicts     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalogue_reports       ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS catalogue_contributions_admin_all ON public.catalogue_contributions;
CREATE POLICY catalogue_contributions_admin_all
ON public.catalogue_contributions FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS catalogue_conflicts_admin_all ON public.catalogue_conflicts;
CREATE POLICY catalogue_conflicts_admin_all
ON public.catalogue_conflicts FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS catalogue_reports_admin_all ON public.catalogue_reports;
CREATE POLICY catalogue_reports_admin_all
ON public.catalogue_reports FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 9. AUTO-PUBLISH CONFIG — preserve Phase 106, add rate-limit + enrich defaults
-- ----------------------------------------------------------------------------
INSERT INTO public.catalogue_config (key, value)
VALUES ('contributions_auto_publish', 'true'::jsonb)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.catalogue_config (key, value)
VALUES ('contribution_rate_limit_per_hour', '60'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 10. CONTRIBUTION RPC — record the caller store's location for a catalogue
--     product (server-side location, duplicate-safe, conflict-aware).
--     Reuses the SAME catalogue_product_id (never creates duplicates).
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
    v_store        UUID;
    v_barcode      TEXT;
    v_cp_id        UUID;
    v_status       TEXT;
    v_catalog_name TEXT;
    v_local_name   TEXT;
    v_country      TEXT;
    v_country_code TEXT;
    v_state        TEXT;
    v_district     TEXT;
    v_city         TEXT;
    v_pincode      TEXT;
    v_limit        INT;
    v_recent       INT;
    v_count        INT;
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

    -- 10.6 SERVER-SIDE store location (never trusts client-supplied location)
    SELECT s.country, s.country_code, s.state, s.district, s.city, s.pincode
      INTO v_country, v_country_code, v_state, v_district, v_city, v_pincode
    FROM public.stores s
    WHERE s.id = v_store;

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
        'region_scope',        'own_region',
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
-- 11. LOCATION-AWARE GLOBAL SEARCH (server-side pagination)
--     Priority: own store(1) -> same city/district(2) -> same state(3)
--               -> same country(4) -> other global(5).
--     Business data (price/stock) is neutralised for catalogue rows.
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

    -- PRIORITY 2..5: global shared catalogue with location-aware ranking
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
                     THEN 2
                WHEN v_state IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(cc.state) = lower(v_state))
                     THEN 3
                WHEN v_country_code IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(COALESCE(cc.country_code, '')) = lower(v_country_code))
                     THEN 4
                ELSE 5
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
                 THEN 2
            WHEN v_state IS NOT NULL AND EXISTS (
                    SELECT 1 FROM public.catalogue_contributions cc
                    WHERE cc.catalogue_product_id = cp.id
                      AND lower(cc.state) = lower(v_state))
                 THEN 3
            WHEN v_country_code IS NOT NULL AND EXISTS (
                    SELECT 1 FROM public.catalogue_contributions cc
                    WHERE cc.catalogue_product_id = cp.id
                      AND lower(COALESCE(cc.country_code, '')) = lower(v_country_code))
                 THEN 4
            ELSE 5
        END),
        cp.product_name
    LIMIT v_limit OFFSET v_offset;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 12. REGION SUMMARY — non-identifying regional availability for a product
--     (aggregated by place; NO store ids, NO PIN, NO owner identity).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_catalogue_region_summary(
    p_catalogue_product_id UUID,
    p_store_id             UUID DEFAULT NULL
)
RETURNS TABLE (
    country TEXT, state TEXT, district TEXT, city TEXT,
    store_count BIGINT, first_seen TIMESTAMPTZ, last_seen TIMESTAMPTZ, is_your_region BOOLEAN
) AS $$
DECLARE
    v_store        UUID;
    v_city         TEXT;
    v_district     TEXT;
    v_state        TEXT;
    v_country_code TEXT;
BEGIN
    v_store := public.fn_resolve_authorized_store(p_store_id);

    SELECT s.city, s.district, s.state, s.country_code
      INTO v_city, v_district, v_state, v_country_code
    FROM public.stores s WHERE s.id = v_store;

    RETURN QUERY
    SELECT COALESCE(cc.country, 'Unknown')::TEXT,
           COALESCE(cc.state, '')::TEXT,
           COALESCE(cc.district, '')::TEXT,
           COALESCE(cc.city, '')::TEXT,
           COUNT(DISTINCT cc.store_id)::BIGINT,
           MIN(cc.first_seen_at),
           MAX(cc.last_seen_at),
           (
               (v_city IS NOT NULL AND lower(cc.city) = lower(v_city))
               OR (v_district IS NOT NULL AND lower(cc.district) = lower(v_district))
               OR (v_state IS NOT NULL AND lower(cc.state) = lower(v_state))
           )
    FROM public.catalogue_contributions cc
    WHERE cc.catalogue_product_id = p_catalogue_product_id
    GROUP BY COALESCE(cc.country, 'Unknown'), COALESCE(cc.state, ''), COALESCE(cc.district, ''), COALESCE(cc.city, '')
    ORDER BY is_your_region DESC, store_count DESC
    LIMIT 50;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 13. REPORT INCORRECT PRODUCT ("Report Incorrect Product")
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_report_incorrect_product(
    p_catalogue_product_id UUID DEFAULT NULL,
    p_barcode              TEXT DEFAULT NULL,
    p_reason               TEXT DEFAULT NULL,
    p_details              TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store UUID;
    v_id    UUID;
BEGIN
    v_store := public.fn_resolve_authorized_store(NULL);

    INSERT INTO public.catalogue_reports (
        catalogue_product_id, barcode_value, reason, details, reported_by_store, submitted_by
    ) VALUES (
        p_catalogue_product_id, NULLIF(TRIM(p_barcode), ''), NULLIF(TRIM(p_reason), ''),
        NULLIF(TRIM(p_details), ''), v_store, auth.uid()
    )
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 14. SUPER ADMIN — regional contribution analytics (country/state/district/city)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_catalogue_admin_region_stats(
    p_scope    TEXT,
    p_store_id UUID DEFAULT NULL
)
RETURNS TABLE (region TEXT, contributions BIGINT, products BIGINT, stores BIGINT) AS $$
BEGIN
    IF NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Super admin privileges required' USING ERRCODE = '42501';
    END IF;

    IF p_scope = 'country' THEN
        RETURN QUERY
        SELECT COALESCE(cc.country, 'Unknown')::TEXT, COUNT(*)::BIGINT,
               COUNT(DISTINCT cc.catalogue_product_id)::BIGINT, COUNT(DISTINCT cc.store_id)::BIGINT
        FROM public.catalogue_contributions cc GROUP BY 1 ORDER BY 2 DESC;
    ELSIF p_scope = 'state' THEN
        RETURN QUERY
        SELECT COALESCE(cc.state, 'Unknown')::TEXT, COUNT(*)::BIGINT,
               COUNT(DISTINCT cc.catalogue_product_id)::BIGINT, COUNT(DISTINCT cc.store_id)::BIGINT
        FROM public.catalogue_contributions cc GROUP BY 1 ORDER BY 2 DESC;
    ELSIF p_scope = 'district' THEN
        RETURN QUERY
        SELECT COALESCE(cc.district, 'Unknown')::TEXT, COUNT(*)::BIGINT,
               COUNT(DISTINCT cc.catalogue_product_id)::BIGINT, COUNT(DISTINCT cc.store_id)::BIGINT
        FROM public.catalogue_contributions cc GROUP BY 1 ORDER BY 2 DESC;
    ELSIF p_scope = 'city' THEN
        RETURN QUERY
        SELECT COALESCE(cc.city, 'Unknown')::TEXT, COUNT(*)::BIGINT,
               COUNT(DISTINCT cc.catalogue_product_id)::BIGINT, COUNT(DISTINCT cc.store_id)::BIGINT
        FROM public.catalogue_contributions cc GROUP BY 1 ORDER BY 2 DESC;
    ELSE
        RAISE EXCEPTION 'Invalid scope. Use country|state|district|city' USING ERRCODE = '22023';
    END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 15. SUPER ADMIN — duplicate barcode detection
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_catalogue_detect_duplicate_barcodes()
RETURNS TABLE (barcode_value TEXT, store_count BIGINT, catalogue_product_count BIGINT) AS $$
BEGIN
    IF NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Super admin privileges required' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT p.barcode::TEXT,
           COUNT(DISTINCT p.store_id)::BIGINT,
           COUNT(DISTINCT p.catalogue_product_id)::BIGINT
    FROM public.products p
    WHERE p.barcode IS NOT NULL
      AND p.catalogue_product_id IS NOT NULL
    GROUP BY p.barcode
    HAVING COUNT(DISTINCT p.catalogue_product_id) > 1
    ORDER BY 3 DESC, 1;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 16. SUPER ADMIN — pending conflicts & incorrect-product reports
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_catalogue_pending_conflicts()
RETURNS TABLE (
    id UUID, barcode_value TEXT, conflicting_product_name TEXT,
    existing_product_name TEXT, status TEXT, created_at TIMESTAMPTZ
) AS $$
BEGIN
    IF NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Super admin privileges required' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT c.id, c.barcode_value::TEXT, c.conflicting_product_name::TEXT,
           c.existing_product_name::TEXT, c.status::TEXT, c.created_at
    FROM public.catalogue_conflicts c
    WHERE c.status = 'pending'
    ORDER BY c.created_at DESC
    LIMIT 500;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.fn_catalogue_pending_reports()
RETURNS TABLE (
    id UUID, barcode_value TEXT, reason TEXT, details TEXT,
    status TEXT, created_at TIMESTAMPTZ
) AS $$
BEGIN
    IF NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Super admin privileges required' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT r.id, r.barcode_value::TEXT, r.reason::TEXT, r.details::TEXT, r.status::TEXT, r.created_at
    FROM public.catalogue_reports r
    WHERE r.status = 'pending'
    ORDER BY r.created_at DESC
    LIMIT 500;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 17. PERMISSIONS — authenticated ONLY (revoke PUBLIC / anon)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_is_publishable_barcode(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_record_catalogue_contribution(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_search_global_products_v2(TEXT, UUID, INT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_catalogue_region_summary(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_report_incorrect_product(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_catalogue_admin_region_stats(TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_catalogue_detect_duplicate_barcodes() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_catalogue_pending_conflicts() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_catalogue_pending_reports() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_is_publishable_barcode(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_record_catalogue_contribution(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_search_global_products_v2(TEXT, UUID, INT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_catalogue_region_summary(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_report_incorrect_product(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_catalogue_admin_region_stats(TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_catalogue_detect_duplicate_barcodes() TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_catalogue_pending_conflicts() TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_catalogue_pending_reports() TO authenticated;

COMMIT;

-- ============================================================================
-- VERIFICATION (run manually after COMMIT)
-- ============================================================================
-- 1) New store location columns:
--    SELECT column_name, data_type FROM information_schema.columns
--    WHERE table_name = 'stores' AND column_name IN ('country','country_code','district');
--
-- 2) New tables:
--    SELECT to_regclass('public.catalogue_contributions'),
--           to_regclass('public.catalogue_conflicts'),
--           to_regclass('public.catalogue_reports');
--
-- 3) New RPCs:
--    SELECT proname, pg_get_function_identity_arguments(oid) FROM pg_proc
--    WHERE proname IN ('fn_record_catalogue_contribution','fn_search_global_products_v2',
--                      'fn_catalogue_region_summary','fn_report_incorrect_product',
--                      'fn_is_publishable_barcode','fn_catalogue_admin_region_stats',
--                      'fn_catalogue_detect_duplicate_barcodes');
--
-- 4) Barcode validation smoke test:
--    SELECT public.fn_is_publishable_barcode('4006381333931');  -- valid EAN-13 -> true
--    SELECT public.fn_is_publishable_barcode('2000000000017');  -- prefix 2 -> false
--    SELECT public.fn_is_publishable_barcode('123');            -- bad length -> false
--
-- 5) Record a contribution (after Phase 106 published a product):
--    SELECT public.fn_record_catalogue_contribution(p_barcode => '4006381333931');
--    -- Expect: {"recorded":true,"region_scope":"own_region","contribution_count":N,...}
--
-- 6) Location-aware search (own store + regional ranking):
--    SELECT product_name, source, region_scope, match_rank
--    FROM public.fn_search_global_products_v2(p_query => 'milk', p_limit => 20, p_offset => 0);
--
-- 7) Region summary (non-identifying — no store ids / PIN exposed):
--    SELECT * FROM public.fn_catalogue_region_summary('<catalogue_product_uuid>');
--
-- 8) Super admin analytics (run as super admin):
--    SELECT * FROM public.fn_catalogue_admin_region_stats('state');
--    SELECT * FROM public.fn_catalogue_detect_duplicate_barcodes();
--
-- 9) Auto-publish config preserved (Phase 106):
--    SELECT * FROM public.catalogue_config WHERE key IN
--        ('contributions_auto_publish','contribution_rate_limit_per_hour');
-- ============================================================================
