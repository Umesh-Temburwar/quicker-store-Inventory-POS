-- ============================================================================
-- PHASE 118 — MAKE MAHARASHTRA OUT-OF-STOCK MASTER CATALOGUE PUBLIC TO ALL
--             MAHARASHTRA-LOCATION USERS (SAFE, METADATA-ONLY, IDEMPOTENT)
-- File: supabase/migrations/118_phase118_maharashtra_public_out_of_stock_catalogue.sql
-- ============================================================================
-- PURPOSE:
--   Ensures ALL eligible out-of-stock master catalogue items (including the
--   19,193 out-of-stock database entries, newly added products after Phase 113,
--   barcode items >= 4 chars, non-barcode deduplicated out-of-stock metadata,
--   and any previously 'pending' / inactive Maharashtra mappings) are approved
--   and published in `public.catalogue_state_products` for ('IN', 'MH').
--
-- PRIVACY & SECURITY GUARANTEES:
--   1. Only product METADATA is shared (name, brand, category, unit, barcode,
--      image_url). Store stock_quantity, purchase_price, selling_price, and
--      store ownership are NEVER copied or exposed.
--   2. Every shared item appears strictly as Out of Stock (0 qty) until a
--      shop adds/adopts it into its own private store inventory.
--   3. Access is strictly limited to authenticated Maharashtra-location
--      workspaces (IN / MH) and super admins. Explicit non-Maharashtra states
--      (Gujarat, Karnataka, etc.) are untouched and remain isolated.
--   4. Rejected master items (`verification_status = 'rejected'`) are NOT
--      auto-approved.
-- ============================================================================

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
        RAISE EXCEPTION 'Phase 118 prerequisites are missing: %', array_to_string(v_missing, ', ')
            USING HINT = 'Apply Phases 102-113 first, then rerun Phase 118.';
    END IF;
END $$;

ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS state_code VARCHAR(8);
ALTER TABLE public.catalogue_products ADD COLUMN IF NOT EXISTS unit TEXT;

-- Ensure Maharashtra state entry exists and is active.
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

-- Ensure catalogue_state_products exists (in case Phase 113 wasn't executed).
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

CREATE INDEX IF NOT EXISTS idx_catalogue_state_products_scope
    ON public.catalogue_state_products (country_code, state_code, status, is_active);
CREATE INDEX IF NOT EXISTS idx_catalogue_state_products_product
    ON public.catalogue_state_products (catalogue_product_id);

-- ----------------------------------------------------------------------------
-- 1. CANONICALIZE MAHARASHTRA STORE LOCATIONS
--    Handles 'IN' / 'IND' / 'INDIA' / blank and common MH spellings.
--    Explicit non-Maharashtra states are NEVER modified.
-- ----------------------------------------------------------------------------
UPDATE public.stores
   SET country_code = 'IN',
       state        = 'Maharashtra',
       state_code   = 'MH'
 WHERE COALESCE(NULLIF(UPPER(TRIM(country_code)), ''), 'IN') IN ('IN', 'IND', 'INDIA')
   AND (
       UPPER(TRIM(COALESCE(state_code, ''))) = 'MH'
       OR LOWER(REGEXP_REPLACE(TRIM(COALESCE(state, '')), '\s+', ' ', 'g'))
          IN ('maharashtra', 'maharastra', 'mh', 'mh - maharashtra')
       OR (
           NULLIF(TRIM(COALESCE(state_code, '')), '') IS NULL
           AND NULLIF(TRIM(COALESCE(state, '')), '') IS NULL
       )
   );

-- ----------------------------------------------------------------------------
-- 2. BACKFILL MISSING MASTER METADATA FROM EXISTING PRODUCTS
--    2a. Barcode products (>= 4 chars, excluding internal scale barcodes ^2)
-- ----------------------------------------------------------------------------
INSERT INTO public.catalogue_products (
    product_name, brand, category, manufacturer_gtin, image_url, unit,
    verification_status, verified_at, source_reference
)
SELECT DISTINCT ON (TRIM(p.barcode))
    p.name,
    p.brand,
    p.category,
    TRIM(p.barcode),
    p.image_url,
    p.unit,
    'approved',
    NOW(),
    'phase118_maharashtra_public_out_of_stock'
FROM public.products p
WHERE p.barcode IS NOT NULL
  AND LENGTH(TRIM(p.barcode)) >= 4
  AND TRIM(p.barcode) !~ '^2'
  AND NOT EXISTS (
      SELECT 1
      FROM public.catalogue_products cp
      WHERE cp.manufacturer_gtin = TRIM(p.barcode)
  )
ORDER BY TRIM(p.barcode), (p.image_url IS NOT NULL AND TRIM(p.image_url) <> '') DESC,
         (p.stock_quantity > 0) DESC, p.created_at ASC;

--    2b. Barcode-less / short-barcode OUT-OF-STOCK products (deduplicated by
--        normalized name + brand + unit). Never copies prices or stock.
INSERT INTO public.catalogue_products (
    product_name, brand, category, manufacturer_gtin, image_url, unit,
    verification_status, verified_at, source_reference
)
SELECT DISTINCT ON (
    LOWER(TRIM(p.name)),
    LOWER(TRIM(COALESCE(p.brand, ''))),
    LOWER(TRIM(COALESCE(p.unit, '')))
)
    TRIM(p.name),
    p.brand,
    p.category,
    NULL,
    p.image_url,
    p.unit,
    'approved',
    NOW(),
    'phase118_maharashtra_public_out_of_stock_nobarcode'
FROM public.products p
WHERE COALESCE(p.stock_quantity, 0) <= 0
  AND NULLIF(TRIM(p.name), '') IS NOT NULL
  AND (p.barcode IS NULL OR LENGTH(TRIM(p.barcode)) < 4 OR TRIM(p.barcode) ~ '^2')
  AND NOT EXISTS (
      SELECT 1
      FROM public.catalogue_products cp
      WHERE cp.manufacturer_gtin IS NULL
        AND LOWER(TRIM(cp.product_name)) = LOWER(TRIM(p.name))
        AND LOWER(TRIM(COALESCE(cp.brand, ''))) = LOWER(TRIM(COALESCE(p.brand, '')))
        AND LOWER(TRIM(COALESCE(cp.unit, ''))) = LOWER(TRIM(COALESCE(p.unit, '')))
  )
ORDER BY LOWER(TRIM(p.name)),
         LOWER(TRIM(COALESCE(p.brand, ''))),
         LOWER(TRIM(COALESCE(p.unit, ''))),
         (p.image_url IS NOT NULL AND TRIM(p.image_url) <> '') DESC,
         p.created_at ASC;

--    2c. Approve any catalogue_products stuck in 'pending' (never touch 'rejected').
UPDATE public.catalogue_products
   SET verification_status = 'approved',
       verified_at         = COALESCE(verified_at, NOW()),
       updated_at          = NOW()
 WHERE verification_status = 'pending';

--    2d. Ensure canonical barcode rows exist for all approved barcode products.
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
WHERE cp.manufacturer_gtin IS NOT NULL
  AND LENGTH(TRIM(cp.manufacturer_gtin)) >= 4
  AND TRIM(cp.manufacturer_gtin) !~ '^2'
  AND NOT EXISTS (
      SELECT 1
      FROM public.catalogue_product_barcodes cpb
      WHERE cpb.catalogue_product_id = cp.id
        AND cpb.barcode_value = TRIM(cp.manufacturer_gtin)
  );

--    2e. Link existing store products to their canonical master record so an
--        owner never sees the same product duplicated in Out of Stock.
UPDATE public.products p
   SET catalogue_product_id = cp.id
  FROM public.catalogue_products cp
 WHERE p.catalogue_product_id IS NULL
   AND p.barcode IS NOT NULL
   AND TRIM(p.barcode) = cp.manufacturer_gtin;

UPDATE public.products p
   SET catalogue_product_id = cp.id
  FROM public.catalogue_products cp
 WHERE p.catalogue_product_id IS NULL
   AND (p.barcode IS NULL OR LENGTH(TRIM(p.barcode)) < 4 OR TRIM(p.barcode) ~ '^2')
   AND cp.manufacturer_gtin IS NULL
   AND LOWER(TRIM(cp.product_name)) = LOWER(TRIM(p.name))
   AND LOWER(TRIM(COALESCE(cp.brand, ''))) = LOWER(TRIM(COALESCE(p.brand, '')))
   AND LOWER(TRIM(COALESCE(cp.unit, ''))) = LOWER(TRIM(COALESCE(p.unit, '')));

-- ----------------------------------------------------------------------------
-- 3. PUBLISH EVERY APPROVED MASTER PRODUCT TO MAHARASHTRA ('IN', 'MH')
--    Fixes Phase 113's DO NOTHING gap: reactivates any existing 'pending' or
--    is_active = FALSE rows for Maharashtra (never overrides 'rejected').
-- ----------------------------------------------------------------------------
INSERT INTO public.catalogue_state_products (
    catalogue_product_id, country_code, state_code, status, source,
    contribution_count, is_active, approved_at
)
SELECT cp.id, 'IN', 'MH', 'approved', 'phase118_maharashtra_public_catalogue', 0, TRUE, NOW()
FROM public.catalogue_products cp
WHERE cp.verification_status = 'approved'
ON CONFLICT (country_code, state_code, catalogue_product_id) DO UPDATE
    SET status      = CASE
                          WHEN catalogue_state_products.status = 'rejected' THEN 'rejected'
                          ELSE 'approved'
                      END,
        is_active   = CASE
                          WHEN catalogue_state_products.status = 'rejected' THEN FALSE
                          ELSE TRUE
                      END,
        approved_at = COALESCE(catalogue_state_products.approved_at, NOW()),
        updated_at  = NOW();

-- ----------------------------------------------------------------------------
-- 4. HARDEN MAHARASHTRA STORE CHECK & RLS POLICIES
--    Supports active_store_id OR current_user_store_id(), plus common spellings.
-- ----------------------------------------------------------------------------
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
        WHERE s.id = COALESCE(
            (
                SELECT p.active_store_id
                FROM public.profiles p
                WHERE (p.auth_user_id = auth.uid() OR p.id = auth.uid())
                  AND p.active_store_id IS NOT NULL
                LIMIT 1
            ),
            public.current_user_store_id()
        )
          AND COALESCE(NULLIF(UPPER(TRIM(s.country_code)), ''), 'IN') IN ('IN', 'IND', 'INDIA')
          AND (
              UPPER(TRIM(COALESCE(s.state_code, ''))) = 'MH'
              OR LOWER(REGEXP_REPLACE(TRIM(COALESCE(s.state, '')), '\s+', ' ', 'g'))
                 IN ('maharashtra', 'maharastra', 'mh', 'mh - maharashtra')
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
-- 5. UPDATE LIST & COUNT RPCs (NULL-SAFE FOR BARCODE-LESS MASTER PRODUCTS)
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
                AND (
                    p.catalogue_product_id = cp.id
                    OR (cp.manufacturer_gtin IS NOT NULL AND p.barcode = cp.manufacturer_gtin)
                    OR (
                        p.barcode IS NOT NULL
                        AND EXISTS (
                            SELECT 1
                            FROM public.catalogue_product_barcodes cpb
                            WHERE cpb.catalogue_product_id = cp.id
                              AND cpb.barcode_value = p.barcode
                        )
                    )
                )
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
            AND (
                p.catalogue_product_id = cp.id
                OR (cp.manufacturer_gtin IS NOT NULL AND p.barcode = cp.manufacturer_gtin)
                OR (
                    p.barcode IS NOT NULL
                    AND EXISTS (
                        SELECT 1
                        FROM public.catalogue_product_barcodes cpb
                        WHERE cpb.catalogue_product_id = cp.id
                          AND cpb.barcode_value = p.barcode
                    )
                )
            )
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

-- ----------------------------------------------------------------------------
-- 6. VERIFICATION SUMMARY (read-only output after running in SQL Editor)
-- ----------------------------------------------------------------------------
SELECT
    (SELECT COUNT(*) FROM public.stores WHERE state_code = 'MH' AND country_code = 'IN') AS maharashtra_stores,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'approved') AS approved_master_products,
    (SELECT COUNT(*) FROM public.catalogue_state_products WHERE country_code = 'IN' AND state_code = 'MH' AND status = 'approved' AND is_active = TRUE) AS public_maharashtra_products,
    (SELECT COUNT(*) FROM public.products WHERE COALESCE(stock_quantity, 0) <= 0) AS store_out_of_stock_rows;
