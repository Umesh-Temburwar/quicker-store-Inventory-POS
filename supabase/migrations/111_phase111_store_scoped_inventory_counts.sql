-- ============================================================================
-- PHASE 111 — STORE-SCOPED INVENTORY COUNTS
-- File: supabase/migrations/111_phase111_store_scoped_inventory_counts.sql
-- ============================================================================
-- Inventory count chips must always describe the active store, never the entire
-- products table. The caller-provided store is validated by Phase 104's
-- authorization helper before any SECURITY DEFINER query runs.
-- Safe to rerun; no product or catalogue rows are changed.
-- ============================================================================

BEGIN;

DO $$
BEGIN
    IF to_regprocedure('public.fn_resolve_authorized_store(uuid)') IS NULL THEN
        RAISE EXCEPTION
            'Phase 111 requires fn_resolve_authorized_store(UUID). Apply Phase 104 or the current store-authorization migration first.';
    END IF;
END $$;

-- Remove the legacy zero-argument function so PostgREST calls resolve to the
-- store-aware function below, including older clients that omit p_store_id.
DROP FUNCTION IF EXISTS public.fn_get_inventory_counts();

CREATE OR REPLACE FUNCTION public.fn_get_inventory_counts(p_store_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store_id UUID;
    v_in_stock INT := 0;
    v_low_stock INT := 0;
    v_out_of_stock INT := 0;
    v_total_catalogue INT := 0;
    v_total_barcodes INT := 0;
BEGIN
    IF p_store_id IS NULL THEN
        v_store_id := public.current_user_store_id();
    ELSE
        v_store_id := public.fn_resolve_authorized_store(p_store_id);
    END IF;

    -- No active store means no inventory scope; never widen to all products.
    IF v_store_id IS NULL THEN
        RETURN jsonb_build_object(
            'store_id', NULL,
            'in_stock_count', 0,
            'low_stock_count', 0,
            'out_of_stock_count', 0,
            'total_catalogue_count', 0,
            'total_barcodes_count', 0
        );
    END IF;

    SELECT
        COUNT(*) FILTER (WHERE stock_quantity > 0),
        COUNT(*) FILTER (WHERE stock_quantity > 0 AND stock_quantity <= min_stock_alert),
        COUNT(*) FILTER (WHERE stock_quantity <= 0),
        COUNT(*)
    INTO
        v_in_stock,
        v_low_stock,
        v_out_of_stock,
        v_total_catalogue
    FROM public.products
    WHERE store_id = v_store_id;

    SELECT COUNT(*)
    INTO v_total_barcodes
    FROM public.product_barcodes
    WHERE is_active = TRUE
      AND store_id = v_store_id;

    RETURN jsonb_build_object(
        'store_id', v_store_id,
        'in_stock_count', COALESCE(v_in_stock, 0),
        'low_stock_count', COALESCE(v_low_stock, 0),
        'out_of_stock_count', COALESCE(v_out_of_stock, 0),
        'total_catalogue_count', COALESCE(v_total_catalogue, 0),
        'total_barcodes_count', COALESCE(v_total_barcodes, 0)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_get_inventory_counts(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_get_inventory_counts(UUID) TO authenticated, service_role;

COMMIT;