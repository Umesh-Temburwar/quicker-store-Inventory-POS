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
