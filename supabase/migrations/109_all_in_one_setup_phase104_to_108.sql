-- ============================================================================
-- QUIKER ERP - ALL-IN-ONE SETUP (ONE PASTE)
-- File: supabase/migrations/109_all_in_one_setup_phase104_to_108.sql
-- Contains migrations: Phase 104 -> 108 (auto-concatenated, in order).
-- Generated: 2026-12-22
-- ============================================================================
-- INCLUDED (runs in this order):
--   1) Phase 104 - Global product search + inventory visibility (read side + RLS)
--   2) Phase 105 - Adopt a catalogue product into a store's inventory
--   3) Phase 106 - Publish an unknown barcode to the shared catalogue (+ config)
--   4) Phase 107 - Location-aware global barcode catalogue (self-healing fixed)
--   5) Phase 108 - Business onboarding + location-based multi-tenant architecture
--
-- PREREQUISITES (must ALREADY be applied - the check below fails fast if not):
--   * Phase 102 - global catalogue tables (catalogue_products, catalogue_product_barcodes)
--   * Phase 98  - multi-business onboarding (stores, onboarding_drafts, business_settings, ...)
--
-- NOT INCLUDED, and why:
--   * 102_phase102_global_barcode_catalogue.sql - DESTRUCTIVE (DROP TABLE ... CASCADE).
--       One-time bootstrap, already applied. Never re-run.
--   * 103_backfill_catalogue_from_products.sql - one-time DATA backfill (plain INSERTs,
--       not idempotent). Run ONCE, separately, only if you want historical products
--       seeded into the global catalogue. Safe to skip.
--
-- HOW TO USE:
--   Supabase Dashboard -> SQL Editor -> New query -> paste this ENTIRE file -> Run.
--   All statements are idempotent / guarded, so it is safe to re-run.
--
-- DO NOT RUN: anything in supabase/rollbacks/ (those are undo scripts).
-- ============================================================================

-- ---------- PREREQUISITE CHECK (fail fast with a clear message) ----------
DO $$
BEGIN
  IF to_regclass('public.catalogue_products') IS NULL
     OR to_regclass('public.catalogue_product_barcodes') IS NULL THEN
    RAISE EXCEPTION 'PREREQ FAILED: Phase 102 not applied. Run 102_phase102_global_barcode_catalogue.sql first.';
  END IF;
  IF to_regclass('public.stores') IS NULL
     OR to_regclass('public.onboarding_drafts') IS NULL
     OR to_regclass('public.business_settings') IS NULL THEN
    RAISE EXCEPTION 'PREREQ FAILED: Phase 98 not applied. Run 98_phase98_multi_business_onboarding.sql first.';
  END IF;
END $$;

-- ============================================================================
-- BEGIN INCLUDED MIGRATIONS
-- ============================================================================

-- ============================================================================
-- SOURCE FILE: supabase\migrations\104_phase104_global_product_search_and_inventory_visibility.sql
-- ============================================================================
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


-- ============================================================================
-- SOURCE FILE: supabase\migrations\105_phase105_adopt_catalogue_product_into_inventory.sql
-- ============================================================================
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


-- ============================================================================
-- SOURCE FILE: supabase\migrations\106_phase106_publish_unknown_barcode_to_shared_catalogue.sql
-- ============================================================================
-- ============================================================================
-- PHASE 106 — CROWD-SOURCED CATALOGUE PUBLISHING (UNKNOWN BARCODE -> ALL USERS)
-- File: supabase/migrations/106_phase106_publish_unknown_barcode_to_shared_catalogue.sql
-- ============================================================================
-- PREREQUISITE: Phase 102 (global catalogue tables) is applied.
--   Phase 104 / 105 are OPTIONAL for this file (the authz helper is created here
--   too, identically, so Phase 106 is fully self-sufficient).
--
-- CONTEXT / PROBLEM:
--   Phase 104/105 let a user discover (scan/search) products from the shared
--   database and stock them in. BUT if a barcode does NOT exist anywhere in the
--   database, there was no way to CONTRIBUTE it back so OTHER users could find it.
--
-- GOAL:
--   If a product's barcode is NOT available in the database, ANY user can scan &
--   register it, and that product must become VISIBLE TO ALL USERS from the
--   shared database/catalogue.
--
-- SOLUTION — new SECURITY DEFINER RPC:
--   public.fn_publish_product_to_catalogue(...)
--     * Resolves + validates the caller's store (NEVER trusts the client).
--     * Resolves the catalogue product by barcode (then by GTIN); if unknown,
--       CREATES a new shared catalogue entry.
--     * AUTO-PUBLISHES it (verification_status = 'approved') so EVERY user can
--       immediately scan/search it (governed by public.catalogue_config).
--     * Links the barcode in catalogue_product_barcodes and writes an audit row
--       into catalogue_moderation_queue.
--     * Links the caller's own product row (if present) to the catalogue entry.
--     * Idempotent: a known barcode returns the existing catalogue id (no dupes).
--
-- CONFIG:
--   public.catalogue_config(key TEXT, value JSONB) — 'contributions_auto_publish'.
--   Default TRUE (auto-publish). Set the value to false to switch to moderation
--   ('pending' until an admin approves) WITHOUT changing any code.
--
-- SAFE / IDEMPOTENT: CREATE OR REPLACE / IF NOT EXISTS / guarded DROP.
--   No destructive change to products, barcodes, batches or inventory.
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
            'Phase 106 requires the global catalogue tables. Run 102_phase102_global_barcode_catalogue.sql first.';
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. AUTHORIZATION HELPER (self-sufficient — identical to Phase 104/105)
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
    IF v_is_super AND p_store_id IS NOT NULL THEN
        RETURN p_store_id;
    END IF;

    IF v_own IS NULL THEN
        RAISE EXCEPTION 'No authorized store context for current user'
            USING ERRCODE = '42501';
    END IF;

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
-- 2. CATALOGUE CONFIG (auto-publish switch)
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
-- 3. RE-ASSERT GLOBAL READ VISIBILITY (approved items are readable by everyone)
-- ----------------------------------------------------------------------------
ALTER TABLE public.catalogue_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalogue_product_barcodes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS catalogue_products_read_all ON public.catalogue_products;
CREATE POLICY catalogue_products_read_all
ON public.catalogue_products FOR SELECT
TO authenticated
USING (verification_status = 'approved');

DROP POLICY IF EXISTS catalogue_barcodes_read_all ON public.catalogue_product_barcodes;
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
-- 4. PUBLISH RPC — contribute an unknown barcode to the SHARED catalogue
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
        'visible_to_all_users', (v_status = 'approved')
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. PERMISSIONS — authenticated ONLY (revoke PUBLIC / anon)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_publish_product_to_catalogue(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_publish_product_to_catalogue(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

COMMIT;

-- ============================================================================
-- VERIFICATION (run manually after COMMIT)
-- ============================================================================
-- 1) Function exists:
--    SELECT proname, pg_get_function_identity_arguments(oid)
--    FROM pg_proc WHERE proname = 'fn_publish_product_to_catalogue';
--
-- 2) Config row (auto-publish ON by default):
--    SELECT * FROM public.catalogue_config WHERE key = 'contributions_auto_publish';
--
-- 3) Smoke test (use a barcode NOT already in the database):
--    SELECT public.fn_publish_product_to_catalogue(
--        p_barcode => '1234567890123',
--        p_product_name => 'Test Contribution Product',
--        p_brand => 'TestBrand',
--        p_category => 'Bakery & Extras'
--    );
--    -- Expect: {"catalogue_product_id":"...","verification_status":"approved","visible_to_all_users":true}
--
-- 4) Confirm it is globally visible (approved => every authenticated user sees it):
--    SELECT cp.id, cp.product_name, cp.verification_status, cpb.barcode_value
--    FROM public.catalogue_products cp
--    JOIN public.catalogue_product_barcodes cpb ON cpb.catalogue_product_id = cp.id
--    WHERE cpb.barcode_value = '1234567890123';
--
-- 5) TO SWITCH TO MODERATION (optional, admin):
--    UPDATE public.catalogue_config
--       SET value = 'false'::jsonb, updated_at = NOW()
--     WHERE key = 'contributions_auto_publish';
-- ============================================================================


-- ============================================================================
-- SOURCE FILE: supabase\migrations\107_phase107_location_aware_global_barcode_catalogue.sql
-- ============================================================================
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


-- ============================================================================
-- SOURCE FILE: supabase\migrations\108_phase108_business_onboarding_location_multitenant.sql
-- ============================================================================
-- ============================================================================
-- PHASE 108 — BUSINESS ONBOARDING & LOCATION-BASED MULTI-TENANT ARCHITECTURE
-- File: supabase/migrations/108_phase108_business_onboarding_location_multitenant.sql
-- ============================================================================
-- PREREQUISITE:
--   Phase 98  (multi-business onboarding: business_settings, business_categories,
--              business_branches, onboarding_drafts, fn_create_business_workspace,
--              fn_save_onboarding_draft) is applied.
--   Phase 106 (fn_publish_product_to_catalogue + catalogue_config) is applied.
--   Phase 107 (catalogue_contributions, fn_record_catalogue_contribution,
--              fn_search_global_products_v2, stores.country_code) is applied.
--
-- GOAL (additive — no existing data is dropped or reset):
--   1. Persist the new 9-step onboarding payload captured by the wizard:
--        * Step 1 Owner Information  -> profiles.full_name / phone / email /
--                                       phone_country_code / preferred_language
--        * Step 2/3 Subcategory      -> business_categories.subcategory
--        * Step 4 Location expansion -> stores.country_code / taluka /
--                                       latitude / longitude
--        * Step 5 Activation         -> stores.catalogue_enabled,
--                                       catalogue_contribution_consent,
--                                       catalogue_regional_consent,
--                                       terms_accepted_at / terms_version /
--                                       privacy_accepted_at
--      (Currency / timezone / UPI already ride inside the business_settings JSONB
--       via billing_preferences + regional_settings — no schema change needed.)
--   2. Fix the wizard hard limit: onboarding_drafts.current_step CHECK 1..7 is
--      widened to 1..9 and fn_save_onboarding_draft clamp LEAST(7,..) -> LEAST(9,..).
--   3. Consent-gate the global catalogue publishing path:
--        * product  contribution consent -> fn_publish_product_to_catalogue
--        * regional contribution consent -> fn_record_catalogue_contribution
--   4. Align location-aware search ranking to the exact product priority:
--        own store(1) > same city(2) > same district(3) > same state(4)
--        > same country(5) > global(6)
--
-- MULTI-TENANT SAFETY (unchanged guarantees):
--   * Every business keeps a UNIQUE tenant/store id. All authorization is
--     server-side (auth.uid() + business_memberships) — never client-supplied.
--   * Location + consent are read SERVER-SIDE from public.stores; the client is
--     never trusted for identity, location or consent.
--   * No private pricing / stock / owner identity / exact address is published.
--
-- SAFE / IDEMPOTENT / NON-DESTRUCTIVE:
--   ADD COLUMN IF NOT EXISTS · CREATE OR REPLACE FUNCTION · guarded DROP
--   CONSTRAINT. Only an ALTER COLUMN TYPE (widening country_code) — no data loss.
--   Existing rows keep working via NOT NULL DEFAULTs. No rows deleted.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. GUARDS — required Phase 98 / 106 / 107 objects must exist
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regclass('public.stores') IS NULL
       OR to_regclass('public.profiles') IS NULL
       OR to_regclass('public.business_settings') IS NULL
       OR to_regclass('public.business_categories') IS NULL
       OR to_regclass('public.onboarding_drafts') IS NULL THEN
        RAISE EXCEPTION
            'Phase 108 requires Phase 98 objects. Run 98_phase98_multi_business_onboarding.sql first.';
    END IF;

    IF to_regprocedure('public.fn_create_business_workspace(jsonb, text, uuid)') IS NULL
       OR to_regprocedure('public.fn_save_onboarding_draft(integer, integer[], jsonb, uuid, text)') IS NULL THEN
        RAISE EXCEPTION
            'Phase 108 requires Phase 98 RPCs fn_create_business_workspace / fn_save_onboarding_draft.';
    END IF;

    IF to_regprocedure('public.fn_publish_product_to_catalogue(text, text, text, text, text, text, text)') IS NULL THEN
        RAISE EXCEPTION
            'Phase 108 requires Phase 106 RPC fn_publish_product_to_catalogue.';
    END IF;

    IF to_regprocedure('public.fn_record_catalogue_contribution(uuid, text, text, text, text, text)') IS NULL
       OR to_regprocedure('public.fn_search_global_products_v2(text, uuid, integer, integer)') IS NULL THEN
        RAISE EXCEPTION
            'Phase 108 requires Phase 107 RPCs fn_record_catalogue_contribution / fn_search_global_products_v2.';
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. ADDITIVE COLUMNS ON public.stores (location expansion + activation consent)
-- ----------------------------------------------------------------------------
ALTER TABLE public.stores
    ADD COLUMN IF NOT EXISTS taluka VARCHAR(100),
    ADD COLUMN IF NOT EXISTS catalogue_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS catalogue_contribution_consent BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS catalogue_regional_consent BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS terms_version VARCHAR(24),
    ADD COLUMN IF NOT EXISTS privacy_accepted_at TIMESTAMPTZ;

-- The wizard captures a country DIAL code (e.g. '+91', '+971'). Phase 107 sized
-- country_code as VARCHAR(3) (ISO 'IN'). Widen both to VARCHAR(8) so dial codes
-- fit — widening only, no data loss, existing 'IN' rows stay valid.
ALTER TABLE public.stores
    ALTER COLUMN country_code TYPE VARCHAR(8);

DO $$
BEGIN
    IF to_regclass('public.catalogue_contributions') IS NOT NULL THEN
        ALTER TABLE public.catalogue_contributions
            ALTER COLUMN country_code TYPE VARCHAR(8);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_stores_catalogue_consent
    ON public.stores (catalogue_contribution_consent, catalogue_regional_consent);

-- ----------------------------------------------------------------------------
-- 2. ADDITIVE COLUMN ON public.profiles (owner preferred language)
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(8) NOT NULL DEFAULT 'en';

-- ----------------------------------------------------------------------------
-- 3. ADDITIVE COLUMNS ON public.business_categories / business_branches
-- ----------------------------------------------------------------------------
ALTER TABLE public.business_categories
    ADD COLUMN IF NOT EXISTS subcategory VARCHAR(120);

ALTER TABLE public.business_branches
    ADD COLUMN IF NOT EXISTS taluka VARCHAR(100);

-- ----------------------------------------------------------------------------
-- 4. WIDEN onboarding_drafts.current_step CHECK FROM 1..7 TO 1..9
--    (the inline column CHECK is auto-named onboarding_drafts_current_step_check)
-- ----------------------------------------------------------------------------
ALTER TABLE public.onboarding_drafts
    DROP CONSTRAINT IF EXISTS onboarding_drafts_current_step_check;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'onboarding_drafts_current_step_check'
          AND conrelid = 'public.onboarding_drafts'::regclass
    ) THEN
        ALTER TABLE public.onboarding_drafts
            ADD CONSTRAINT onboarding_drafts_current_step_check
            CHECK (current_step BETWEEN 1 AND 9);
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 5. fn_save_onboarding_draft — raise the step clamp 7 -> 9 (Phase 108)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_save_onboarding_draft(
    p_current_step INTEGER,
    p_completed_steps INTEGER[],
    p_payload JSONB,
    p_draft_id UUID DEFAULT NULL,
    p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_step INTEGER := LEAST(9, GREATEST(1, COALESCE(p_current_step, 1)));
    v_clean_key TEXT := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
    v_row public.onboarding_drafts%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.';
    END IF;

    IF p_draft_id IS NOT NULL THEN
        UPDATE public.onboarding_drafts
        SET current_step = v_step,
            completed_steps = COALESCE(p_completed_steps, '{}'::integer[]),
            payload = COALESCE(p_payload, '{}'::jsonb),
            idempotency_key = COALESCE(v_clean_key, idempotency_key),
            last_saved_at = NOW(),
            updated_at = NOW()
        WHERE id = p_draft_id AND auth_user_id = v_uid AND status = 'draft'
        RETURNING * INTO v_row;
    END IF;

    IF v_row.id IS NULL THEN
        SELECT * INTO v_row
        FROM public.onboarding_drafts
        WHERE auth_user_id = v_uid AND status = 'draft'
        ORDER BY last_saved_at DESC
        LIMIT 1;

        IF v_row.id IS NOT NULL THEN
            UPDATE public.onboarding_drafts
            SET current_step = v_step,
                completed_steps = COALESCE(p_completed_steps, '{}'::integer[]),
                payload = COALESCE(p_payload, '{}'::jsonb),
                idempotency_key = COALESCE(v_clean_key, idempotency_key),
                last_saved_at = NOW(),
                updated_at = NOW()
            WHERE id = v_row.id
            RETURNING * INTO v_row;
        ELSE
            INSERT INTO public.onboarding_drafts (
                auth_user_id, current_step, completed_steps, payload, idempotency_key, status, last_saved_at
            ) VALUES (
                v_uid, v_step, COALESCE(p_completed_steps, '{}'::integer[]), COALESCE(p_payload, '{}'::jsonb), v_clean_key, 'draft', NOW()
            )
            RETURNING * INTO v_row;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'id', v_row.id,
        'current_step', v_row.current_step,
        'completed_steps', v_row.completed_steps,
        'payload', v_row.payload,
        'idempotency_key', v_row.idempotency_key,
        'status', v_row.status,
        'last_saved_at', v_row.last_saved_at
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. fn_create_business_workspace — persist the Phase 108 payload additions
--    (owner info, location expansion, subcategory, activation consent)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_create_business_workspace(
    p_payload JSONB,
    p_idempotency_key TEXT,
    p_draft_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_catalog
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_clean_key TEXT := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
    v_existing_store public.stores%ROWTYPE;
    v_profile RECORD;
    v_name TEXT;
    v_store_code TEXT;
    v_store_id UUID;
    v_branch_id UUID;
    v_structure TEXT;
    v_plan_id TEXT;
    v_cat JSONB;
    v_counter_name TEXT;
    v_idx INTEGER := 0;
    v_gst_registered BOOLEAN;
    v_gstin TEXT;
    -- Phase 108
    v_activation JSONB;
    v_cat_enabled BOOLEAN;
    v_prod_consent BOOLEAN;
    v_regional_consent BOOLEAN;
    v_terms_accepted BOOLEAN;
    v_privacy_accepted BOOLEAN;
    v_country_code TEXT;
    v_taluka TEXT;
    v_lat NUMERIC;
    v_lon NUMERIC;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.';
    END IF;

    IF v_clean_key IS NULL THEN
        v_clean_key := 'biz_' || v_uid::text || '_' || MD5(COALESCE(p_payload->>'businessName', 'store'));
    END IF;

    -- Idempotency check: return existing business on double-click or retry
    SELECT * INTO v_existing_store
    FROM public.stores
    WHERE owner_auth_user_id = v_uid AND idempotency_key = v_clean_key
    LIMIT 1;

    IF v_existing_store.id IS NOT NULL THEN
        SELECT id INTO v_branch_id
        FROM public.business_branches
        WHERE store_id = v_existing_store.id
        ORDER BY is_default DESC, created_at ASC
        LIMIT 1;

        RETURN jsonb_build_object(
            'already_created', TRUE,
            'store_id', v_existing_store.id,
            'store_code', v_existing_store.code,
            'store_name', v_existing_store.name,
            'branch_id', v_branch_id
        );
    END IF;

    SELECT id, email, full_name, phone INTO v_profile
    FROM public.profiles
    WHERE id = v_uid OR auth_user_id = v_uid
    ORDER BY (id = v_uid) DESC
    LIMIT 1;

    IF v_profile.id IS NULL THEN
        RAISE EXCEPTION 'PROFILE_NOT_FOUND: Authenticated profile could not be resolved.';
    END IF;

    v_name := NULLIF(TRIM(COALESCE(p_payload->>'businessName', p_payload->>'name', '')), '');
    IF v_name IS NULL OR LENGTH(v_name) < 2 THEN
        RAISE EXCEPTION 'INVALID_BUSINESS_NAME: Business name must be at least 2 characters.';
    END IF;

    v_structure := COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'structureType', '')), ''), 'single_shop');
    IF v_structure NOT IN ('single_shop', 'multiple_branches', 'multiple_warehouses') THEN
        v_structure := 'single_shop';
    END IF;

    v_gst_registered := COALESCE((p_payload->'tax'->>'gstRegistered')::boolean, FALSE);
    v_gstin := CASE WHEN v_gst_registered THEN NULLIF(UPPER(TRIM(COALESCE(p_payload->'tax'->>'gstin', ''))), '') ELSE NULL END;

    -- Phase 108 — activation consent + location expansion (all validated, then
    -- stored SERVER-SIDE; the client cannot bypass these).
    v_activation := COALESCE(p_payload->'activation', '{}'::jsonb);
    v_cat_enabled := COALESCE((v_activation->>'catalogueEnabled')::boolean, TRUE);
    v_prod_consent := COALESCE((v_activation->>'productContributionConsent')::boolean, TRUE);
    v_regional_consent := COALESCE((v_activation->>'regionalContributionConsent')::boolean, TRUE);
    v_terms_accepted := COALESCE((v_activation->>'termsAccepted')::boolean, FALSE);
    v_privacy_accepted := COALESCE((v_activation->>'privacyAccepted')::boolean, FALSE);

    v_country_code := NULLIF(UPPER(TRIM(COALESCE(p_payload->'location'->>'countryCode', ''))), '');
    v_taluka := NULLIF(TRIM(COALESCE(p_payload->'location'->>'taluka', '')), '');
    v_lat := CASE
        WHEN TRIM(COALESCE(p_payload->'location'->>'latitude', '')) ~ '^-?[0-9]{1,3}(\.[0-9]{1,7})?$'
        THEN TRIM(p_payload->'location'->>'latitude')::numeric ELSE NULL END;
    v_lon := CASE
        WHEN TRIM(COALESCE(p_payload->'location'->>'longitude', '')) ~ '^-?[0-9]{1,3}(\.[0-9]{1,7})?$'
        THEN TRIM(p_payload->'location'->>'longitude')::numeric ELSE NULL END;

    v_store_code := COALESCE(
        NULLIF(UPPER(REGEXP_REPLACE(TRIM(COALESCE(p_payload->>'businessCode', '')), '[^A-Z0-9-]', '', 'g')), ''),
        'QKR-' || UPPER(SUBSTR(REPLACE(gen_random_uuid()::text, '-', ''), 1, 8))
    );

    -- Guarantee uniqueness if caller-previewed code collides
    IF EXISTS (SELECT 1 FROM public.stores WHERE UPPER(TRIM(code)) = v_store_code) THEN
        v_store_code := 'QKR-' || UPPER(SUBSTR(REPLACE(gen_random_uuid()::text, '-', ''), 1, 8));
    END IF;

    -- 1. Create store record
    INSERT INTO public.stores (
        code, name, legal_name, phone, email, logo_url,
        owner_id, owner_auth_user_id,
        business_type_code, custom_business_type, ownership_type, operating_model,
        country, country_code, taluka, state, district, city, pincode, address, address_line_2, landmark,
        latitude, longitude,
        gst_number, tax_registered, registered_business_name, tax_pricing_mode,
        business_category, currency, timezone, invoice_prefix,
        structure_type, status, onboarding_completed, idempotency_key,
        is_open, delivery_eta, is_active, tagline, bill_footer_note,
        catalogue_enabled, catalogue_contribution_consent, catalogue_regional_consent,
        terms_accepted_at, terms_version, privacy_accepted_at
    ) VALUES (
        v_store_code,
        LEFT(v_name, 200),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->>'legalBusinessName', '')), ''), 220),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->>'businessPhone', v_profile.phone, '')), ''), 30),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->>'businessEmail', v_profile.email, '')), ''), 255),
        NULLIF(TRIM(COALESCE(p_payload->>'logoUrl', '')), ''),
        v_profile.id,
        v_uid,
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'primaryBusinessType', '')), ''), 'mixed_retail'), 80),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->>'customBusinessType', '')), ''), 120),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'ownershipType', '')), ''), 'individual'), 60),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'operatingModel', '')), ''), 'retail'), 60),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->'location'->>'country', '')), ''), 'India'), 80),
        LEFT(COALESCE(v_country_code, 'IN'), 8),
        LEFT(v_taluka, 100),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'state', '')), ''), 100),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'district', '')), ''), 100),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'city', '')), ''), 100),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'pincode', '')), ''), 20),
        NULLIF(TRIM(COALESCE(p_payload->'location'->>'address', '')), ''),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'addressLine2', '')), ''), 240),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'landmark', '')), ''), 180),
        v_lat,
        v_lon,
        LEFT(v_gstin, 30),
        v_gst_registered,
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'tax'->>'registeredBusinessName', '')), ''), 220),
        CASE WHEN p_payload->'tax'->>'pricingMode' = 'exclusive' THEN 'exclusive' ELSE 'inclusive' END,
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'primaryBusinessTypeLabel', p_payload->>'primaryBusinessType', '')), ''), 'Mixed Retail'), 80),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->'regionalSettings'->>'currency', '')), ''), 'INR'), 10),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->'regionalSettings'->>'timezone', '')), ''), 'Asia/Kolkata'), 60),
        LEFT(UPPER(REGEXP_REPLACE(COALESCE(p_payload->'billingPreferences'->>'invoicePrefix', 'INV'), '[^A-Z0-9]', '', 'g')), 20),
        v_structure,
        'active',
        TRUE,
        v_clean_key,
        TRUE,
        '15-25 mins',
        TRUE,
        'Quality Products & Fast Billing',
        'Thank you! Visit again',
        v_cat_enabled,
        v_prod_consent,
        v_regional_consent,
        CASE WHEN v_terms_accepted THEN NOW() ELSE NULL END,
        CASE WHEN v_terms_accepted THEN 'v1' ELSE NULL END,
        CASE WHEN v_privacy_accepted THEN NOW() ELSE NULL END
    )
    RETURNING id INTO v_store_id;

    -- 2. Create default branch
    INSERT INTO public.business_branches (
        store_id, branch_code, name, branch_type, phone, email,
        address, address_line_2, landmark, city, district, taluka, state, pincode, country,
        is_default, is_active
    ) VALUES (
        v_store_id,
        'MAIN',
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'defaultBranchName', '')), ''), v_name || ' — Main'), 150),
        CASE WHEN v_structure = 'multiple_warehouses' THEN 'warehouse' ELSE 'main' END,
        LEFT(NULLIF(TRIM(COALESCE(p_payload->>'businessPhone', v_profile.phone, '')), ''), 30),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->>'businessEmail', v_profile.email, '')), ''), 255),
        NULLIF(TRIM(COALESCE(p_payload->'location'->>'address', '')), ''),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'addressLine2', '')), ''), 240),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'landmark', '')), ''), 180),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'city', '')), ''), 100),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'district', '')), ''), 100),
        LEFT(v_taluka, 100),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'state', '')), ''), 100),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'pincode', '')), ''), 20),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->'location'->>'country', '')), ''), 'India'), 80),
        TRUE,
        TRUE
    )
    RETURNING id INTO v_branch_id;

    -- 3. Optional billing counters
    IF jsonb_typeof(p_payload->'counters') = 'array' THEN
        v_idx := 0;
        FOR v_counter_name IN SELECT jsonb_array_elements_text(p_payload->'counters')
        LOOP
            v_idx := v_idx + 1;
            IF NULLIF(TRIM(v_counter_name), '') IS NOT NULL THEN
                INSERT INTO public.business_counters (store_id, branch_id, counter_code, name, is_active)
                VALUES (v_store_id, v_branch_id, 'POS-' || LPAD(v_idx::text, 2, '0'), LEFT(TRIM(v_counter_name), 100), TRUE)
                ON CONFLICT (branch_id, UPPER(TRIM(counter_code))) DO NOTHING;
            END IF;
        END LOOP;
    END IF;

    -- 4. Create Owner Membership
    INSERT INTO public.business_memberships (
        auth_user_id, profile_id, store_id, default_branch_id, role,
        is_primary_owner, status, last_accessed_at
    ) VALUES (
        v_uid, v_profile.id, v_store_id, v_branch_id, 'Owner',
        TRUE, 'active', NOW()
    )
    ON CONFLICT (auth_user_id, store_id) DO NOTHING;

    -- 5. Create selected business categories (separate from global catalogue!)
    --    Phase 108 — persist the optional subcategory per category.
    IF jsonb_typeof(p_payload->'selectedCategories') = 'array' THEN
        v_idx := 0;
        FOR v_cat IN SELECT jsonb_array_elements(p_payload->'selectedCategories')
        LOOP
            v_idx := v_idx + 1;
            IF COALESCE(TRIM(v_cat->>'key'), '') <> '' AND COALESCE(TRIM(v_cat->>'name'), '') <> '' THEN
                INSERT INTO public.business_categories (
                    store_id, category_key, name, parent_key, subcategory, is_custom, is_archived, sort_order
                ) VALUES (
                    v_store_id,
                    LEFT(LOWER(TRIM(v_cat->>'key')), 80),
                    LEFT(TRIM(v_cat->>'name'), 120),
                    LEFT(NULLIF(TRIM(COALESCE(v_cat->>'parentKey', '')), ''), 80),
                    LEFT(NULLIF(TRIM(COALESCE(v_cat->>'subcategory', '')), ''), 120),
                    COALESCE((v_cat->>'isCustom')::boolean, FALSE),
                    FALSE,
                    v_idx
                )
                ON CONFLICT (store_id, LOWER(TRIM(category_key))) DO UPDATE
                    SET subcategory = COALESCE(public.business_categories.subcategory, EXCLUDED.subcategory);
            END IF;
        END LOOP;
    END IF;

    -- 6. Create business_settings (modules, billing, regional, tax)
    --    Currency / timezone / UPI ride inside the JSONB (no schema change).
    INSERT INTO public.business_settings (
        store_id, primary_business_type, custom_business_type, ownership_type, operating_model,
        inventory_modules, business_modules, billing_preferences, regional_settings, tax_settings, updated_by
    ) VALUES (
        v_store_id,
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'primaryBusinessType', '')), ''), 'mixed_retail'), 80),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->>'customBusinessType', '')), ''), 120),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'ownershipType', '')), ''), 'individual'), 60),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'operatingModel', '')), ''), 'retail'), 60),
        COALESCE(p_payload->'inventoryModules', '{}'::jsonb),
        COALESCE(p_payload->'businessModules', '{}'::jsonb),
        COALESCE(p_payload->'billingPreferences', '{}'::jsonb),
        COALESCE(p_payload->'regionalSettings', '{}'::jsonb),
        jsonb_build_object(
            'gst_registered', v_gst_registered,
            'gstin', v_gstin,
            'registered_business_name', NULLIF(TRIM(COALESCE(p_payload->'tax'->>'registeredBusinessName', '')), ''),
            'pricing_mode', CASE WHEN p_payload->'tax'->>'pricingMode' = 'exclusive' THEN 'exclusive' ELSE 'inclusive' END
        ),
        v_uid
    )
    ON CONFLICT (store_id) DO NOTHING;

    -- 7. Provision Free Plan subscription safely (never auto-charges or blocks onboarding)
    v_plan_id := COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'planId', '')), ''), 'free');
    IF to_regclass('public.plans') IS NOT NULL AND to_regclass('public.subscriptions') IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = v_plan_id AND is_active = TRUE) THEN
            v_plan_id := 'free';
        END IF;
        INSERT INTO public.subscriptions (
            store_id, owner_profile_id, plan_id, billing_cycle, status,
            amount_inr, currency, current_period_start
        ) VALUES (
            v_store_id,
            v_profile.id,
            'free',
            'monthly',
            'active',
            0,
            'INR',
            NOW()
        )
        ON CONFLICT DO NOTHING;
    END IF;

    -- 8. Mark draft completed
    IF p_draft_id IS NOT NULL THEN
        UPDATE public.onboarding_drafts
        SET status = 'completed', created_store_id = v_store_id, updated_at = NOW()
        WHERE id = p_draft_id AND auth_user_id = v_uid;
    ELSE
        UPDATE public.onboarding_drafts
        SET status = 'completed', created_store_id = v_store_id, updated_at = NOW()
        WHERE auth_user_id = v_uid AND status = 'draft';
    END IF;

    -- 9. Switch active workspace on caller profile safely
    --    Phase 108 — also persist the owner information captured in Step 1.
    PERFORM set_config('app.trusted_workspace_switch', 'on', true);
    UPDATE public.profiles
    SET store_id = v_store_id,
        active_store_id = v_store_id,
        active_branch_id = v_branch_id,
        is_store_owner = TRUE,
        role = CASE WHEN public.is_super_admin() THEN role ELSE 'Owner' END,
        default_redirect_view = 'dashboard',
        full_name = COALESCE(NULLIF(TRIM(COALESCE(p_payload->'owner'->>'fullName', '')), ''), full_name),
        phone = COALESCE(NULLIF(TRIM(COALESCE(p_payload->'owner'->>'mobile', '')), ''), phone),
        phone_country_code = COALESCE(NULLIF(TRIM(COALESCE(p_payload->'owner'->>'mobileCountryCode', '')), ''), phone_country_code),
        email = COALESCE(NULLIF(TRIM(COALESCE(p_payload->'owner'->>'email', '')), ''), email),
        preferred_language = COALESCE(NULLIF(TRIM(COALESCE(p_payload->'owner'->>'preferredLanguage', '')), ''), preferred_language),
        last_workspace_switched_at = NOW(),
        updated_at = NOW()
    WHERE id = v_profile.id;

    -- 10. Write audit log entry (non-blocking)
    IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
        BEGIN
            INSERT INTO public.admin_audit_logs (
                store_id, admin_name, admin_email, admin_role,
                counter_name, action_type, title, details
            ) VALUES (
                v_store_id,
                COALESCE(NULLIF(TRIM(v_profile.full_name), ''), 'Owner'),
                COALESCE(v_profile.email, ''),
                'Owner',
                'Onboarding',
                'PRODUCT_ADDED',
                'Business Workspace Created',
                'Created workspace ' || v_name || ' (' || v_store_code || ') via onboarding wizard.'
            );
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
    END IF;

    RETURN jsonb_build_object(
        'already_created', FALSE,
        'store_id', v_store_id,
        'store_code', v_store_code,
        'store_name', v_name,
        'branch_id', v_branch_id,
        'plan_id', 'free',
        'requested_plan_id', v_plan_id
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. fn_publish_product_to_catalogue — consent-gate global publishing (Phase 108)
--    If the caller's business has NOT consented to product contribution, the
--    product is NOT published to the shared catalogue. Nothing else changes.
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
-- 8. fn_record_catalogue_contribution — regional consent gate (Phase 108)
--    The contribution is still counted, but when the business has NOT consented
--    to regional sharing, NO geographic metadata is written (stays NULL).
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
-- 9. fn_search_global_products_v2 — exact priority alignment (Phase 108)
--    own store(1) > same city(2) > same district(3) > same state(4)
--    > same country(5) > global(6).  Exact barcode lookup is unaffected.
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
-- 10. PERMISSIONS — keep authenticated-only grants for the replaced RPCs
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_save_onboarding_draft(INTEGER, INTEGER[], JSONB, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_create_business_workspace(JSONB, TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_publish_product_to_catalogue(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_record_catalogue_contribution(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_search_global_products_v2(TEXT, UUID, INT, INT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_save_onboarding_draft(INTEGER, INTEGER[], JSONB, UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_create_business_workspace(JSONB, TEXT, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_publish_product_to_catalogue(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_record_catalogue_contribution(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_search_global_products_v2(TEXT, UUID, INT, INT) TO authenticated;

COMMIT;

-- ============================================================================
-- POST-EXECUTION VERIFICATION (run manually; do NOT auto-execute)
-- ============================================================================
-- 1. New columns exist:
--    SELECT column_name, data_type FROM information_schema.columns
--     WHERE table_schema='public' AND table_name='stores'
--       AND column_name IN ('taluka','catalogue_enabled','catalogue_contribution_consent',
--                           'catalogue_regional_consent','terms_accepted_at','terms_version',
--                           'privacy_accepted_at','country_code');
--    SELECT character_maximum_length FROM information_schema.columns
--     WHERE table_schema='public' AND table_name='stores' AND column_name='country_code'; -- expect 8
--    SELECT column_name FROM information_schema.columns
--     WHERE table_schema='public' AND table_name='profiles' AND column_name='preferred_language';
--    SELECT column_name FROM information_schema.columns
--     WHERE table_schema='public' AND table_name='business_categories' AND column_name='subcategory';
--
-- 2. Draft step limit widened:
--    SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='onboarding_drafts_current_step_check';
--    -- expect: CHECK ((current_step >= 1) AND (current_step <= 9))
--
-- 3. Consent gate (rollback a temp consent + retry after restoring):
--    -- UPDATE public.stores SET catalogue_contribution_consent = FALSE WHERE id = '<store>';
--    -- SELECT public.fn_publish_product_to_catalogue('8901234567890','Test'); -- expect published=false, reason=no_contribution_consent
--    -- UPDATE public.stores SET catalogue_contribution_consent = TRUE WHERE id = '<store>';
--
-- 4. Search ranking helper:
--    SELECT public.fn_search_global_products_v2('milk', NULL, 5, 0);
-- ============================================================================


-- ============================================================================
-- END INCLUDED MIGRATIONS
-- ============================================================================

-- ---------- FINAL VERIFICATION (read-only, informational - run separately) ----------
-- SELECT to_regclass('public.catalogue_config')                                                       AS p106_config,
--        to_regprocedure('public.fn_publish_product_to_catalogue(text,text,text,text,text,text,text)')  AS p106_rpc,
--        to_regprocedure('public.fn_search_global_products_v2(text,uuid,integer,integer)')             AS p107_search,
--        to_regprocedure('public.fn_record_catalogue_contribution(uuid,text,text,text,text,text)')     AS p107_contrib,
--        to_regprocedure('public.fn_create_business_workspace(jsonb,text,uuid)')                       AS p108_ws,
--        to_regprocedure('public.fn_save_onboarding_draft(integer,integer[],jsonb,uuid,text)')         AS p108_draft;
-- Expected: every column non-NULL.
