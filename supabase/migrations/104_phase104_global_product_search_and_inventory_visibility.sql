-- ============================================================================
-- PHASE 104 — GLOBAL PRODUCT SEARCH & INVENTORY VISIBILITY (SECURITY-HARDENED)
-- File: supabase/migrations/104_phase104_global_product_search_and_inventory_visibility.sql
-- ============================================================================
-- CONTEXT:
--   Phase 102 (global shared barcode catalogue) & Phase 103 (catalogue backfill)
--   are ALREADY APPLIED. This migration is INCREMENTAL ONLY: no table recreate,
--   no backfill, no row mutation of products / barcodes / inventory / mappings.
--
-- GOALS:
--   1. Inventory page must NOT list the whole database (frontend: own in-stock
--      only, "All" master tab removed).
--   2. Barcode scan OR text search lets EVERY authenticated user discover ALL
--      database products (own store + global shared catalogue).
--   3. Strict multi-tenant isolation with explicit authorization of p_store_id.
--
-- SECURITY HARDENING:
--   * ALL SECURITY DEFINER functions validate the caller's authorized store.
--   * Client-supplied p_store_id is NEVER trusted; cross-checked against the
--     caller's membership (profiles.store_id / current_user_store_id()).
--   * Missing/unauthorized store context is REJECTED (ERRCODE 42501), never
--     silently widened to an unrestricted cross-tenant query.
--   * PUBLIC and anon EXECUTE on all functions is REVOKED (authenticated only).
--
-- SAFE / IDEMPOTENT: CREATE OR REPLACE / IF NOT EXISTS / guarded DROP. Re-runnable.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. EXTENSION (trigram for fast ILIKE search)
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ----------------------------------------------------------------------------
-- 1. SUPPORTING INDEXES (reuse / create-if-missing)
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_catalogue_products_name_trgm
    ON public.catalogue_products USING gin (product_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_catalogue_products_brand_trgm
    ON public.catalogue_products USING gin (brand gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_catalogue_products_verification_status
    ON public.catalogue_products(verification_status);

-- ----------------------------------------------------------------------------
-- 2. AUTHORIZATION HELPER — resolve + validate the caller's store
--    - Super admin may target an explicit store.
--    - Otherwise the caller's own store is mandatory; a mismatching p_store_id
--      is rejected instead of widening the query scope.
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

-- ----------------------------------------------------------------------------
-- 3. RLS READ POLICIES (idempotent; re-asserted)
-- ----------------------------------------------------------------------------
ALTER TABLE public.catalogue_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalogue_product_barcodes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS catalogue_products_read_all ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_barcodes_read_all ON public.catalogue_product_barcodes;

CREATE POLICY catalogue_products_read_all
ON public.catalogue_products FOR SELECT
TO authenticated
USING (verification_status = 'approved');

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

-- ----------------------------------------------------------------------------
-- 4. UNIFIED BARCODE LOOKUP (authorized store first, then GLOBAL catalogue)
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
-- 5. GLOBAL PRODUCT SEARCH (own store full data + global catalogue metadata)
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
-- 6. PERMISSIONS — authenticated ONLY (revoke PUBLIC / anon)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_resolve_authorized_store(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_lookup_global_product(TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_search_global_products(TEXT, UUID, INT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_resolve_authorized_store(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_lookup_global_product(TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_search_global_products(TEXT, UUID, INT) TO authenticated;

COMMIT;
