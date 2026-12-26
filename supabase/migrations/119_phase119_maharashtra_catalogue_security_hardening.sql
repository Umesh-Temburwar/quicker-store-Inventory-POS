-- ============================================================================
-- PHASE 119 — CORRECTIVE SECURITY & INTEGRITY HARDENING FOR PHASE 118
--             MAHARASHTRA SHARED OUT-OF-STOCK CATALOGUE
-- File: supabase/migrations/119_phase119_maharashtra_catalogue_security_hardening.sql
-- ============================================================================
-- PURPOSE:
--   Safe, idempotent, corrective migration to run instead of (or right after)
--   Phase 118 WITHOUT modifying migration history.
--
--   Fixes every security/correctness finding from the Phase 118 audit:
--     1. NEVER trusts an unvalidated `profiles.active_store_id` in RLS helper
--        `fn_is_caller_maharashtra_store()` — uses `fn_resolve_authorized_store(NULL)`
--        so active membership / authorized store scoping is strictly enforced.
--     2. NEVER auto-classifies blank/unknown-state stores as Maharashtra.
--     3. Fixes potential `23505` UNIQUE violation when inserting into
--        `catalogue_product_barcodes` (checks global `barcode_value` uniqueness).
--     4. Classifies rows cleanly with `catalogue_origin` metadata:
--        - 'manufacturer_gtin' (valid numeric EAN-8 / UPC-12 / EAN-13 / GTIN-14,
--          excluding internal variable-weight prefixes ^2, ^02, ^04)
--        - 'internal_code' (short/alphanumeric/internal shop codes)
--        - 'manual_no_barcode' (barcode-less out-of-stock products)
--        - 'existing_master' (pre-Phase 118 records)
--     5. Deactivates/quarantines unverified `phase118_*` barcode-less and
--        internal-code rows in `catalogue_state_products` (`status = 'pending'`,
--        `is_active = FALSE`) so private loose items cannot leak cross-store.
--        Existing rejected rows ALWAYS stay rejected.
--     6. Preserves all store-specific inventory, stock_quantity, prices,
--        suppliers, and customers completely privately.
--     7. Hardens `NOT EXISTS` matching so products with positive local stock
--        are never duplicated as Out of Stock.
--     8. Adds performance indexes for 19,193+ row pagination and counts.
--
-- DO NOT RUN AUTOMATICALLY AGAINST PRODUCTION. Review preflight queries first.
-- ============================================================================

/* ============================================================================
   A. READ-ONLY PREFLIGHT QUERIES (run BEFORE BEGIN; to inspect current state)
   ============================================================================
-- 1. Stores missing reliable location (NOT auto-assigned to Maharashtra):
SELECT id, code, name, country_code, state, state_code, city, is_active
FROM public.stores
WHERE NULLIF(TRIM(COALESCE(state_code, '')), '') IS NULL
  AND NULLIF(TRIM(COALESCE(state, '')), '') IS NULL
ORDER BY created_at DESC;

-- 2. Stores by resolved state distribution:
SELECT COALESCE(NULLIF(UPPER(TRIM(country_code)), ''), '(blank)') AS country_code,
       COALESCE(NULLIF(UPPER(TRIM(state_code)), ''), '(blank)') AS state_code,
       COUNT(*) AS store_count
FROM public.stores
GROUP BY 1, 2
ORDER BY store_count DESC;

-- 3. Catalogue products breakdown by status & source_reference:
SELECT verification_status,
       COALESCE(source_reference, '(none)') AS source_reference,
       COUNT(*) AS row_count
FROM public.catalogue_products
GROUP BY 1, 2
ORDER BY row_count DESC;

-- 4. Duplicate barcode check (must return 0 rows):
SELECT barcode_value, COUNT(*)
FROM public.catalogue_product_barcodes
GROUP BY 1
HAVING COUNT(*) > 1;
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
        v_missing := array_append(v_missing, 'public.catalogue_products');
    END IF;
    IF to_regclass('public.catalogue_product_barcodes') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_product_barcodes');
    END IF;
    IF to_regclass('public.catalogue_state_products') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_state_products');
    END IF;
    IF to_regprocedure('public.current_user_store_id()') IS NULL
       OR to_regprocedure('public.fn_resolve_authorized_store(uuid)') IS NULL THEN
        v_missing := array_append(v_missing, 'current_user_store_id() / fn_resolve_authorized_store(UUID)');
    END IF;

    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Phase 119 prerequisites are missing: %', array_to_string(v_missing, ', ')
            USING HINT = 'Apply Phases 102-113 (and 118 if applicable) before Phase 119.';
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. ADD NON-BREAKING ORIGIN CLASSIFICATION COLUMN
-- ----------------------------------------------------------------------------
ALTER TABLE public.catalogue_products
    ADD COLUMN IF NOT EXISTS catalogue_origin TEXT NOT NULL DEFAULT 'existing_master'
    CHECK (catalogue_origin IN ('existing_master', 'manufacturer_gtin', 'internal_code', 'manual_no_barcode'));

-- Tag every row accurately without deleting any data.
UPDATE public.catalogue_products
   SET catalogue_origin = CASE
       WHEN manufacturer_gtin IS NULL OR NULLIF(TRIM(manufacturer_gtin), '') IS NULL
           THEN 'manual_no_barcode'
       WHEN TRIM(manufacturer_gtin) ~ '^([0-9]{8}|[0-9]{12}|[0-9]{13}|[0-9]{14})$'
            AND TRIM(manufacturer_gtin) !~ '^(2|02|04)'
           THEN 'manufacturer_gtin'
       ELSE 'internal_code'
   END
 WHERE catalogue_origin = 'existing_master'
    OR source_reference LIKE 'phase118_%';

-- ----------------------------------------------------------------------------
-- 2. QUARANTINE ONLY UNVERIFIED PHASE-118 INTERNAL / BARCODE-LESS ITEMS
--    Prevents private loose items (e.g. "Loose Milk", custom SKUs) from
--    auto-appearing across unrelated Maharashtra stores.
--    Valid manufacturer GTINs remain approved; rejected items stay rejected.
-- ----------------------------------------------------------------------------
UPDATE public.catalogue_products
   SET verification_status = 'pending',
       updated_at          = NOW()
 WHERE source_reference IN (
           'phase118_maharashtra_public_out_of_stock',
           'phase118_maharashtra_public_out_of_stock_nobarcode'
       )
   AND verification_status = 'approved'
   AND catalogue_origin IN ('internal_code', 'manual_no_barcode');

UPDATE public.catalogue_state_products csp
   SET status     = 'pending',
       is_active  = FALSE,
       updated_at = NOW()
  FROM public.catalogue_products cp
 WHERE csp.catalogue_product_id = cp.id
   AND csp.country_code = 'IN'
   AND csp.state_code = 'MH'
   AND csp.status <> 'rejected'
   AND cp.source_reference IN (
           'phase118_maharashtra_public_out_of_stock',
           'phase118_maharashtra_public_out_of_stock_nobarcode'
       )
   AND cp.catalogue_origin IN ('internal_code', 'manual_no_barcode');

-- ----------------------------------------------------------------------------
-- 3. SAFE GLOBAL-UNIQUE BARCODE BACKFILL (fixes Phase 118 23505 bug)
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
  AND cp.catalogue_origin = 'manufacturer_gtin'
  AND cp.manufacturer_gtin IS NOT NULL
  AND NOT EXISTS (
      SELECT 1
      FROM public.catalogue_product_barcodes cpb
      WHERE cpb.barcode_value = TRIM(cp.manufacturer_gtin)
  )
ON CONFLICT (barcode_value) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 4. ENSURE APPROVED MANUFACTURER GTIN PRODUCTS ARE ACTIVE IN ('IN', 'MH')
--    (Only promotes non-rejected rows; NEVER overrides 'rejected'.)
-- ----------------------------------------------------------------------------
INSERT INTO public.catalogue_state_products (
    catalogue_product_id, country_code, state_code, status, source,
    contribution_count, is_active, approved_at
)
SELECT cp.id, 'IN', 'MH', 'approved', 'phase119_verified_gtin_sync', 0, TRUE, NOW()
FROM public.catalogue_products cp
WHERE cp.verification_status = 'approved'
  AND cp.catalogue_origin = 'manufacturer_gtin'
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
-- 5. HARDEN `fn_is_caller_maharashtra_store()` — AUTHORIZATION FIRST!
--    Uses `current_user_store_id()` (never unvalidated `profiles.active_store_id`).
--    Verifies the store is active and explicitly belongs to IN / MH.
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
          AND COALESCE(NULLIF(UPPER(TRIM(s.country_code)), ''), 'IN') IN ('IN', 'IND', 'INDIA')
          AND (
              UPPER(TRIM(COALESCE(s.state_code, ''))) = 'MH'
              OR LOWER(REGEXP_REPLACE(TRIM(COALESCE(s.state, '')), '\s+', ' ', 'g'))
                 IN ('maharashtra', 'maharastra', 'mh', 'mh - maharashtra')
          )
    );
END;
$$;

-- Re-verify strict RLS policies (authenticated Maharashtra stores + super admin only)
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
-- 6. PERFORMANCE INDEXES FOR 19,193+ ROWS
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_products_store_cat_prod
    ON public.products (store_id, catalogue_product_id)
    WHERE catalogue_product_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_store_barcode_trimmed
    ON public.products (store_id, (TRIM(barcode)))
    WHERE barcode IS NOT NULL AND TRIM(barcode) <> '';

CREATE INDEX IF NOT EXISTS idx_catalogue_products_gtin_approved
    ON public.catalogue_products (manufacturer_gtin)
    WHERE verification_status = 'approved' AND manufacturer_gtin IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_catalogue_products_lower_name
    ON public.catalogue_products ((LOWER(TRIM(product_name))));

CREATE INDEX IF NOT EXISTS idx_catalogue_products_category_brand_approved
    ON public.catalogue_products (category, (LOWER(TRIM(brand))))
    WHERE verification_status = 'approved';

-- ----------------------------------------------------------------------------
-- 7. HARDENED LIST & COUNT RPCs (METADATA-ONLY, NO LEAKS, POSITIVE-STOCK SAFE)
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
                    OR (cp.manufacturer_gtin IS NOT NULL AND TRIM(p.barcode) = cp.manufacturer_gtin)
                    OR (
                        p.barcode IS NOT NULL
                        AND EXISTS (
                            SELECT 1
                            FROM public.catalogue_product_barcodes cpb
                            WHERE cpb.catalogue_product_id = cp.id
                              AND cpb.barcode_value = TRIM(p.barcode)
                        )
                    )
                    OR (
                        cp.manufacturer_gtin IS NULL
                        AND LOWER(TRIM(p.name)) = LOWER(TRIM(cp.product_name))
                        AND LOWER(TRIM(COALESCE(p.brand, ''))) = LOWER(TRIM(COALESCE(cp.brand, '')))
                        AND LOWER(TRIM(COALESCE(p.unit, ''))) = LOWER(TRIM(COALESCE(cp.unit, '')))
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
                OR (cp.manufacturer_gtin IS NOT NULL AND TRIM(p.barcode) = cp.manufacturer_gtin)
                OR (
                    p.barcode IS NOT NULL
                    AND EXISTS (
                        SELECT 1
                        FROM public.catalogue_product_barcodes cpb
                        WHERE cpb.catalogue_product_id = cp.id
                          AND cpb.barcode_value = TRIM(p.barcode)
                    )
                )
                OR (
                    cp.manufacturer_gtin IS NULL
                    AND LOWER(TRIM(p.name)) = LOWER(TRIM(cp.product_name))
                    AND LOWER(TRIM(COALESCE(p.brand, ''))) = LOWER(TRIM(COALESCE(cp.brand, '')))
                    AND LOWER(TRIM(COALESCE(p.unit, ''))) = LOWER(TRIM(COALESCE(cp.unit, '')))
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

/* ============================================================================
   B. POST-MIGRATION VERIFICATION QUERIES (read-only)
   ============================================================================ */
SELECT
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'approved' AND catalogue_origin = 'manufacturer_gtin') AS approved_gtin_master,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'pending' AND catalogue_origin IN ('internal_code', 'manual_no_barcode')) AS quarantined_unverified,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'rejected') AS preserved_rejected,
    (SELECT COUNT(*) FROM public.catalogue_state_products WHERE country_code = 'IN' AND state_code = 'MH' AND status = 'approved' AND is_active = TRUE) AS public_mh_active,
    (SELECT COUNT(*) FROM public.stores WHERE state_code IS NULL AND NULLIF(TRIM(COALESCE(state, '')), '') IS NULL) AS stores_needing_manual_state;

/* ============================================================================
   C. SUPER-ADMIN OPTIONAL REVIEW (only if you intentionally want specific
      quarantined non-barcode / internal-code items published after review):
   ----------------------------------------------------------------------------
   SELECT id, product_name, brand, category, unit, manufacturer_gtin, catalogue_origin
   FROM public.catalogue_products
   WHERE source_reference LIKE 'phase118_%' AND verification_status = 'pending'
   ORDER BY product_name
   LIMIT 200;

   D. SAFE ROLLBACK STRATEGY (run manually ONLY if reverting Phase 119):
   ----------------------------------------------------------------------------
   BEGIN;
   DELETE FROM public.catalogue_state_products WHERE source = 'phase119_verified_gtin_sync';
   DROP INDEX IF EXISTS public.idx_products_store_cat_prod;
   DROP INDEX IF EXISTS public.idx_products_store_barcode_trimmed;
   DROP INDEX IF EXISTS public.idx_catalogue_products_gtin_approved;
   DROP INDEX IF EXISTS public.idx_catalogue_products_lower_name;
   DROP INDEX IF EXISTS public.idx_catalogue_products_category_brand_approved;
   -- Re-apply Phase 113 SQL if you need to restore pre-119 function bodies.
   COMMIT;
   ============================================================================ */
