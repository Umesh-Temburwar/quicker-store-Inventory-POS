-- ============================================================================
-- PHASE 104 ROLLBACK (COMPLETE) — outside migrations/ so it never auto-runs.
-- File: supabase/rollbacks/104_phase104_global_product_search_and_inventory_visibility_rollback.sql
-- ============================================================================
-- Removes ONLY the Phase 104 additions and restores the original Phase 102
-- behaviour. No data loss: products, barcodes, inventory rows and catalogue
-- mappings are never modified by Phase 104 or by this rollback.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Drop the Phase 104 search RPC + authorization helper
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.fn_search_global_products(TEXT, UUID, INT);
DROP FUNCTION IF EXISTS public.fn_resolve_authorized_store(UUID);

-- ----------------------------------------------------------------------------
-- 2. Drop Phase 104 indexes
-- ----------------------------------------------------------------------------
DROP INDEX IF EXISTS public.idx_catalogue_products_name_trgm;
DROP INDEX IF EXISTS public.idx_catalogue_products_brand_trgm;

-- ----------------------------------------------------------------------------
-- 3. Restore original (Phase 102) fn_lookup_global_product definition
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
    v_store_id := COALESCE(p_store_id, auth.uid());
    v_barcodes := ARRAY[
        TRIM(p_barcode), '0' || TRIM(p_barcode),
        '00' || TRIM(p_barcode), LTRIM(TRIM(p_barcode), '0')
    ];

    RETURN QUERY
    SELECT p.id, p.name::TEXT, pb.barcode::TEXT, p.brand::TEXT, p.category::TEXT, p.unit::TEXT,
           p.purchase_price, p.selling_price, p.stock_quantity, p.min_stock_alert,
           p.shelf_life_days, p.image_url::TEXT, p.is_active, p.created_at, 'product_barcodes'::TEXT
    FROM public.product_barcodes pb
    JOIN public.products p ON p.id = pb.product_id
    WHERE pb.barcode = ANY(v_barcodes) AND (v_store_id IS NULL OR p.store_id = v_store_id)
    LIMIT 1;
    IF FOUND THEN RETURN; END IF;

    RETURN QUERY
    SELECT p.id, p.name::TEXT, p.barcode::TEXT, p.brand::TEXT, p.category::TEXT, p.unit::TEXT,
           p.purchase_price, p.selling_price, p.stock_quantity, p.min_stock_alert,
           p.shelf_life_days, p.image_url::TEXT, p.is_active, p.created_at, 'products'::TEXT
    FROM public.products p
    WHERE p.barcode = ANY(v_barcodes) AND (v_store_id IS NULL OR p.store_id = v_store_id)
    LIMIT 1;
    IF FOUND THEN RETURN; END IF;

    RETURN QUERY
    SELECT cp.id, cp.product_name::TEXT, cpb.barcode_value::TEXT, cp.brand::TEXT, cp.category::TEXT,
           'Piece'::TEXT, 0::NUMERIC, 0::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
           cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue_barcode'::TEXT
    FROM public.catalogue_product_barcodes cpb
    JOIN public.catalogue_products cp ON cp.id = cpb.catalogue_product_id
    WHERE cpb.barcode_value = ANY(v_barcodes) AND cp.verification_status = 'approved'
    LIMIT 1;
    IF FOUND THEN RETURN; END IF;

    RETURN QUERY
    SELECT cp.id, cp.product_name::TEXT, cp.manufacturer_gtin::TEXT, cp.brand::TEXT, cp.category::TEXT,
           'Piece'::TEXT, 0::NUMERIC, 0::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
           cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue'::TEXT
    FROM public.catalogue_products cp
    WHERE cp.manufacturer_gtin = ANY(v_barcodes) AND cp.verification_status = 'approved'
    LIMIT 1;

    RETURN;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ----------------------------------------------------------------------------
-- 4. Restore Phase 102 read policies (drop Phase 104 policy names)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS catalogue_products_read_all ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_barcodes_read_all ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS authenticated_users_select_approved ON public.catalogue_products;
DROP POLICY IF EXISTS authenticated_users_select_barcodes ON public.catalogue_product_barcodes;

CREATE POLICY authenticated_users_select_approved
ON public.catalogue_products FOR SELECT
USING (auth.role() = 'authenticated' AND verification_status = 'approved');

CREATE POLICY authenticated_users_select_barcodes
ON public.catalogue_product_barcodes FOR SELECT
USING (
    auth.role() = 'authenticated'
    AND EXISTS (
        SELECT 1 FROM public.catalogue_products
        WHERE id = catalogue_product_barcodes.catalogue_product_id
          AND verification_status = 'approved'
    )
);

-- ----------------------------------------------------------------------------
-- 5. Restore Phase 102 grants (authenticated only; PUBLIC/anon revoked)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_lookup_global_product(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_lookup_global_product(TEXT, UUID) TO authenticated;

COMMIT;
