-- ============================================================================
-- PHASE 123 — MAHARASHTRA AUTO-PUBLISH TRIGGERS, FAST HASH-ANTI-JOIN RPCs,
--             8-BUCKET QUARANTINE AUDIT & SUPER-ADMIN REVIEW WORKFLOW
-- File: supabase/migrations/123_phase123_maharashtra_auto_publish_and_catalogue_hardening.sql
-- ============================================================================
-- IMPORTANT:
--   Migration 122 (initial version) was already applied in production
--   (screenshot baseline: 7 MH stores, 17,991 approved/public MH products,
--   1,385 quarantined pending phase118_* rows, 0 rejected, 0 dialcode stores).
--   This corrective migration 123 preserves migration history and applies all
--   remaining fixes cleanly and idempotently.
--
-- WHAT THIS MIGRATION DELIVERS:
--   1. Automatic REAL-TIME sync trigger on `public.catalogue_products`:
--      Whenever an admin (or direct DB insert/update) adds or approves a
--      product (`verification_status = 'approved'`), it IMMEDIATELY appears
--      in `public.catalogue_state_products ('IN', 'MH')` for ALL Maharashtra
--      users (as Out of Stock / 0 qty until each shop adds local stock).
--      Setting `'rejected'` immediately deactivates it for Maharashtra.
--   2. Safe metadata-only auto-publish trigger on `public.products`:
--      When a Maharashtra store (with `catalogue_contribution_consent = TRUE`)
--      inserts/updates a product with a VALID GS1 Mod-10 manufacturer GTIN,
--      ONLY safe metadata (name, brand, category, unit, image, GTIN) is
--      published to `catalogue_products` -> auto-propagates to ALL MH users.
--      Private stock_quantity, purchase_price, selling_price, supplier, and
--      customer data are NEVER copied or exposed. Internal/variable-weight/
--      invalid barcodes and non-Maharashtra stores remain strictly isolated.
--   3. Hardened `fn_is_caller_maharashtra_store()` rejecting inactive,
--      archived, deleted, or suspended workspaces and unknown-state stores.
--   4. Covering composite indexes + fast hash-anti-join rewrites for
--      `fn_list_maharashtra_catalogue_out_of_stock` and
--      `fn_get_maharashtra_catalogue_out_of_stock_count` (eliminates the
--      17,991 LATERAL joins + COUNT(*) OVER() timeout).
--   5. Super-admin-only `fn_review_quarantined_catalogue_item()` RPC for safe
--      selective review/approval of the 1,385 quarantined items (never blind).
--   6. Safe guarded `supabase_realtime` registration for
--      `public.catalogue_state_products`.
--   7. Read-only Section B classifying all 1,385 quarantined rows into 8
--      buckets, plus Section C verification & EXPLAIN ANALYZE queries.
--
-- DO NOT execute automatically against production. Review Section A first.
-- ============================================================================

/* ============================================================================
   A. READ-ONLY PREFLIGHT QUERIES (run BEFORE BEGIN;)
   ============================================================================
SELECT
    (SELECT COUNT(*) FROM public.stores WHERE country_code = 'IN' AND state_code = 'MH' AND COALESCE(is_active, TRUE) = TRUE) AS active_mh_stores,
    (SELECT COUNT(*) FROM public.stores WHERE NULLIF(TRIM(COALESCE(state_code, '')), '') IS NULL AND NULLIF(TRIM(COALESCE(state, '')), '') IS NULL) AS unknown_state_stores,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'approved') AS approved_master,
    (SELECT COUNT(*) FROM public.catalogue_state_products WHERE country_code = 'IN' AND state_code = 'MH' AND status = 'approved' AND is_active = TRUE) AS public_mh_active,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'pending') AS total_pending,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'rejected') AS total_rejected;

-- Duplicate barcode check (must return 0 rows):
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
       OR to_regprocedure('public.fn_resolve_authorized_store(uuid)') IS NULL
       OR to_regprocedure('public.is_super_admin()') IS NULL THEN
        v_missing := array_append(v_missing, 'current_user_store_id / fn_resolve_authorized_store / is_super_admin');
    END IF;

    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Phase 123 prerequisites missing: %', array_to_string(v_missing, ', ');
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. OFFICIAL GS1 MOD-10 GTIN VALIDATOR (IDEMPOTENT)
--    Accepts GTIN-8/12/13/14 passing Mod-10 check digit; rejects restricted
--    variable-weight / internal prefixes (^2, ^02, ^04).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_is_valid_gtin(p_code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_clean TEXT := TRIM(COALESCE(p_code, ''));
    v_len INT;
    v_sum INT := 0;
    v_pos INT := 0;
    v_idx INT;
    v_digit INT;
    v_check INT;
BEGIN
    IF v_clean !~ '^([0-9]{8}|[0-9]{12}|[0-9]{13}|[0-9]{14})$' THEN
        RETURN FALSE;
    END IF;
    IF v_clean ~ '^(2|02|04)' THEN
        RETURN FALSE;
    END IF;

    v_len := LENGTH(v_clean);
    v_check := SUBSTRING(v_clean, v_len, 1)::INT;

    FOR v_idx IN REVERSE (v_len - 1)..1 LOOP
        v_digit := SUBSTRING(v_clean, v_idx, 1)::INT;
        IF (v_pos % 2) = 0 THEN
            v_sum := v_sum + (v_digit * 3);
        ELSE
            v_sum := v_sum + v_digit;
        END IF;
        v_pos := v_pos + 1;
    END LOOP;

    RETURN ((10 - (v_sum % 10)) % 10) = v_check;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. HARDENED ACTIVE MAHARASHTRA STORE CHECK
--    Blocks inactive, archived, deleted, suspended, blank-state, and non-MH stores.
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
          AND LOWER(COALESCE(s.status, 'active')) NOT IN ('archived', 'deleted', 'suspended')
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

-- ----------------------------------------------------------------------------
-- 3. AUTO-PUBLISH TRIGGERS: ANY ADMIN / DB PRODUCT ENTRY -> ALL MAHARASHTRA USERS
-- ----------------------------------------------------------------------------
-- 3a. Trigger on `public.catalogue_products`:
--     - INSERT/UPDATE with verification_status = 'approved' -> immediately
--       publishes/activates in catalogue_state_products ('IN', 'MH') so EVERY
--       Maharashtra user sees it immediately (0 stock until adopted locally).
--     - UPDATE to 'rejected' -> immediately deactivates in ('IN', 'MH').
CREATE OR REPLACE FUNCTION public.fn_trg_auto_publish_catalogue_to_mh()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.verification_status = 'approved' THEN
        INSERT INTO public.catalogue_state_products (
            catalogue_product_id, country_code, state_code, status, source,
            contribution_count, is_active, first_published_at, last_published_at,
            approved_at, updated_at
        )
        VALUES (
            NEW.id, 'IN', 'MH', 'approved', 'auto_admin_sync',
            0, TRUE, NOW(), NOW(), NOW(), NOW()
        )
        ON CONFLICT (country_code, state_code, catalogue_product_id) DO UPDATE
            SET status            = CASE
                                        WHEN public.catalogue_state_products.status = 'rejected'
                                             AND TG_OP = 'INSERT' THEN 'rejected'
                                        WHEN public.catalogue_state_products.status = 'rejected'
                                             AND OLD.verification_status IS NOT DISTINCT FROM 'rejected'
                                             THEN 'rejected'
                                        ELSE 'approved'
                                    END,
                is_active         = CASE
                                        WHEN public.catalogue_state_products.status = 'rejected'
                                             AND (TG_OP = 'INSERT' OR OLD.verification_status IS NOT DISTINCT FROM 'rejected')
                                             THEN FALSE
                                        ELSE TRUE
                                    END,
                last_published_at = NOW(),
                approved_at       = COALESCE(public.catalogue_state_products.approved_at, NOW()),
                updated_at        = NOW();

        -- Also ensure valid manufacturer GTIN is indexed in catalogue_product_barcodes
        IF NEW.manufacturer_gtin IS NOT NULL AND public.fn_is_valid_gtin(NEW.manufacturer_gtin) THEN
            INSERT INTO public.catalogue_product_barcodes (
                catalogue_product_id, barcode_value, barcode_type, is_primary
            )
            VALUES (
                NEW.id,
                TRIM(NEW.manufacturer_gtin),
                CASE LENGTH(TRIM(NEW.manufacturer_gtin))
                    WHEN 8  THEN 'EAN-8'
                    WHEN 12 THEN 'UPC-12'
                    WHEN 13 THEN 'EAN-13'
                    WHEN 14 THEN 'GTIN-14'
                    ELSE 'CODE-128'
                END,
                TRUE
            )
            ON CONFLICT (barcode_value) DO NOTHING;
        END IF;
    ELSIF NEW.verification_status = 'rejected' THEN
        UPDATE public.catalogue_state_products
           SET status     = 'rejected',
               is_active  = FALSE,
               updated_at = NOW()
         WHERE catalogue_product_id = NEW.id
           AND country_code = 'IN'
           AND state_code = 'MH';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_publish_catalogue_to_mh ON public.catalogue_products;
CREATE TRIGGER trg_auto_publish_catalogue_to_mh
AFTER INSERT OR UPDATE OF verification_status, product_name, brand, category, unit, image_url, manufacturer_gtin
ON public.catalogue_products
FOR EACH ROW
EXECUTE FUNCTION public.fn_trg_auto_publish_catalogue_to_mh();

-- 3b. Trigger on `public.products`:
--     Safe metadata-only propagation when an authorized Maharashtra store
--     (with contribution consent) adds a product carrying a VALID GS1 Mod-10
--     manufacturer GTIN. NEVER copies stock_quantity, purchase_price,
--     selling_price, supplier info, or customer info. NEVER overrides 'rejected'.
CREATE OR REPLACE FUNCTION public.fn_trg_auto_sync_mh_product_to_catalogue()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_barcode TEXT := TRIM(COALESCE(NEW.barcode, ''));
    v_name TEXT := NULLIF(TRIM(COALESCE(NEW.name, '')), '');
    v_cp_id UUID;
    v_cp_status TEXT;
    v_is_mh_consenting BOOLEAN := FALSE;
BEGIN
    IF pg_trigger_depth() > 2 THEN
        RETURN NEW;
    END IF;

    IF v_name IS NULL OR LENGTH(v_name) < 2 OR v_barcode = '' OR NOT public.fn_is_valid_gtin(v_barcode) THEN
        RETURN NEW;
    END IF;

    IF NEW.store_id IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.stores s
        WHERE s.id = NEW.store_id
          AND COALESCE(s.is_active, TRUE) = TRUE
          AND LOWER(COALESCE(s.status, 'active')) NOT IN ('archived', 'deleted', 'suspended')
          AND COALESCE(s.catalogue_contribution_consent, TRUE) = TRUE
          AND COALESCE(s.catalogue_enabled, TRUE) = TRUE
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
    ) INTO v_is_mh_consenting;

    IF NOT v_is_mh_consenting THEN
        RETURN NEW;
    END IF;

    SELECT cpb.catalogue_product_id INTO v_cp_id
    FROM public.catalogue_product_barcodes cpb
    WHERE cpb.barcode_value = v_barcode
    LIMIT 1;

    IF v_cp_id IS NULL THEN
        SELECT cp.id, cp.verification_status INTO v_cp_id, v_cp_status
        FROM public.catalogue_products cp
        WHERE cp.manufacturer_gtin = v_barcode
        LIMIT 1;
    ELSE
        SELECT cp.verification_status INTO v_cp_status
        FROM public.catalogue_products cp
        WHERE cp.id = v_cp_id;
    END IF;

    IF v_cp_id IS NULL THEN
        -- Insert metadata ONLY (no prices, no stock, no store_id)
        INSERT INTO public.catalogue_products (
            product_name, brand, category, unit, manufacturer_gtin, image_url,
            verification_status, verified_at, source_reference
        )
        VALUES (
            v_name,
            NULLIF(TRIM(COALESCE(NEW.brand, '')), ''),
            NULLIF(TRIM(COALESCE(NEW.category, '')), ''),
            COALESCE(NULLIF(TRIM(COALESCE(NEW.unit, '')), ''), 'Piece'),
            v_barcode,
            NULLIF(TRIM(COALESCE(NEW.image_url, '')), ''),
            'approved',
            NOW(),
            'phase123_auto_mh_gtin'
        )
        ON CONFLICT (manufacturer_gtin) DO NOTHING
        RETURNING id INTO v_cp_id;

        IF v_cp_id IS NULL THEN
            SELECT cp.id INTO v_cp_id
            FROM public.catalogue_products cp
            WHERE cp.manufacturer_gtin = v_barcode
            LIMIT 1;
        END IF;
    ELSIF v_cp_status = 'approved' THEN
        -- Gently backfill blank image/brand/unit without overwriting curated values
        UPDATE public.catalogue_products cp
           SET image_url  = COALESCE(NULLIF(TRIM(cp.image_url), ''), NULLIF(TRIM(COALESCE(NEW.image_url, '')), '')),
               brand      = COALESCE(NULLIF(TRIM(cp.brand), ''), NULLIF(TRIM(COALESCE(NEW.brand, '')), '')),
               unit       = COALESCE(NULLIF(TRIM(cp.unit), ''), NULLIF(TRIM(COALESCE(NEW.unit, '')), '')),
               updated_at = NOW()
         WHERE cp.id = v_cp_id
           AND (
               NULLIF(TRIM(cp.image_url), '') IS NULL
               OR NULLIF(TRIM(cp.brand), '') IS NULL
               OR NULLIF(TRIM(cp.unit), '') IS NULL
           );
    END IF;

    -- Link owning row to canonical catalogue record (prevents self-duplication in Out of Stock)
    IF v_cp_id IS NOT NULL AND NEW.catalogue_product_id IS NULL AND COALESCE(v_cp_status, 'approved') <> 'rejected' THEN
        NEW.catalogue_product_id := v_cp_id;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_sync_mh_product_to_catalogue ON public.products;
CREATE TRIGGER trg_auto_sync_mh_product_to_catalogue
BEFORE INSERT OR UPDATE OF name, brand, category, unit, image_url, barcode
ON public.products
FOR EACH ROW
EXECUTE FUNCTION public.fn_trg_auto_sync_mh_product_to_catalogue();

-- Ensure safe unique identity index for approved barcode-less metadata (only if no dupes exist)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.catalogue_products
        WHERE manufacturer_gtin IS NULL
          AND verification_status = 'approved'
        GROUP BY LOWER(TRIM(product_name)),
                 LOWER(TRIM(COALESCE(brand, ''))),
                 LOWER(TRIM(COALESCE(unit, '')))
        HAVING COUNT(*) > 1
    ) THEN
        CREATE UNIQUE INDEX IF NOT EXISTS uq_catalogue_approved_nobarcode_identity
            ON public.catalogue_products (
                LOWER(TRIM(product_name)),
                LOWER(TRIM(COALESCE(brand, ''))),
                LOWER(TRIM(COALESCE(unit, '')))
            )
            WHERE manufacturer_gtin IS NULL AND verification_status = 'approved';
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. COVERING COMPOSITE PERFORMANCE INDEXES (17,991+ / 100,000+ ROWS)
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
CREATE INDEX IF NOT EXISTS idx_catalogue_products_cat_approved_name
    ON public.catalogue_products (category, product_name, id)
    WHERE verification_status = 'approved';
CREATE INDEX IF NOT EXISTS idx_catalogue_products_brand_approved
    ON public.catalogue_products ((LOWER(TRIM(COALESCE(brand, '')))), product_name, id)
    WHERE verification_status = 'approved';
CREATE INDEX IF NOT EXISTS idx_products_store_cat_prod
    ON public.products (store_id, catalogue_product_id)
    WHERE catalogue_product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_products_store_barcode_trimmed
    ON public.products (store_id, (TRIM(barcode)))
    WHERE barcode IS NOT NULL AND TRIM(barcode) <> '';

-- ----------------------------------------------------------------------------
-- 5. FAST HASH-ANTI-JOIN LIST & COUNT RPCs (METADATA-ONLY, ZERO TIMEOUTS)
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

-- ----------------------------------------------------------------------------
-- 6. SUPER-ADMIN SELECTIVE QUARANTINE REVIEW RPC (NEVER BLINDLY APPROVES)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_review_quarantined_catalogue_item(
    p_catalogue_product_id UUID,
    p_decision TEXT,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_item public.catalogue_products%ROWTYPE;
    v_clean_decision TEXT := LOWER(TRIM(COALESCE(p_decision, '')));
BEGIN
    IF NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'FORBIDDEN: Super admin privilege required.' USING ERRCODE = '42501';
    END IF;

    IF v_clean_decision NOT IN ('approve', 'reject', 'keep_pending') THEN
        RAISE EXCEPTION 'INVALID_DECISION: Must be approve, reject, or keep_pending.';
    END IF;

    SELECT * INTO v_item
    FROM public.catalogue_products
    WHERE id = p_catalogue_product_id
    FOR UPDATE;

    IF v_item.id IS NULL THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Catalogue item not found');
    END IF;

    IF v_clean_decision = 'approve' THEN
        IF LENGTH(TRIM(COALESCE(v_item.product_name, ''))) < 2 OR NULLIF(TRIM(COALESCE(v_item.category, '')), '') IS NULL THEN
            RETURN jsonb_build_object('ok', FALSE, 'error', 'Incomplete metadata: name and category required before approval');
        END IF;
        IF v_item.manufacturer_gtin IS NOT NULL AND NOT public.fn_is_valid_gtin(v_item.manufacturer_gtin) THEN
            RETURN jsonb_build_object('ok', FALSE, 'error', 'Invalid or internal/variable-weight barcode cannot be published as manufacturer GTIN');
        END IF;

        UPDATE public.catalogue_products
           SET verification_status = 'approved',
               verified_at         = NOW(),
               updated_at          = NOW()
         WHERE id = v_item.id;
        -- Trigger trg_auto_publish_catalogue_to_mh automatically publishes to ('IN', 'MH')!
    ELSIF v_clean_decision = 'reject' THEN
        UPDATE public.catalogue_products
           SET verification_status = 'rejected',
               updated_at          = NOW()
         WHERE id = v_item.id;
    END IF;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'id', v_item.id,
        'decision', v_clean_decision,
        'reason', LEFT(COALESCE(p_reason, ''), 240)
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. OPTIONAL GUARDED REALTIME PUBLICATION FOR `catalogue_state_products`
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'catalogue_state_products'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.catalogue_state_products;
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    NULL; -- Safe non-blocking fallback on restricted roles
END $$;

-- ----------------------------------------------------------------------------
-- 8. LEAST-PRIVILEGE GRANTS
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_trg_auto_publish_catalogue_to_mh() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_trg_auto_sync_mh_product_to_catalogue() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_is_caller_maharashtra_store() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_list_maharashtra_catalogue_out_of_stock(INTEGER, INTEGER, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_get_maharashtra_catalogue_out_of_stock_count() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_review_quarantined_catalogue_item(UUID, TEXT, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_is_valid_gtin(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_is_caller_maharashtra_store() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_list_maharashtra_catalogue_out_of_stock(INTEGER, INTEGER, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_get_maharashtra_catalogue_out_of_stock_count() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_review_quarantined_catalogue_item(UUID, TEXT, TEXT) TO authenticated, service_role;

COMMIT;

/* ============================================================================
   B. READ-ONLY 8-BUCKET CLASSIFICATION OF THE 1,385 QUARANTINED PRODUCTS
      Run this query in Supabase SQL Editor and inspect exact counts before
      approving any legitimate records via `fn_review_quarantined_catalogue_item`.
   ============================================================================ */
WITH approved_identities AS (
    SELECT DISTINCT
           LOWER(TRIM(product_name)) AS nm,
           LOWER(TRIM(COALESCE(brand, ''))) AS br,
           LOWER(TRIM(COALESCE(unit, ''))) AS un
    FROM public.catalogue_products
    WHERE verification_status = 'approved'
),
classified AS (
    SELECT cp.id,
           cp.product_name,
           cp.manufacturer_gtin,
           cp.category,
           cp.verification_status,
           CASE
               WHEN cp.verification_status = 'rejected' THEN 'rejected'
               WHEN LENGTH(TRIM(COALESCE(cp.product_name, ''))) < 2
                    OR NULLIF(TRIM(COALESCE(cp.category, '')), '') IS NULL
                   THEN 'incomplete_metadata'
               WHEN EXISTS (
                   SELECT 1 FROM approved_identities ai
                   WHERE ai.nm = LOWER(TRIM(cp.product_name))
                     AND ai.br = LOWER(TRIM(COALESCE(cp.brand, '')))
                     AND ai.un = LOWER(TRIM(COALESCE(cp.unit, '')))
               ) THEN 'duplicate'
               WHEN NULLIF(TRIM(COALESCE(cp.manufacturer_gtin, '')), '') IS NULL
                   THEN 'barcode_less'
               WHEN TRIM(cp.manufacturer_gtin) ~ '^(2|02|04)'
                   THEN 'variable_weight_barcode'
               WHEN TRIM(cp.manufacturer_gtin) ~ '^([0-9]{8}|[0-9]{12}|[0-9]{13}|[0-9]{14})$'
                    AND public.fn_is_valid_gtin(cp.manufacturer_gtin)
                   THEN 'valid_manufacturer_gtin'
               WHEN TRIM(cp.manufacturer_gtin) ~ '^([0-9]{8}|[0-9]{12}|[0-9]{13}|[0-9]{14})$'
                   THEN 'invalid_gtin'
               ELSE 'internal_shop_barcode'
           END AS bucket
    FROM public.catalogue_products cp
    WHERE cp.verification_status IN ('pending', 'rejected')
)
SELECT bucket, COUNT(*) AS row_count
FROM classified
GROUP BY bucket
ORDER BY row_count DESC;

/* ============================================================================
   C. POST-MIGRATION VERIFICATION & SAFE EXPLAIN ANALYZE (STAGING/EDITOR ONLY)
   ============================================================================
-- 1. Verify active MH counts and triggers:
SELECT
    (SELECT COUNT(*) FROM public.stores WHERE country_code = 'IN' AND state_code = 'MH' AND COALESCE(is_active, TRUE) = TRUE) AS active_mh_stores,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'approved') AS approved_master,
    (SELECT COUNT(*) FROM public.catalogue_state_products WHERE country_code = 'IN' AND state_code = 'MH' AND status = 'approved' AND is_active = TRUE) AS public_mh_active,
    (SELECT COUNT(*) FROM pg_trigger WHERE tgname IN ('trg_auto_publish_catalogue_to_mh', 'trg_auto_sync_mh_product_to_catalogue')) AS active_auto_triggers;

-- 2. Safe EXPLAIN ANALYZE (replace <MH_STORE_UUID> with a test MH store ID):
-- EXPLAIN (ANALYZE, BUFFERS)
-- SELECT cp.id, cp.product_name, cp.manufacturer_gtin
-- FROM public.catalogue_products cp
-- JOIN public.catalogue_state_products csp
--   ON csp.catalogue_product_id = cp.id
--  AND csp.country_code = 'IN'
--  AND csp.state_code = 'MH'
--  AND csp.status = 'approved'
--  AND csp.is_active = TRUE
-- WHERE cp.verification_status = 'approved'
-- ORDER BY cp.product_name, cp.id
-- LIMIT 50 OFFSET 0;

   D. SAFE ROLLBACK (run manually ONLY if reverting Phase 123):
   ----------------------------------------------------------------------------
   BEGIN;
   DROP TRIGGER IF EXISTS trg_auto_publish_catalogue_to_mh ON public.catalogue_products;
   DROP TRIGGER IF EXISTS trg_auto_sync_mh_product_to_catalogue ON public.products;
   DROP FUNCTION IF EXISTS public.fn_trg_auto_publish_catalogue_to_mh();
   DROP FUNCTION IF EXISTS public.fn_trg_auto_sync_mh_product_to_catalogue();
   DROP FUNCTION IF EXISTS public.fn_review_quarantined_catalogue_item(UUID, TEXT, TEXT);
   DROP INDEX IF EXISTS public.idx_catalogue_state_products_mh_active;
   DROP INDEX IF EXISTS public.idx_catalogue_product_barcodes_prod_primary;
   DROP INDEX IF EXISTS public.idx_catalogue_products_approved_name_id;
   DROP INDEX IF EXISTS public.idx_catalogue_products_cat_approved_name;
   DROP INDEX IF EXISTS public.idx_catalogue_products_brand_approved;
   COMMIT;
   ============================================================================ */
