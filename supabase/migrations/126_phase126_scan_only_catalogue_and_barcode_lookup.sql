-- ============================================================================
-- PHASE 126 — SCAN-ONLY SHARED CATALOGUE LOOKUP & GTIN NORMALIZATION HARDENING
-- File: supabase/migrations/126_phase126_scan_only_catalogue_and_barcode_lookup.sql
-- ============================================================================
-- PURPOSE:
--   Pairs with the frontend change that removes the 17,991 shared Maharashtra
--   database catalogue rows from the Out of Stock list (Out of Stock now shows
--   ONLY the shop's own products with stock_quantity <= 0). Shared state
--   catalogue products appear ONLY when a barcode is scanned (or looked up by
--   exact barcode), with full Stock-In / Adopt support.
--
-- FIXES IN THIS MIGRATION:
--   1. Adds `public.fn_barcode_lookup_candidates(p_barcode TEXT)`:
--      - Strips whitespace/hyphens and uppercases.
--      - Rejects empty / all-zero strings (prevents bogus '' matches).
--      - Emits GTIN-8 / UPC-A (12) / EAN-13 (13) / GTIN-14 (14) zero-padded
--        and leading-zero-stripped variants so ALL scan formats match reliably.
--   2. Hardens `public.fn_store_state_scope(p_store_id UUID)`:
--      - Normalizes legacy India dial codes ('+91', '91', '0091', 'IND',
--        'INDIA') -> 'IN' and explicit Maharashtra spellings -> 'MH'.
--      - Resolves ISO state_code from `public.catalogue_states` aliases when
--        blank (NEVER assigns unknown-state stores to Maharashtra).
--      - Excludes inactive, archived, deleted, or suspended stores.
--   3. Rebuilds `public.fn_lookup_global_product(p_barcode TEXT, p_store_id UUID)`:
--      - Priority 1: caller store's `public.product_barcodes` (includes
--        out-of-stock & inactive shop products so they can be restocked!).
--      - Priority 2: caller store's `public.products` (normalized match).
--      - Priority 3: approved `public.catalogue_product_barcodes` strictly in
--        the caller's authorized state (returns actual `cp.unit`, 0 stock,
--        NULL prices — ZERO private prices/stock/supplier/customer leakage).
--      - Priority 4: approved `public.catalogue_products.manufacturer_gtin`
--        strictly in the caller's authorized state (normalized match).
--   4. Hardens `public.fn_adopt_catalogue_product_into_store(...)`:
--      - Matches scanned barcodes using `fn_barcode_lookup_candidates()` so
--        leading-zero differences (UPC-12 <-> EAN-13 <-> GTIN-14) adopt cleanly.
--      - Uses hardened `fn_store_state_scope()` & preserves `cp.unit`.
--   5. Adds safe functional lookup indexes + idempotent barcode index backfill
--      for approved `catalogue_products` carrying a valid GS1 GTIN (uses
--      Phase 124 `fn_is_valid_gtin()` when present).
--
-- DEPENDENCIES:
--   Requires Phases 102–113 + Phase 122 (recommended: after 124 & 125).
--   Does NOT modify or drop earlier migrations or tables.
--   DO NOT execute automatically against production — run Section A first.
-- ============================================================================

/* ============================================================================
   A. READ-ONLY PREFLIGHT QUERIES (run BEFORE BEGIN;)
   ============================================================================
-- 1. Check approved MH catalogue coverage in `catalogue_product_barcodes`:
SELECT
    COUNT(*) AS approved_mh_active,
    COUNT(*) FILTER (
        WHERE NULLIF(TRIM(COALESCE(cp.manufacturer_gtin, '')), '') IS NOT NULL
    ) AS with_manufacturer_gtin,
    COUNT(*) FILTER (
        WHERE EXISTS (
            SELECT 1 FROM public.catalogue_product_barcodes cpb
            WHERE cpb.catalogue_product_id = cp.id
        )
    ) AS indexed_in_barcode_table,
    COUNT(*) FILTER (
        WHERE NULLIF(TRIM(COALESCE(cp.manufacturer_gtin, '')), '') IS NOT NULL
          AND NOT EXISTS (
              SELECT 1 FROM public.catalogue_product_barcodes cpb
              WHERE cpb.catalogue_product_id = cp.id
          )
    ) AS gtin_missing_from_barcode_table
FROM public.catalogue_products cp
JOIN public.catalogue_state_products csp
  ON csp.catalogue_product_id = cp.id
 AND csp.country_code = 'IN'
 AND csp.state_code = 'MH'
 AND csp.status = 'approved'
 AND csp.is_active = TRUE
WHERE cp.verification_status = 'approved';

-- 2. Check store country_code / state_code normalization across active stores:
SELECT COALESCE(NULLIF(UPPER(TRIM(country_code)), ''), '(blank)') AS country_code,
       COALESCE(NULLIF(UPPER(TRIM(state_code)), ''), '(blank)') AS state_code,
       COUNT(*) AS store_count
FROM public.stores
WHERE COALESCE(is_active, TRUE) = TRUE
GROUP BY 1, 2
ORDER BY store_count DESC;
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
    IF to_regclass('public.product_barcodes') IS NULL THEN
        v_missing := array_append(v_missing, 'public.product_barcodes');
    END IF;
    IF to_regclass('public.catalogue_products') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_products');
    END IF;
    IF to_regclass('public.catalogue_product_barcodes') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_product_barcodes');
    END IF;
    IF to_regclass('public.catalogue_states') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_states');
    END IF;
    IF to_regclass('public.catalogue_state_products') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_state_products');
    END IF;
    IF to_regprocedure('public.fn_resolve_authorized_store(uuid)') IS NULL THEN
        v_missing := array_append(v_missing, 'public.fn_resolve_authorized_store(uuid)');
    END IF;

    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Phase 126 prerequisites missing: %', array_to_string(v_missing, ', ');
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. NORMALIZED GTIN / BARCODE CANDIDATE GENERATOR (GTIN-8/12/13/14 + ALPHANUM)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_barcode_lookup_candidates(p_barcode TEXT)
RETURNS TEXT[]
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_clean   TEXT;
    v_no_zero TEXT;
    v_out     TEXT[] := ARRAY[]::TEXT[];
    v_len     INT;
BEGIN
    v_clean := UPPER(REGEXP_REPLACE(TRIM(COALESCE(p_barcode, '')), '[\s\-]+', '', 'g'));
    IF v_clean = '' THEN
        RETURN ARRAY[]::TEXT[];
    END IF;

    v_out := array_append(v_out, v_clean);

    -- For numeric barcodes, handle leading-zero / UPC-A <-> EAN-13 <-> GTIN-14 variants
    IF v_clean ~ '^[0-9]+$' THEN
        v_no_zero := NULLIF(LTRIM(v_clean, '0'), '');
        IF v_no_zero IS NULL THEN
            -- Reject all-zero codes such as '00000000'
            RETURN ARRAY[]::TEXT[];
        END IF;

        IF NOT (v_no_zero = ANY(v_out)) THEN
            v_out := array_append(v_out, v_no_zero);
        END IF;

        IF NOT ('0' || v_clean = ANY(v_out)) AND LENGTH(v_clean) < 14 THEN
            v_out := array_append(v_out, '0' || v_clean);
        END IF;
        IF NOT ('00' || v_clean = ANY(v_out)) AND LENGTH(v_clean) < 13 THEN
            v_out := array_append(v_out, '00' || v_clean);
        END IF;

        v_len := LENGTH(v_no_zero);
        IF v_len <= 8 AND NOT (LPAD(v_no_zero, 8, '0') = ANY(v_out)) THEN
            v_out := array_append(v_out, LPAD(v_no_zero, 8, '0'));
        END IF;
        IF v_len <= 12 AND NOT (LPAD(v_no_zero, 12, '0') = ANY(v_out)) THEN
            v_out := array_append(v_out, LPAD(v_no_zero, 12, '0'));
        END IF;
        IF v_len <= 13 AND NOT (LPAD(v_no_zero, 13, '0') = ANY(v_out)) THEN
            v_out := array_append(v_out, LPAD(v_no_zero, 13, '0'));
        END IF;
        IF v_len <= 14 AND NOT (LPAD(v_no_zero, 14, '0') = ANY(v_out)) THEN
            v_out := array_append(v_out, LPAD(v_no_zero, 14, '0'));
        END IF;
    END IF;

    RETURN v_out;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. HARDENED STORE STATE SCOPE (NORMALIZES '+91' / BLANK state_code, NO GUESSING)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_store_state_scope(p_store_id UUID)
RETURNS TABLE (country_code TEXT, state_code TEXT, state_name TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cc         TEXT;
    v_country    TEXT;
    v_sc         TEXT;
    v_state_norm TEXT;
    v_state_raw  TEXT;
    v_is_active  BOOLEAN;
    v_status     TEXT;
    v_name       TEXT;
BEGIN
    SELECT
        UPPER(TRIM(COALESCE(s.country_code, ''))),
        LOWER(TRIM(COALESCE(s.country, ''))),
        UPPER(TRIM(COALESCE(s.state_code, ''))),
        LOWER(REGEXP_REPLACE(TRIM(COALESCE(s.state, '')), '\s+', ' ', 'g')),
        NULLIF(TRIM(COALESCE(s.state, '')), ''),
        COALESCE(s.is_active, TRUE),
        LOWER(COALESCE(s.status, 'active'))
      INTO v_cc, v_country, v_sc, v_state_norm, v_state_raw, v_is_active, v_status
    FROM public.stores s
    WHERE s.id = p_store_id;

    IF NOT FOUND OR NOT v_is_active OR v_status IN ('archived', 'deleted', 'suspended') THEN
        RETURN;
    END IF;

    -- Normalize legacy India dial codes / variants to ISO 'IN'
    IF v_cc IN ('+91', '91', '0091', 'IND', 'INDIA')
       OR (v_cc = '' AND v_country IN ('', 'india', 'in', 'ind')) THEN
        v_cc := 'IN';
    END IF;

    -- Normalize explicit Maharashtra spellings ONLY (never guess blank states!)
    IF v_cc = 'IN' AND (
        v_sc = 'MH'
        OR v_state_norm IN ('maharashtra', 'maharastra', 'mh', 'mh - maharashtra')
    ) THEN
        v_sc := 'MH';
    ELSIF v_cc = 'IN' AND v_sc = '' AND v_state_norm <> '' THEN
        SELECT cs.state_code, cs.state_name
          INTO v_sc, v_name
        FROM public.catalogue_states cs
        WHERE cs.country_code = 'IN'
          AND cs.is_active = TRUE
          AND (
              LOWER(cs.state_name) = v_state_norm
              OR LOWER(cs.state_code) = v_state_norm
              OR EXISTS (
                  SELECT 1 FROM unnest(cs.aliases) AS a
                  WHERE LOWER(TRIM(a)) = v_state_norm
              )
          )
        LIMIT 1;
    END IF;

    IF v_sc IS NULL OR v_sc = '' THEN
        RETURN;
    END IF;

    IF v_name IS NULL THEN
        SELECT cs.state_name INTO v_name
        FROM public.catalogue_states cs
        WHERE cs.country_code = v_cc
          AND cs.state_code = v_sc
        LIMIT 1;
    END IF;

    RETURN QUERY SELECT v_cc, v_sc, COALESCE(v_name, v_state_raw, v_sc);
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. FAST NORMALIZED BARCODE INDEXES + BACKFILL OF MISSING GTIN INDEX ENTRIES
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_catalogue_product_barcodes_norm
    ON public.catalogue_product_barcodes (UPPER(REGEXP_REPLACE(TRIM(barcode_value), '[\s\-]+', '', 'g')));

CREATE INDEX IF NOT EXISTS idx_catalogue_products_gtin_norm
    ON public.catalogue_products (UPPER(REGEXP_REPLACE(TRIM(manufacturer_gtin), '[\s\-]+', '', 'g')))
    WHERE verification_status = 'approved' AND manufacturer_gtin IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_product_barcodes_store_norm
    ON public.product_barcodes (store_id, UPPER(REGEXP_REPLACE(TRIM(barcode), '[\s\-]+', '', 'g')));

CREATE INDEX IF NOT EXISTS idx_products_store_norm_barcode
    ON public.products (store_id, UPPER(REGEXP_REPLACE(TRIM(barcode), '[\s\-]+', '', 'g')))
    WHERE barcode IS NOT NULL AND TRIM(barcode) <> '';

-- Idempotent backfill: ensure every approved product with a valid GS1 GTIN
-- has a matching normalized row in `catalogue_product_barcodes` so scan lookup
-- hits Priority 3 reliably (never touches rejected/pending/internal SKUs).
DO $$
BEGIN
    IF to_regprocedure('public.fn_is_valid_gtin(text)') IS NOT NULL THEN
        INSERT INTO public.catalogue_product_barcodes (
            catalogue_product_id, barcode_value, barcode_type, is_primary
        )
        SELECT cp.id,
               REGEXP_REPLACE(TRIM(cp.manufacturer_gtin), '[\s\-]+', '', 'g'),
               CASE LENGTH(REGEXP_REPLACE(TRIM(cp.manufacturer_gtin), '[\s\-]+', '', 'g'))
                   WHEN 8  THEN 'EAN-8'
                   WHEN 12 THEN 'UPC-12'
                   WHEN 13 THEN 'EAN-13'
                   WHEN 14 THEN 'GTIN-14'
                   ELSE 'CODE-128'
               END,
               TRUE
        FROM public.catalogue_products cp
        WHERE cp.verification_status = 'approved'
          AND cp.manufacturer_gtin IS NOT NULL
          AND public.fn_is_valid_gtin(REGEXP_REPLACE(TRIM(cp.manufacturer_gtin), '[\s\-]+', '', 'g'))
          AND NOT EXISTS (
              SELECT 1
              FROM public.catalogue_product_barcodes cpb
              WHERE cpb.barcode_value = REGEXP_REPLACE(TRIM(cp.manufacturer_gtin), '[\s\-]+', '', 'g')
          )
        ON CONFLICT (barcode_value) DO NOTHING;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. REBUILT `public.fn_lookup_global_product`
--    Own store first (including stock = 0 / inactive so restock works!),
--    then strictly SAME-STATE approved shared catalogue (metadata only!).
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
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store    UUID;
    v_barcodes TEXT[];
    v_cc       TEXT;
    v_sc       TEXT;
BEGIN
    v_store := public.fn_resolve_authorized_store(p_store_id);
    IF v_store IS NULL THEN
        RETURN;
    END IF;

    v_barcodes := public.fn_barcode_lookup_candidates(p_barcode);
    IF cardinality(v_barcodes) = 0 THEN
        RETURN;
    END IF;

    SELECT sc.country_code, sc.state_code
      INTO v_cc, v_sc
    FROM public.fn_store_state_scope(v_store) sc;

    -- PRIORITY 1: authorized store product_barcodes (includes out-of-stock!)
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

    -- PRIORITY 2: authorized store products (includes out-of-stock!)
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

    -- PRIORITY 3 & 4: SAME-STATE approved shared catalogue ONLY (metadata only!)
    IF v_sc IS NOT NULL THEN
        RETURN QUERY
        SELECT cp.id, cp.product_name::TEXT, cpb.barcode_value::TEXT, cp.brand::TEXT, cp.category::TEXT,
               COALESCE(NULLIF(TRIM(cp.unit), ''), 'Piece')::TEXT,
               NULL::NUMERIC, NULL::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
               cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue_barcode'::TEXT
        FROM public.catalogue_product_barcodes cpb
        JOIN public.catalogue_products cp ON cp.id = cpb.catalogue_product_id
        JOIN public.catalogue_state_products csp ON csp.catalogue_product_id = cp.id
        WHERE UPPER(REGEXP_REPLACE(TRIM(cpb.barcode_value), '[\s\-]+', '', 'g')) = ANY(v_barcodes)
          AND cp.verification_status = 'approved'
          AND csp.status = 'approved'
          AND csp.is_active = TRUE
          AND csp.country_code = v_cc
          AND csp.state_code = v_sc
        ORDER BY cpb.is_primary DESC, cp.created_at DESC
        LIMIT 1;
        IF FOUND THEN RETURN; END IF;

        RETURN QUERY
        SELECT cp.id, cp.product_name::TEXT, cp.manufacturer_gtin::TEXT, cp.brand::TEXT, cp.category::TEXT,
               COALESCE(NULLIF(TRIM(cp.unit), ''), 'Piece')::TEXT,
               NULL::NUMERIC, NULL::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
               cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue'::TEXT
        FROM public.catalogue_products cp
        JOIN public.catalogue_state_products csp ON csp.catalogue_product_id = cp.id
        WHERE cp.manufacturer_gtin IS NOT NULL
          AND UPPER(REGEXP_REPLACE(TRIM(cp.manufacturer_gtin), '[\s\-]+', '', 'g')) = ANY(v_barcodes)
          AND cp.verification_status = 'approved'
          AND csp.status = 'approved'
          AND csp.is_active = TRUE
          AND csp.country_code = v_cc
          AND csp.state_code = v_sc
        ORDER BY cp.created_at DESC
        LIMIT 1;
    END IF;

    RETURN;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. HARDENED `public.fn_adopt_catalogue_product_into_store`
--    Uses normalized candidate matching + hardened state scope + `cp.unit`.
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
    v_cc         TEXT;
    v_sc         TEXT;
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

    -- STATE BOUNDARY: must be approved & active in the caller's own state!
    SELECT sc.country_code, sc.state_code INTO v_cc, v_sc
    FROM public.fn_store_state_scope(v_store) sc;

    IF v_cp_id IS NULL OR v_sc IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.catalogue_state_products csp
        WHERE csp.catalogue_product_id = v_cp_id
          AND csp.country_code = v_cc
          AND csp.state_code   = v_sc
          AND csp.status = 'approved'
          AND csp.is_active = TRUE
    ) THEN
        RAISE EXCEPTION 'Catalogue product not available in your state catalogue'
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
    v_category := COALESCE(NULLIF(TRIM(p_category), ''), v_category, 'Bakery & Extras');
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

-- ----------------------------------------------------------------------------
-- 6. LEAST-PRIVILEGE GRANTS
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_barcode_lookup_candidates(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_store_state_scope(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_lookup_global_product(TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_adopt_catalogue_product_into_store(UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_barcode_lookup_candidates(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_store_state_scope(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_lookup_global_product(TEXT, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_adopt_catalogue_product_into_store(UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated, service_role;

COMMIT;

/* ============================================================================
   B. POST-MIGRATION VERIFICATION QUERIES (read-only)
   ============================================================================ */
SELECT
    public.fn_barcode_lookup_candidates('049000042566') AS upca_variants,
    public.fn_barcode_lookup_candidates('00000000') AS zeros_must_be_empty,
    (SELECT COUNT(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN (
        'idx_catalogue_product_barcodes_norm',
        'idx_catalogue_products_gtin_norm',
        'idx_product_barcodes_store_norm',
        'idx_products_store_norm_barcode'
    )) AS new_barcode_indexes_count;

/* Test exact lookup as an authenticated MH store user (replace barcode with any MH SKU):
SELECT product_id, product_name, barcode, unit, stock_quantity, source
FROM public.fn_lookup_global_product('8901030865275', NULL);
*/

/* ============================================================================
   C. SAFE ROLLBACK (manual only)
   ----------------------------------------------------------------------------
   BEGIN;
   DROP INDEX IF EXISTS public.idx_catalogue_product_barcodes_norm;
   DROP INDEX IF EXISTS public.idx_catalogue_products_gtin_norm;
   DROP INDEX IF EXISTS public.idx_product_barcodes_store_norm;
   DROP INDEX IF EXISTS public.idx_products_store_norm_barcode;
   -- Re-apply Phase 110 definitions of fn_store_state_scope / fn_lookup_global_product
   -- / fn_adopt_catalogue_product_into_store only if needed.
   COMMIT;
   ============================================================================ */
