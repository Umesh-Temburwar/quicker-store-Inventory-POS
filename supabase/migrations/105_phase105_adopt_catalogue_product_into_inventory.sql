-- ============================================================================
-- PHASE 105 — ADOPT CATALOGUE / DATABASE PRODUCT INTO STORE INVENTORY
-- File: supabase/migrations/105_phase105_adopt_catalogue_product_into_inventory.sql
-- ============================================================================
-- PREREQUISITE: Phase 102, Phase 103 and Phase 104 are ALREADY APPLIED.
--   (This migration re-uses public.fn_resolve_authorized_store(UUID) from 104.)
--
-- CONTEXT / PROBLEM:
--   Phase 104 lets EVERY authenticated user discover ALL database products by
--   scanning a barcode or searching (own store + global shared catalogue).
--   However, a catalogue item is NOT a real tenant `products` row — its id is a
--   `catalogue_products.id` with no store, zero stock and no FK in this store.
--   The existing stock-in flow (addStockEntries / fn_record_stock_inward /
--   batches) operates on a REAL tenant `products.id`, so a brand-new user could
--   NOT stock-in a scanned database/catalogue barcode.
--
-- GOAL:
--   A new user scans a barcode that only exists in the shared database
--   catalogue and must be able to STOCK-IN that product into THEIR OWN shop.
--
-- SOLUTION — new SECURITY DEFINER RPC:
--   public.fn_adopt_catalogue_product_into_store(...)
--     * Resolves + validates the caller's authorized store (NEVER trusts client).
--     * Resolves the APPROVED catalogue product (by catalogue id OR barcode).
--     * If this store already owns the same barcode / catalogue mapping, the
--       EXISTING tenant product id is returned (idempotent, no duplicates).
--     * Otherwise creates a real, store-scoped `products` row (store_id set),
--       records `products.catalogue_product_id` and lets the Phase 65/87 trigger
--       sync the barcode into `product_barcodes` (store-scoped).
--     * RETURNS the REAL tenant `products.id` (JSONB) so the existing stock-in
--       flow works completely unchanged.
--
-- SECURITY:
--   * Store resolved via public.fn_resolve_authorized_store(NULL): missing or
--     cross-tenant store context is REJECTED with ERRCODE 42501.
--   * PUBLIC / anon EXECUTE revoked; EXECUTE granted to `authenticated` only.
--
-- SAFE / IDEMPOTENT: CREATE OR REPLACE only. No table recreate, no backfill,
--   no row mutation/deletion of existing products, barcodes or inventory.
--   Safe to run multiple times.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. AUTHORIZATION HELPER (self-sufficient — identical to Phase 104)
--    Ensures Phase 105 can run even if Phase 104 was not applied yet.
--    CREATE OR REPLACE keeps it 100% compatible with Phase 104 (idempotent).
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
-- 1. ADOPT RPC — materialise an approved catalogue product into caller's store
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
    --     store_id passed explicitly (Phase 87 BEFORE-INSERT trigger would also
    --     auto-assign it). The Phase 65/87 trigger auto-syncs `barcode` into
    --     `product_barcodes` with ON CONFLICT (store_id, barcode).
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
-- 2. PERMISSIONS — authenticated ONLY (revoke PUBLIC / anon)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_adopt_catalogue_product_into_store(UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_adopt_catalogue_product_into_store(UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated;

COMMIT;

-- ============================================================================
-- VERIFICATION (run manually after COMMIT)
-- ============================================================================
-- 1) Function exists:
--    SELECT proname, pg_get_function_identity_arguments(oid)
--    FROM pg_proc WHERE proname = 'fn_adopt_catalogue_product_into_store';
--
-- 2) Smoke test (replace with a REAL approved catalogue barcode):
--    SELECT public.fn_adopt_catalogue_product_into_store(p_barcode => '8901234567890');
--    -- Expect: {"product_id": "...", "created": true/false, "barcode": "..."}
--    -- Running it twice must return the SAME product_id with created = false.
--
-- 3) Confirm the adopted row is store-scoped and catalogue-linked:
--    SELECT id, store_id, name, barcode, catalogue_product_id, stock_quantity
--    FROM public.products
--    WHERE catalogue_product_id IS NOT NULL
--    ORDER BY created_at DESC LIMIT 5;
--
-- 4) Confirm the barcode got synced (store-scoped):
--    SELECT store_id, product_id, barcode FROM public.product_barcodes
--    WHERE barcode = '8901234567890';
-- ============================================================================
