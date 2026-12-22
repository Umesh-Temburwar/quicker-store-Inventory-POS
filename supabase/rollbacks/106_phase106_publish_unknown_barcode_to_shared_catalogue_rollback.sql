-- ============================================================================
-- PHASE 106 ROLLBACK — outside migrations/ so it never auto-runs.
-- File: supabase/rollbacks/106_phase106_publish_unknown_barcode_to_shared_catalogue_rollback.sql
-- ============================================================================
-- Phase 106 adds:
--   1. public.catalogue_config table (auto-publish switch)
--   2. public.fn_publish_product_to_catalogue(...) RPC
--   3. re-asserted SELECT policies on the catalogue tables (owned by Phase 104 too)
--
-- This rollback removes (2) and (1). It intentionally does NOT drop
-- public.fn_resolve_authorized_store (shared with Phase 104/105) and does NOT
-- touch the catalogue read policies (shared with Phase 104).
--
-- NO DATA LOSS: contributed catalogue products/barcodes and every user's
-- inventory are NEVER deleted here. They simply stop being published NEW by the
-- app. (Optional manual cleanup is documented at the bottom.)
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Drop the Phase 106 publish RPC
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.fn_publish_product_to_catalogue(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);

-- ----------------------------------------------------------------------------
-- 2. Drop the auto-publish config table
-- ----------------------------------------------------------------------------
DROP TABLE IF EXISTS public.catalogue_config;

COMMIT;

-- ============================================================================
-- OPTIONAL MANUAL CLEANUP (NOT executed automatically — review before running)
-- ----------------------------------------------------------------------------
-- Contributed catalogue entries created by users (source_reference =
-- 'user_contribution') remain. Remove ONLY if you truly want to purge them:
--
--   -- Preview first:
--   SELECT cp.id, cp.product_name, cp.verification_status, cpb.barcode_value
--   FROM public.catalogue_products cp
--   LEFT JOIN public.catalogue_product_barcodes cpb ON cpb.catalogue_product_id = cp.id
--   WHERE cp.source_reference = 'user_contribution';
--
--   -- Then delete reviewed ids only (uncomment and fill ids):
--   -- DELETE FROM public.catalogue_product_barcodes WHERE catalogue_product_id IN ('<uuid-1>');
--   -- DELETE FROM public.catalogue_products         WHERE id                  IN ('<uuid-1>');
-- ============================================================================
