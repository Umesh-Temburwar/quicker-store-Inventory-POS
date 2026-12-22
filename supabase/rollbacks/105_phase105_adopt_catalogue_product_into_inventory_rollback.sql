-- ============================================================================
-- PHASE 105 ROLLBACK — outside migrations/ so it never auto-runs.
-- File: supabase/rollbacks/105_phase105_adopt_catalogue_product_into_inventory_rollback.sql
-- ============================================================================
-- Phase 105 ONLY adds a single SECURITY DEFINER function:
--   public.fn_adopt_catalogue_product_into_store(...)
-- This rollback removes that function and restores the pre-105 state.
--
-- NO DATA LOSS: existing products, barcodes, batches and inventory rows are
-- NEVER modified or deleted by Phase 105 or by this rollback. Products that a
-- user already adopted into their shop inventory REMAIN in their shop (they are
-- normal tenant products once created) — dropping the RPC only disables the
-- ability to adopt NEW catalogue items.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Drop the Phase 105 adoption RPC
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.fn_adopt_catalogue_product_into_store(UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT);

COMMIT;

-- ============================================================================
-- OPTIONAL MANUAL CLEANUP (NOT executed automatically — review before running)
-- ----------------------------------------------------------------------------
-- If you intentionally want to remove products that were adopted from the
-- shared catalogue (only safe when those products still have ZERO stock and
-- no batches/sales):
--
--   -- Preview first:
--   SELECT p.id, p.store_id, p.name, p.barcode, p.stock_quantity
--   FROM public.products p
--   WHERE p.catalogue_product_id IS NOT NULL
--     AND p.stock_quantity = 0
--     AND NOT EXISTS (SELECT 1 FROM public.batches b WHERE b.product_id = p.id)
--     AND NOT EXISTS (SELECT 1 FROM public.sale_items s WHERE s.product_id = p.id);
--
--   -- Then delete the reviewed ids only (uncomment and fill ids):
--   -- DELETE FROM public.product_barcodes WHERE product_id IN ('<uuid-1>', '<uuid-2>');
--   -- DELETE FROM public.products        WHERE id         IN ('<uuid-1>', '<uuid-2>');
-- ============================================================================
