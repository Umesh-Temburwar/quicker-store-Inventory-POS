-- ============================================================================
-- PHASE 113 — MAHARASHTRA SHARED OUT-OF-STOCK CATALOGUE
-- File: supabase/migrations/113_phase113_maharashtra_shared_out_of_stock_catalogue.sql
-- ============================================================================
-- This app is currently Maharashtra-only. Approved master catalogue metadata
-- is made available to all Maharashtra workspaces as zero-stock products.
-- Store stock and prices are never shared. Blank legacy store locations are
-- assigned Maharashtra because of this app's current deployment scope.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_missing TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF to_regclass('public.stores') IS NULL THEN
        v_missing := array_append(v_missing, 'public.stores');
    END IF;
    IF to_regclass('public.catalogue_products') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_products (Phase 102+)');
    END IF;
    IF to_regclass('public.catalogue_product_barcodes') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_product_barcodes (Phase 102+)');
    END IF;
    IF to_regclass('public.catalogue_states') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_states (run Phase 112 first)');
    END IF;
    IF to_regprocedure('public.current_user_store_id()') IS NULL
       OR to_regprocedure('public.fn_resolve_authorized_store(uuid)') IS NULL THEN
        v_missing := array_append(v_missing, 'current_user_store_id() and fn_resolve_authorized_store(UUID)');
    END IF;

    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Phase 113 prerequisites are missing: %', array_to_string(v_missing, ', ')
            USING HINT = 'Apply the named catalogue/workspace prerequisites, then rerun Phase 113.';
    END IF;
END $$;

ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS state_code VARCHAR(8);
ALTER TABLE public.catalogue_products ADD COLUMN IF NOT EXISTS unit TEXT;

INSERT INTO public.catalogue_states (
    country_code, state_code, state_name, region_type, aliases, sort_order, is_active
)
SELECT 'IN', st.code, st.name, st.region_type,
       CASE st.code
           WHEN 'MH' THEN ARRAY['Maharashtra', 'Maharastra', 'MH']::TEXT[]
           ELSE ARRAY[]::TEXT[]
       END,
       st.sort_order,
       TRUE
FROM public.indian_states st
WHERE st.code = 'MH'
ON CONFLICT (country_code, state_code) DO UPDATE
    SET state_name = EXCLUDED.state_name,
        aliases = EXCLUDED.aliases,
        is_active = TRUE;

-- Canonicalize known Maharashtra values and fill blank legacy locations for
-- this Maharashtra-only app. Explicit non-Maharashtra locations are untouched.
UPDATE public.stores
   SET country_code = 'IN',
       state = 'Maharashtra',
       state_code = 'MH'
 WHERE COALESCE(NULLIF(UPPER(TRIM(country_code)), ''), 'IN') = 'IN'
   AND (
       UPPER(TRIM(COALESCE(state_code, ''))) = 'MH'
       OR LOWER(TRIM(COALESCE(state, ''))) IN ('maharashtra', 'maharastra', 'mh')
       OR (NULLIF(TRIM(COALESCE(state_code, '')), '') IS NULL
           AND NULLIF(TRIM(COALESCE(state, '')), '') IS NULL)
   );

-- Backfill missing master records from existing barcode products. This copies
-- product identity/metadata only; stock, purchase prices, and selling prices
-- remain private in each store's products table.
INSERT INTO public.catalogue_products (
        product_name, brand, category, manufacturer_gtin, image_url, unit,
        verification_status, verified_at, source_reference
)
SELECT DISTINCT ON (p.barcode)
             p.name,
             p.brand,
             p.category,
             TRIM(p.barcode),
             p.image_url,
             p.unit,
             'approved',
             NOW(),
             'phase113_maharashtra_existing_products'
FROM public.products p
WHERE p.barcode IS NOT NULL
    AND LENGTH(TRIM(p.barcode)) >= 8
    AND TRIM(p.barcode) !~ '^2'
    AND NOT EXISTS (
            SELECT 1
            FROM public.catalogue_products cp
            WHERE cp.manufacturer_gtin = TRIM(p.barcode)
    )
ORDER BY p.barcode, (p.stock_quantity > 0) DESC, p.created_at ASC
ON CONFLICT (manufacturer_gtin) DO NOTHING;

-- Ensure canonical barcode records exist for the backfilled master products.
INSERT INTO public.catalogue_product_barcodes (
        catalogue_product_id, barcode_value, barcode_type, is_primary
)
SELECT cp.id,
             cp.manufacturer_gtin,
             CASE LENGTH(cp.manufacturer_gtin)
                     WHEN 8 THEN 'EAN-8'
                     WHEN 12 THEN 'UPC-12'
                     WHEN 13 THEN 'EAN-13'
                     ELSE 'CODE-128'
             END,
             TRUE
FROM public.catalogue_products cp
WHERE cp.manufacturer_gtin IS NOT NULL
    AND LENGTH(cp.manufacturer_gtin) >= 8
    AND cp.manufacturer_gtin !~ '^2'
    AND NOT EXISTS (
            SELECT 1
            FROM public.catalogue_product_barcodes cpb
            WHERE cpb.barcode_value = cp.manufacturer_gtin
    );

-- Keep already-owned rows tied to their canonical master record so they don't
-- appear twice (once as store inventory and once as shared catalogue stock).
UPDATE public.products p
     SET catalogue_product_id = cp.id
    FROM public.catalogue_products cp
 WHERE p.catalogue_product_id IS NULL
     AND p.barcode = cp.manufacturer_gtin;

CREATE TABLE IF NOT EXISTS public.catalogue_state_products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    catalogue_product_id UUID NOT NULL REFERENCES public.catalogue_products(id) ON DELETE CASCADE,
    country_code VARCHAR(3) NOT NULL DEFAULT 'IN',
    state_code VARCHAR(8) NOT NULL,
    status TEXT NOT NULL DEFAULT 'approved'
        CHECK (status IN ('pending', 'approved', 'rejected')),
    source TEXT NOT NULL DEFAULT 'contribution',
    contribution_count INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    first_published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    approved_at TIMESTAMPTZ,
    approved_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT catalogue_state_products_key UNIQUE (country_code, state_code, catalogue_product_id),
    CONSTRAINT catalogue_state_products_state_fk
        FOREIGN KEY (country_code, state_code)
        REFERENCES public.catalogue_states (country_code, state_code)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_catalogue_state_products_scope
    ON public.catalogue_state_products (country_code, state_code, status, is_active);
CREATE INDEX IF NOT EXISTS idx_catalogue_state_products_product
    ON public.catalogue_state_products (catalogue_product_id);

-- Publish every approved master product to Maharashtra; never copy store stock,
-- store prices, or pending/rejected master products.
INSERT INTO public.catalogue_state_products (
    catalogue_product_id, country_code, state_code, status, source,
    contribution_count, is_active, approved_at
)
SELECT cp.id, 'IN', 'MH', 'approved', 'phase113_maharashtra_catalogue', 0, TRUE, NOW()
FROM public.catalogue_products cp
WHERE cp.verification_status = 'approved'
ON CONFLICT (country_code, state_code, catalogue_product_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.fn_is_caller_maharashtra_store()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.stores s
        WHERE s.id = public.current_user_store_id()
          AND COALESCE(NULLIF(UPPER(TRIM(s.country_code)), ''), 'IN') = 'IN'
          AND (
              UPPER(TRIM(COALESCE(s.state_code, ''))) = 'MH'
              OR LOWER(TRIM(COALESCE(s.state, ''))) IN ('maharashtra', 'maharastra', 'mh')
          )
    );
$$;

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

DROP POLICY IF EXISTS catalogue_state_products_admin_write ON public.catalogue_state_products;
CREATE POLICY catalogue_state_products_admin_write
ON public.catalogue_state_products FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

ALTER TABLE public.catalogue_products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS authenticated_users_select_approved ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_products_read_all ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_products_read ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_products_state_read ON public.catalogue_products;
DROP POLICY IF EXISTS admin_full_access ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_products_admin_all ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_products_insert ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_products_update ON public.catalogue_products;
CREATE POLICY catalogue_products_state_read
ON public.catalogue_products FOR SELECT
TO authenticated
USING (
    public.is_super_admin()
    OR (
        verification_status = 'approved'
        AND public.fn_is_caller_maharashtra_store()
        AND EXISTS (
            SELECT 1 FROM public.catalogue_state_products csp
            WHERE csp.catalogue_product_id = catalogue_products.id
              AND csp.country_code = 'IN'
              AND csp.state_code = 'MH'
              AND csp.status = 'approved'
              AND csp.is_active = TRUE
        )
    )
);
CREATE POLICY catalogue_products_admin_all
ON public.catalogue_products FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

ALTER TABLE public.catalogue_product_barcodes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS authenticated_users_select_barcodes ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS catalogue_barcodes_read_all ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS catalogue_product_barcodes_read ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS catalogue_product_barcodes_write ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS catalogue_product_barcodes_update ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS admin_full_access_barcodes ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS catalogue_barcodes_state_read ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS catalogue_barcodes_admin_all ON public.catalogue_product_barcodes;
CREATE POLICY catalogue_barcodes_state_read
ON public.catalogue_product_barcodes FOR SELECT
TO authenticated
USING (
    public.is_super_admin()
    OR (
        public.fn_is_caller_maharashtra_store()
        AND EXISTS (
            SELECT 1 FROM public.catalogue_state_products csp
            WHERE csp.catalogue_product_id = catalogue_product_barcodes.catalogue_product_id
              AND csp.country_code = 'IN'
              AND csp.state_code = 'MH'
              AND csp.status = 'approved'
              AND csp.is_active = TRUE
        )
    )
);
CREATE POLICY catalogue_barcodes_admin_all
ON public.catalogue_product_barcodes FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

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
BEGIN
    v_store_id := public.fn_resolve_authorized_store(NULL);
    IF NOT public.fn_is_caller_maharashtra_store() THEN
        RAISE EXCEPTION 'Maharashtra business workspace required'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    WITH candidates AS (
        SELECT cp.id,
               cp.product_name::TEXT AS name,
               COALESCE(barcode_row.barcode_value, cp.manufacturer_gtin)::TEXT AS barcode,
               cp.brand::TEXT AS brand,
               cp.category::TEXT AS category,
               COALESCE(cp.unit, 'Piece')::TEXT AS unit,
               cp.image_url::TEXT AS image_url,
               cp.created_at
        FROM public.catalogue_products cp
        JOIN public.catalogue_state_products csp
          ON csp.catalogue_product_id = cp.id
         AND csp.country_code = 'IN'
         AND csp.state_code = 'MH'
         AND csp.status = 'approved'
         AND csp.is_active = TRUE
        LEFT JOIN LATERAL (
            SELECT cpb.barcode_value
            FROM public.catalogue_product_barcodes cpb
            WHERE cpb.catalogue_product_id = cp.id
            ORDER BY cpb.is_primary DESC, cpb.created_at ASC
            LIMIT 1
        ) barcode_row ON TRUE
        WHERE cp.verification_status = 'approved'
          AND (p_category IS NULL OR cp.category = p_category)
          AND (p_brand IS NULL OR LOWER(TRIM(cp.brand)) = LOWER(TRIM(p_brand)))
          AND NOT EXISTS (
              SELECT 1
              FROM public.products p
              WHERE p.store_id = v_store_id
                AND (p.catalogue_product_id = cp.id
                                         OR p.barcode = cp.manufacturer_gtin
                                         OR EXISTS (
                                                 SELECT 1
                                                 FROM public.catalogue_product_barcodes cpb
                                                 WHERE cpb.catalogue_product_id = cp.id
                                                     AND cpb.barcode_value = p.barcode
                                         ))
          )
    )
    SELECT c.id, c.name, c.barcode, c.brand, c.category, c.unit, c.image_url,
           c.created_at, COUNT(*) OVER()::BIGINT
    FROM candidates c
    ORDER BY c.name, c.id
    LIMIT v_limit OFFSET v_offset;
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

    SELECT COUNT(*) INTO v_count
    FROM public.catalogue_products cp
    JOIN public.catalogue_state_products csp
      ON csp.catalogue_product_id = cp.id
     AND csp.country_code = 'IN'
     AND csp.state_code = 'MH'
     AND csp.status = 'approved'
     AND csp.is_active = TRUE
    WHERE cp.verification_status = 'approved'
      AND NOT EXISTS (
          SELECT 1
          FROM public.products p
          WHERE p.store_id = v_store_id
                        AND (p.catalogue_product_id = cp.id
                                 OR p.barcode = cp.manufacturer_gtin
                                 OR EXISTS (
                                         SELECT 1
                                         FROM public.catalogue_product_barcodes cpb
                                         WHERE cpb.catalogue_product_id = cp.id
                                             AND cpb.barcode_value = p.barcode
                                 ))
      );
    RETURN COALESCE(v_count, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_is_caller_maharashtra_store() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_list_maharashtra_catalogue_out_of_stock(INTEGER, INTEGER, TEXT, TEXT)
    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_get_maharashtra_catalogue_out_of_stock_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_is_caller_maharashtra_store() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_list_maharashtra_catalogue_out_of_stock(INTEGER, INTEGER, TEXT, TEXT)
    TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_get_maharashtra_catalogue_out_of_stock_count() TO authenticated, service_role;

COMMIT;