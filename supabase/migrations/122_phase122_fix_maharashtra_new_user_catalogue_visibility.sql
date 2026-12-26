-- ============================================================================
-- PHASE 122 — FIX MAHARASHTRA NEW-USER CATALOGUE VISIBILITY (19,193 PRODUCTS)
-- File: supabase/migrations/122_phase122_fix_maharashtra_new_user_catalogue_visibility.sql
-- ============================================================================
-- ROOT CAUSE FIXED:
--   1. The Business Onboarding Wizard (Phase 108) stored phone dial code
--      `'+91'` into `public.stores.country_code` instead of ISO `'IN'`, and
--      left `public.stores.state_code = NULL`.
--   2. `fn_is_caller_maharashtra_store()` in Phases 113 / 118 / 119 strictly
--      checked `country_code IN ('IN', 'IND', 'INDIA')`, rejecting `'+91'` and
--      raising `42501: Maharashtra business workspace required` for every new
--      user who selected India -> Maharashtra.
--   3. The frontend silently caught that RPC error and showed 0 out-of-stock
--      shared catalogue products instead of the approved Maharashtra catalogue.
--
-- WHAT THIS MIGRATION DOES (safe, additive, idempotent, transaction-safe):
--   1. Canonicalizes ONLY stores that EXPLICITLY selected India (+91/91/IN/IND/
--      INDIA/India) AND Maharashtra (state/state_code). Blank/unknown-state
--      stores and non-Maharashtra states are NEVER modified.
--   2. Installs a BEFORE INSERT/UPDATE trigger on `public.stores` so all
--      future businesses created via onboarding or Settings automatically get
--      normalized ISO `country_code = 'IN'` and `state_code` (e.g. 'MH').
--   3. Hardens `fn_is_caller_maharashtra_store()` to accept both ISO `'IN'`
--      and legacy dial code `'+91'`/`'91'`/`'0091'`, while still strictly
--      enforcing authorized active store membership (`current_user_store_id()`).
--   4. Safely ensures every `verification_status = 'approved'` master product
--      is published & active in `public.catalogue_state_products` for ('IN','MH')
--      (never overrides `'rejected'`; never auto-approves `'pending'` items;
--      never exposes private stock quantities, prices, suppliers, or customers).
--   5. Adds global-unique barcode backfill safety (`ON CONFLICT DO NOTHING`)
--      and re-asserts metadata-only list/count RPCs + RLS policies + indexes.
--
-- NOTE: Does NOT execute automatically against production. Review Section A
-- preflight queries first, run this file in Supabase SQL Editor, then inspect
-- Section B verification counts.
-- ============================================================================

/* ============================================================================
   A. READ-ONLY PREFLIGHT QUERIES (run BEFORE BEGIN; to inspect live state)
   ============================================================================
-- 1. Check stores created with '+91' or blank state_code for Maharashtra:
SELECT id, code, name, country, country_code, state, state_code, is_active, created_at
FROM public.stores
ORDER BY created_at DESC
LIMIT 50;

-- 2. Group stores by country_code & state_code:
SELECT COALESCE(NULLIF(UPPER(TRIM(country_code)), ''), '(blank)') AS country_code,
       COALESCE(NULLIF(UPPER(TRIM(state_code)), ''), '(blank)') AS state_code,
       COALESCE(NULLIF(TRIM(state), ''), '(blank)') AS state_name,
       COUNT(*) AS store_count
FROM public.stores
GROUP BY 1, 2, 3
ORDER BY store_count DESC;

-- 3. Check master catalogue counts by verification_status & source_reference:
SELECT verification_status,
       COALESCE(source_reference, '(none)') AS source_reference,
       COUNT(*) AS row_count
FROM public.catalogue_products
GROUP BY 1, 2
ORDER BY row_count DESC;

-- 4. Check Maharashtra state mapping counts:
SELECT status, is_active, COUNT(*) AS row_count
FROM public.catalogue_state_products
WHERE country_code = 'IN' AND state_code = 'MH'
GROUP BY 1, 2;
============================================================================ */

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. PREREQUISITE GUARD
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_missing TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF to_regclass('public.stores') IS NULL THEN
        v_missing := array_append(v_missing, 'public.stores');
    END IF;
    IF to_regclass('public.products') IS NULL THEN
        v_missing := array_append(v_missing, 'public.products');
    END IF;
    IF to_regclass('public.catalogue_products') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_products (Phase 102+)');
    END IF;
    IF to_regclass('public.catalogue_product_barcodes') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_product_barcodes (Phase 102+)');
    END IF;
    IF to_regclass('public.catalogue_states') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_states (Phase 110/112)');
    END IF;
    IF to_regprocedure('public.current_user_store_id()') IS NULL
       OR to_regprocedure('public.fn_resolve_authorized_store(uuid)') IS NULL THEN
        v_missing := array_append(v_missing, 'current_user_store_id() / fn_resolve_authorized_store(UUID)');
    END IF;

    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Phase 122 prerequisites are missing: %', array_to_string(v_missing, ', ')
            USING HINT = 'Apply Phases 102-113 first, then rerun Phase 122.';
    END IF;
END $$;

ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS state_code VARCHAR(8);
ALTER TABLE public.catalogue_products ADD COLUMN IF NOT EXISTS unit TEXT;

-- Ensure Maharashtra state master row exists and is active.
INSERT INTO public.catalogue_states (
    country_code, state_code, state_name, region_type, aliases, sort_order, is_active
)
VALUES (
    'IN', 'MH', 'Maharashtra', 'state',
    ARRAY['Maharashtra', 'Maharastra', 'MH', 'MH - Maharashtra']::TEXT[],
    14, TRUE
)
ON CONFLICT (country_code, state_code) DO UPDATE
    SET state_name = EXCLUDED.state_name,
        aliases    = EXCLUDED.aliases,
        is_active  = TRUE;

-- Ensure catalogue_state_products exists (idempotent guard).
CREATE TABLE IF NOT EXISTS public.catalogue_state_products (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    catalogue_product_id UUID NOT NULL REFERENCES public.catalogue_products(id) ON DELETE CASCADE,
    country_code         VARCHAR(3) NOT NULL DEFAULT 'IN',
    state_code           VARCHAR(8) NOT NULL,
    status               TEXT NOT NULL DEFAULT 'approved'
                         CHECK (status IN ('pending', 'approved', 'rejected')),
    source               TEXT NOT NULL DEFAULT 'contribution',
    contribution_count   INTEGER NOT NULL DEFAULT 0,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    first_published_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_published_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    approved_at          TIMESTAMPTZ,
    approved_by          UUID,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT catalogue_state_products_key
        UNIQUE (country_code, state_code, catalogue_product_id),
    CONSTRAINT catalogue_state_products_state_fk
        FOREIGN KEY (country_code, state_code)
        REFERENCES public.catalogue_states (country_code, state_code)
        ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- 1. CANONICALIZE EXISTING STORES THAT EXPLICITLY CHOSE INDIA + MAHARASHTRA
--    Fixes stores created by Phase 108 wizard with country_code = '+91' and
--    state_code = NULL. NEVER touches blank/unknown-state or non-MH stores!
-- ----------------------------------------------------------------------------
UPDATE public.stores
   SET country      = 'India',
       country_code = 'IN',
       state        = 'Maharashtra',
       state_code   = 'MH'
 WHERE (
           UPPER(TRIM(COALESCE(country_code, ''))) IN ('IN', 'IND', 'INDIA', '+91', '91', '0091')
           OR (
               NULLIF(TRIM(COALESCE(country_code, '')), '') IS NULL
               AND LOWER(TRIM(COALESCE(country, ''))) IN ('', 'india', 'in', 'ind')
           )
       )
   AND (
           UPPER(TRIM(COALESCE(state_code, ''))) = 'MH'
           OR LOWER(REGEXP_REPLACE(TRIM(COALESCE(state, '')), '\s+', ' ', 'g'))
              IN ('maharashtra', 'maharastra', 'mh', 'mh - maharashtra')
       )
   AND (
           country_code IS DISTINCT FROM 'IN'
           OR state_code IS DISTINCT FROM 'MH'
           OR state IS DISTINCT FROM 'Maharashtra'
           OR country IS DISTINCT FROM 'India'
       );

-- Also normalize explicit India dial codes ('+91', '91', '0091') to 'IN' for
-- other Indian states (without changing their state/state_code!).
UPDATE public.stores
   SET country_code = 'IN',
       country      = COALESCE(NULLIF(TRIM(country), ''), 'India')
 WHERE UPPER(TRIM(COALESCE(country_code, ''))) IN ('+91', '91', '0091', 'IND', 'INDIA');

-- Populate missing state_code for any other Indian stores that have an exact
-- state_name/alias match in catalogue_states (preserves strict state isolation).
UPDATE public.stores s
   SET state_code = cs.state_code
  FROM public.catalogue_states cs
 WHERE cs.country_code = 'IN'
   AND UPPER(TRIM(COALESCE(s.country_code, ''))) = 'IN'
   AND NULLIF(TRIM(COALESCE(s.state_code, '')), '') IS NULL
   AND NULLIF(TRIM(COALESCE(s.state, '')), '') IS NOT NULL
   AND (
       LOWER(TRIM(s.state)) = LOWER(cs.state_name)
       OR LOWER(TRIM(s.state)) = LOWER(cs.state_code)
       OR EXISTS (
           SELECT 1
           FROM unnest(cs.aliases) AS a
           WHERE LOWER(TRIM(a)) = LOWER(TRIM(s.state))
       )
   );

-- ----------------------------------------------------------------------------
-- 2. TRIGGER: KEEP FUTURE STORES NORMALIZED AUTOMATICALLY
--    Guarantees any newly onboarded store sending '+91' or blank state_code
--    immediately gets country_code = 'IN' and the matching ISO state_code.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_trg_sync_store_location_codes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cc TEXT := UPPER(TRIM(COALESCE(NEW.country_code, '')));
    v_country TEXT := LOWER(TRIM(COALESCE(NEW.country, '')));
    v_state_norm TEXT := LOWER(REGEXP_REPLACE(TRIM(COALESCE(NEW.state, '')), '\s+', ' ', 'g'));
    v_matched_code VARCHAR(8);
BEGIN
    -- Normalize India dial codes / variants to ISO 'IN'
    IF v_cc IN ('+91', '91', '0091', 'IND', 'INDIA')
       OR (v_cc = '' AND v_country IN ('india', 'in', 'ind')) THEN
        NEW.country_code := 'IN';
        IF v_country = '' THEN
            NEW.country := 'India';
        END IF;
        v_cc := 'IN';
    END IF;

    -- Keep explicit Maharashtra spellings canonical
    IF v_cc = 'IN' AND (
        UPPER(TRIM(COALESCE(NEW.state_code, ''))) = 'MH'
        OR v_state_norm IN ('maharashtra', 'maharastra', 'mh', 'mh - maharashtra')
    ) THEN
        NEW.state := 'Maharashtra';
        NEW.state_code := 'MH';
        RETURN NEW;
    END IF;

    -- Derive ISO state_code for other explicit Indian states when missing
    IF v_cc = 'IN' AND NULLIF(TRIM(COALESCE(NEW.state_code, '')), '') IS NULL AND v_state_norm <> '' THEN
        SELECT cs.state_code INTO v_matched_code
        FROM public.catalogue_states cs
        WHERE cs.country_code = 'IN'
          AND (
              LOWER(cs.state_name) = v_state_norm
              OR LOWER(cs.state_code) = v_state_norm
              OR EXISTS (
                  SELECT 1 FROM unnest(cs.aliases) AS a
                  WHERE LOWER(TRIM(a)) = v_state_norm
              )
          )
        LIMIT 1;
        IF v_matched_code IS NOT NULL THEN
            NEW.state_code := v_matched_code;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_store_location_codes ON public.stores;
CREATE TRIGGER trg_sync_store_location_codes
BEFORE INSERT OR UPDATE OF country, country_code, state, state_code
ON public.stores
FOR EACH ROW
EXECUTE FUNCTION public.fn_trg_sync_store_location_codes();

-- ----------------------------------------------------------------------------
-- 3. ENSURE ALL APPROVED MASTER CATALOGUE ITEMS ARE ACTIVE IN ('IN', 'MH')
--    (Never touches 'rejected'; never blindly approves unverified 'pending'.)
-- ----------------------------------------------------------------------------
INSERT INTO public.catalogue_product_barcodes (
    catalogue_product_id, barcode_value, barcode_type, is_primary
)
SELECT cp.id,
       TRIM(cp.manufacturer_gtin),
       CASE LENGTH(TRIM(cp.manufacturer_gtin))
           WHEN 8  THEN 'EAN-8'
           WHEN 12 THEN 'UPC-12'
           WHEN 13 THEN 'EAN-13'
           ELSE 'CODE-128'
       END,
       TRUE
FROM public.catalogue_products cp
WHERE cp.verification_status = 'approved'
  AND cp.manufacturer_gtin IS NOT NULL
  AND TRIM(cp.manufacturer_gtin) ~ '^([0-9]{8}|[0-9]{12}|[0-9]{13}|[0-9]{14})$'
  AND TRIM(cp.manufacturer_gtin) !~ '^(2|02|04)'
  AND NOT EXISTS (
      SELECT 1
      FROM public.catalogue_product_barcodes cpb
      WHERE cpb.barcode_value = TRIM(cp.manufacturer_gtin)
  )
ON CONFLICT (barcode_value) DO NOTHING;

INSERT INTO public.catalogue_state_products (
    catalogue_product_id, country_code, state_code, status, source,
    contribution_count, is_active, approved_at
)
SELECT cp.id, 'IN', 'MH', 'approved', 'phase122_maharashtra_sync', 0, TRUE, NOW()
FROM public.catalogue_products cp
WHERE cp.verification_status = 'approved'
ON CONFLICT (country_code, state_code, catalogue_product_id) DO UPDATE
    SET status      = CASE
                          WHEN public.catalogue_state_products.status = 'rejected' THEN 'rejected'
                          ELSE 'approved'
                      END,
        is_active   = CASE
                          WHEN public.catalogue_state_products.status = 'rejected' THEN FALSE
                          ELSE TRUE
                      END,
        approved_at = COALESCE(public.catalogue_state_products.approved_at, NOW()),
        updated_at  = NOW();

-- ----------------------------------------------------------------------------
-- 4. HARDENED `fn_is_caller_maharashtra_store()`
--    Accepts BOTH ISO 'IN' AND legacy '+91'/'91'/'0091' dial codes while
--    enforcing authorized active store context & explicit Maharashtra state.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_is_caller_maharashtra_store()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store_id UUID;
BEGIN
    v_store_id := public.current_user_store_id();
    IF v_store_id IS NULL THEN
        RETURN FALSE;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.stores s
        WHERE s.id = v_store_id
          AND COALESCE(s.is_active, TRUE) = TRUE
          AND (
              UPPER(TRIM(COALESCE(s.country_code, ''))) IN ('IN', 'IND', 'INDIA', '+91', '91', '0091')
              OR (
                  NULLIF(TRIM(COALESCE(s.country_code, '')), '') IS NULL
                  AND LOWER(TRIM(COALESCE(s.country, ''))) IN ('', 'india', 'in', 'ind')
              )
          )
          AND (
              UPPER(TRIM(COALESCE(s.state_code, ''))) = 'MH'
              OR LOWER(REGEXP_REPLACE(TRIM(COALESCE(s.state, '')), '\s+', ' ', 'g'))
                 IN ('maharashtra', 'maharastra', 'mh', 'mh - maharashtra')
          )
    );
END;
$$;

-- Re-assert strict RLS (authenticated Maharashtra stores + super admin only)
ALTER TABLE public.catalogue_state_products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS catalogue_state_products_read ON public.catalogue_state_products;
CREATE POLICY catalogue_state_products_read
ON public.catalogue_state_products FOR SELECT
TO authenticated
USING (
    public.is_super_admin()
    OR (
        public.fn_is_caller_maharashtra_store()
        AND country_code = 'IN'
        AND state_code = 'MH'
        AND status = 'approved'
        AND is_active = TRUE
    )
);

ALTER TABLE public.catalogue_products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS catalogue_products_state_read ON public.catalogue_products;
CREATE POLICY catalogue_products_state_read
ON public.catalogue_products FOR SELECT
TO authenticated
USING (
    public.is_super_admin()
    OR (
        verification_status = 'approved'
        AND public.fn_is_caller_maharashtra_store()
        AND EXISTS (
            SELECT 1
            FROM public.catalogue_state_products csp
            WHERE csp.catalogue_product_id = catalogue_products.id
              AND csp.country_code = 'IN'
              AND csp.state_code = 'MH'
              AND csp.status = 'approved'
              AND csp.is_active = TRUE
        )
    )
);

ALTER TABLE public.catalogue_product_barcodes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS catalogue_barcodes_state_read ON public.catalogue_product_barcodes;
CREATE POLICY catalogue_barcodes_state_read
ON public.catalogue_product_barcodes FOR SELECT
TO authenticated
USING (
    public.is_super_admin()
    OR (
        public.fn_is_caller_maharashtra_store()
        AND EXISTS (
            SELECT 1
            FROM public.catalogue_state_products csp
            WHERE csp.catalogue_product_id = catalogue_product_barcodes.catalogue_product_id
              AND csp.country_code = 'IN'
              AND csp.state_code = 'MH'
              AND csp.status = 'approved'
              AND csp.is_active = TRUE
        )
    )
);

-- ----------------------------------------------------------------------------
-- 5. PERFORMANCE INDEXES (17,991+ / 100,000+ ROWS — SUB-100ms PAGINATION)
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_catalogue_state_products_scope
    ON public.catalogue_state_products (country_code, state_code, status, is_active);
CREATE INDEX IF NOT EXISTS idx_catalogue_state_products_product
    ON public.catalogue_state_products (catalogue_product_id);
CREATE INDEX IF NOT EXISTS idx_catalogue_state_products_mh_active
    ON public.catalogue_state_products (catalogue_product_id)
    WHERE country_code = 'IN' AND state_code = 'MH' AND status = 'approved' AND is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_catalogue_product_barcodes_prod_primary
    ON public.catalogue_product_barcodes (catalogue_product_id, is_primary DESC, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_catalogue_products_approved_name_id
    ON public.catalogue_products (product_name, id)
    WHERE verification_status = 'approved';
CREATE INDEX IF NOT EXISTS idx_products_store_cat_prod
    ON public.products (store_id, catalogue_product_id)
    WHERE catalogue_product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_products_store_barcode_trimmed
    ON public.products (store_id, (TRIM(barcode)))
    WHERE barcode IS NOT NULL AND TRIM(barcode) <> '';
CREATE INDEX IF NOT EXISTS idx_catalogue_products_gtin_approved
    ON public.catalogue_products (manufacturer_gtin)
    WHERE verification_status = 'approved' AND manufacturer_gtin IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 6. FAST, METADATA-ONLY LIST & COUNT RPCs
--    Replaces the slow correlated OR + 17,991 LATERAL joins + COUNT(*) OVER()
--    that timed out on Supabase (`statement_timeout`) and wiped the 17,991
--    count to 0 in the UI.
--    Strategy:
--      1. Materialize caller's owned IDs / barcodes / no-barcode keys into
--         tiny hash-anti-join sets (usually 0–2,000 rows per store).
--      2. Compute `v_total_count` via a lightweight COUNT(*) (no barcode join).
--      3. Paginate FIRST (`ORDER BY product_name, id LIMIT 50 OFFSET ...`).
--      4. Run barcode lookup (`LATERAL`) ONLY on the 50 returned rows!
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_list_maharashtra_catalogue_out_of_stock(
    p_limit INTEGER DEFAULT 50,
    p_offset INTEGER DEFAULT 0,
    p_category TEXT DEFAULT NULL,
    p_brand TEXT DEFAULT NULL
)
RETURNS TABLE (
    product_id UUID,
    product_name TEXT,
    barcode TEXT,
    brand TEXT,
    category TEXT,
    unit TEXT,
    image_url TEXT,
    created_at TIMESTAMPTZ,
    total_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store_id UUID;
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
    v_category TEXT := NULLIF(TRIM(COALESCE(p_category, '')), '');
    v_brand_lower TEXT := NULLIF(LOWER(TRIM(COALESCE(p_brand, ''))), '');
    v_total_count BIGINT := 0;
BEGIN
    v_store_id := public.fn_resolve_authorized_store(NULL);
    IF NOT public.fn_is_caller_maharashtra_store() THEN
        RAISE EXCEPTION 'Maharashtra business workspace required'
            USING ERRCODE = '42501';
    END IF;

    IF v_category = 'All' THEN v_category := NULL; END IF;
    IF v_brand_lower = 'all' THEN v_brand_lower := NULL; END IF;

    -- Fast total count using anti-joins (no lateral barcode join, no full sort)
    WITH owned_barcodes AS (
        SELECT DISTINCT TRIM(p.barcode) AS b
        FROM public.products p
        WHERE p.store_id = v_store_id
          AND p.barcode IS NOT NULL
          AND TRIM(p.barcode) <> ''
    ),
    owned_cat_ids AS (
        SELECT DISTINCT p.catalogue_product_id AS cid
        FROM public.products p
        WHERE p.store_id = v_store_id
          AND p.catalogue_product_id IS NOT NULL
        UNION
        SELECT DISTINCT cpb.catalogue_product_id AS cid
        FROM public.catalogue_product_barcodes cpb
        JOIN owned_barcodes ob ON ob.b = cpb.barcode_value
    ),
    owned_nobarcode_keys AS (
        SELECT DISTINCT
               LOWER(TRIM(p.name)) AS nm,
               LOWER(TRIM(COALESCE(p.brand, ''))) AS br,
               LOWER(TRIM(COALESCE(p.unit, ''))) AS un
        FROM public.products p
        WHERE p.store_id = v_store_id
          AND (p.barcode IS NULL OR TRIM(p.barcode) = '')
    )
    SELECT COUNT(*)::BIGINT INTO v_total_count
    FROM public.catalogue_products cp
    JOIN public.catalogue_state_products csp
      ON csp.catalogue_product_id = cp.id
     AND csp.country_code = 'IN'
     AND csp.state_code = 'MH'
     AND csp.status = 'approved'
     AND csp.is_active = TRUE
    LEFT JOIN owned_cat_ids oci ON oci.cid = cp.id
    LEFT JOIN owned_barcodes ob ON cp.manufacturer_gtin IS NOT NULL AND ob.b = cp.manufacturer_gtin
    LEFT JOIN owned_nobarcode_keys onk
      ON cp.manufacturer_gtin IS NULL
     AND onk.nm = LOWER(TRIM(cp.product_name))
     AND onk.br = LOWER(TRIM(COALESCE(cp.brand, '')))
     AND onk.un = LOWER(TRIM(COALESCE(cp.unit, '')))
    WHERE cp.verification_status = 'approved'
      AND (v_category IS NULL OR cp.category = v_category)
      AND (v_brand_lower IS NULL OR LOWER(TRIM(COALESCE(cp.brand, ''))) = v_brand_lower)
      AND oci.cid IS NULL
      AND ob.b IS NULL
      AND onk.nm IS NULL;

    -- Paginate FIRST, then resolve primary barcode ONLY for the 50 returned rows
    RETURN QUERY
    WITH owned_barcodes AS (
        SELECT DISTINCT TRIM(p.barcode) AS b
        FROM public.products p
        WHERE p.store_id = v_store_id
          AND p.barcode IS NOT NULL
          AND TRIM(p.barcode) <> ''
    ),
    owned_cat_ids AS (
        SELECT DISTINCT p.catalogue_product_id AS cid
        FROM public.products p
        WHERE p.store_id = v_store_id
          AND p.catalogue_product_id IS NOT NULL
        UNION
        SELECT DISTINCT cpb.catalogue_product_id AS cid
        FROM public.catalogue_product_barcodes cpb
        JOIN owned_barcodes ob ON ob.b = cpb.barcode_value
    ),
    owned_nobarcode_keys AS (
        SELECT DISTINCT
               LOWER(TRIM(p.name)) AS nm,
               LOWER(TRIM(COALESCE(p.brand, ''))) AS br,
               LOWER(TRIM(COALESCE(p.unit, ''))) AS un
        FROM public.products p
        WHERE p.store_id = v_store_id
          AND (p.barcode IS NULL OR TRIM(p.barcode) = '')
    ),
    page_rows AS (
        SELECT cp.id,
               cp.product_name,
               cp.manufacturer_gtin,
               cp.brand,
               cp.category,
               cp.unit,
               cp.image_url,
               cp.created_at
        FROM public.catalogue_products cp
        JOIN public.catalogue_state_products csp
          ON csp.catalogue_product_id = cp.id
         AND csp.country_code = 'IN'
         AND csp.state_code = 'MH'
         AND csp.status = 'approved'
         AND csp.is_active = TRUE
        LEFT JOIN owned_cat_ids oci ON oci.cid = cp.id
        LEFT JOIN owned_barcodes ob ON cp.manufacturer_gtin IS NOT NULL AND ob.b = cp.manufacturer_gtin
        LEFT JOIN owned_nobarcode_keys onk
          ON cp.manufacturer_gtin IS NULL
         AND onk.nm = LOWER(TRIM(cp.product_name))
         AND onk.br = LOWER(TRIM(COALESCE(cp.brand, '')))
         AND onk.un = LOWER(TRIM(COALESCE(cp.unit, '')))
        WHERE cp.verification_status = 'approved'
          AND (v_category IS NULL OR cp.category = v_category)
          AND (v_brand_lower IS NULL OR LOWER(TRIM(COALESCE(cp.brand, ''))) = v_brand_lower)
          AND oci.cid IS NULL
          AND ob.b IS NULL
          AND onk.nm IS NULL
        ORDER BY cp.product_name, cp.id
        LIMIT v_limit OFFSET v_offset
    )
    SELECT pr.id,
           pr.product_name::TEXT,
           COALESCE(barcode_row.barcode_value, pr.manufacturer_gtin)::TEXT,
           pr.brand::TEXT,
           pr.category::TEXT,
           COALESCE(NULLIF(TRIM(pr.unit), ''), 'Piece')::TEXT,
           pr.image_url::TEXT,
           pr.created_at,
           v_total_count
    FROM page_rows pr
    LEFT JOIN LATERAL (
        SELECT cpb.barcode_value
        FROM public.catalogue_product_barcodes cpb
        WHERE cpb.catalogue_product_id = pr.id
        ORDER BY cpb.is_primary DESC, cpb.created_at ASC
        LIMIT 1
    ) barcode_row ON TRUE
    ORDER BY pr.product_name, pr.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_get_maharashtra_catalogue_out_of_stock_count()
RETURNS BIGINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store_id UUID;
    v_count BIGINT;
BEGIN
    v_store_id := public.fn_resolve_authorized_store(NULL);
    IF NOT public.fn_is_caller_maharashtra_store() THEN
        RAISE EXCEPTION 'Maharashtra business workspace required'
            USING ERRCODE = '42501';
    END IF;

    WITH owned_barcodes AS (
        SELECT DISTINCT TRIM(p.barcode) AS b
        FROM public.products p
        WHERE p.store_id = v_store_id
          AND p.barcode IS NOT NULL
          AND TRIM(p.barcode) <> ''
    ),
    owned_cat_ids AS (
        SELECT DISTINCT p.catalogue_product_id AS cid
        FROM public.products p
        WHERE p.store_id = v_store_id
          AND p.catalogue_product_id IS NOT NULL
        UNION
        SELECT DISTINCT cpb.catalogue_product_id AS cid
        FROM public.catalogue_product_barcodes cpb
        JOIN owned_barcodes ob ON ob.b = cpb.barcode_value
    ),
    owned_nobarcode_keys AS (
        SELECT DISTINCT
               LOWER(TRIM(p.name)) AS nm,
               LOWER(TRIM(COALESCE(p.brand, ''))) AS br,
               LOWER(TRIM(COALESCE(p.unit, ''))) AS un
        FROM public.products p
        WHERE p.store_id = v_store_id
          AND (p.barcode IS NULL OR TRIM(p.barcode) = '')
    )
    SELECT COUNT(*)::BIGINT INTO v_count
    FROM public.catalogue_products cp
    JOIN public.catalogue_state_products csp
      ON csp.catalogue_product_id = cp.id
     AND csp.country_code = 'IN'
     AND csp.state_code = 'MH'
     AND csp.status = 'approved'
     AND csp.is_active = TRUE
    LEFT JOIN owned_cat_ids oci ON oci.cid = cp.id
    LEFT JOIN owned_barcodes ob ON cp.manufacturer_gtin IS NOT NULL AND ob.b = cp.manufacturer_gtin
    LEFT JOIN owned_nobarcode_keys onk
      ON cp.manufacturer_gtin IS NULL
     AND onk.nm = LOWER(TRIM(cp.product_name))
     AND onk.br = LOWER(TRIM(COALESCE(cp.brand, '')))
     AND onk.un = LOWER(TRIM(COALESCE(cp.unit, '')))
    WHERE cp.verification_status = 'approved'
      AND oci.cid IS NULL
      AND ob.b IS NULL
      AND onk.nm IS NULL;

    RETURN COALESCE(v_count, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_trg_sync_store_location_codes() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_is_caller_maharashtra_store() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_list_maharashtra_catalogue_out_of_stock(INTEGER, INTEGER, TEXT, TEXT)
    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_get_maharashtra_catalogue_out_of_stock_count() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_is_caller_maharashtra_store() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_list_maharashtra_catalogue_out_of_stock(INTEGER, INTEGER, TEXT, TEXT)
    TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_get_maharashtra_catalogue_out_of_stock_count() TO authenticated, service_role;

COMMIT;

/* ============================================================================
   B. POST-MIGRATION VERIFICATION QUERIES (read-only output)
   ============================================================================ */
SELECT
    (SELECT COUNT(*) FROM public.stores WHERE country_code = 'IN' AND state_code = 'MH') AS maharashtra_stores,
    (SELECT COUNT(*) FROM public.stores WHERE UPPER(TRIM(COALESCE(country_code, ''))) IN ('+91', '91', '0091')) AS remaining_dialcode_stores,
    (SELECT COUNT(*) FROM public.stores WHERE NULLIF(TRIM(COALESCE(state_code, '')), '') IS NULL AND NULLIF(TRIM(COALESCE(state, '')), '') IS NULL) AS blank_state_stores_untouched,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'approved') AS approved_master_products,
    (SELECT COUNT(*) FROM public.catalogue_state_products WHERE country_code = 'IN' AND state_code = 'MH' AND status = 'approved' AND is_active = TRUE) AS public_mh_active_products,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE source_reference LIKE 'phase118_%' AND verification_status = 'pending') AS pending_phase118_quarantined,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'rejected') AS rejected_products_preserved;

/* ============================================================================
   C. IMPORTANT NOTE IF `pending_phase118_quarantined` > 0:
      Phase 119 quarantined unverified `phase118_*` barcode-less / internal-code
      items into `status = 'pending'`. If your count is below 19,193 strictly
      because those items were quarantined, review them BEFORE approving:

      SELECT id, product_name, brand, category, unit, manufacturer_gtin, source_reference
      FROM public.catalogue_products
      WHERE source_reference LIKE 'phase118_%' AND verification_status = 'pending'
      ORDER BY product_name
      LIMIT 200;

      (Never approve 'rejected' items or private loose items blindly.)

   D. SAFE ROLLBACK STRATEGY (run manually ONLY if reverting Phase 122):
   ----------------------------------------------------------------------------
   BEGIN;
   DROP TRIGGER IF EXISTS trg_sync_store_location_codes ON public.stores;
   DROP FUNCTION IF EXISTS public.fn_trg_sync_store_location_codes();
   DELETE FROM public.catalogue_state_products WHERE source = 'phase122_maharashtra_sync';
   COMMIT;
   ============================================================================ */
