-- ============================================================================
-- ROLLBACK — PHASE 107 LOCATION-AWARE GLOBAL BARCODE CATALOGUE
-- File: supabase/rollbacks/107_phase107_location_aware_global_barcode_catalogue_rollback.sql
-- ============================================================================
-- Reverses ONLY what Phase 107 added. Non-destructive to Phase 102–106:
--   * Drops the Phase 107 RPCs / tables / columns.
--   * PRESERVES public.fn_publish_product_to_catalogue (Phase 106) untouched.
--   * PRESERVES the shared fn_resolve_authorized_store (Phase 104/105/106) — it is
--     intentionally NOT dropped because other phases depend on it.
--   * PRESERVES catalogue_config values (Phase 106 auto-publish switch); only the
--     Phase 107 rate-limit key is removed.
--
-- NOTE: Dropping public.catalogue_contributions removes contribution/location data.
--       Back it up first if you need to keep it.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. DROP PHASE 107 FUNCTIONS
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.fn_catalogue_pending_reports();
DROP FUNCTION IF EXISTS public.fn_catalogue_pending_conflicts();
DROP FUNCTION IF EXISTS public.fn_catalogue_detect_duplicate_barcodes();
DROP FUNCTION IF EXISTS public.fn_catalogue_admin_region_stats(TEXT, UUID);
DROP FUNCTION IF EXISTS public.fn_report_incorrect_product(UUID, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.fn_catalogue_region_summary(UUID, UUID);
DROP FUNCTION IF EXISTS public.fn_search_global_products_v2(TEXT, UUID, INT, INT);
DROP FUNCTION IF EXISTS public.fn_record_catalogue_contribution(UUID, TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.fn_is_publishable_barcode(TEXT);

-- ----------------------------------------------------------------------------
-- 2. DROP PHASE 107 TABLES
-- ----------------------------------------------------------------------------
DROP TABLE IF EXISTS public.catalogue_reports CASCADE;
DROP TABLE IF EXISTS public.catalogue_conflicts CASCADE;
DROP TABLE IF EXISTS public.catalogue_contributions CASCADE;

-- ----------------------------------------------------------------------------
-- 3. REMOVE PHASE 107 CATALOGUE PRODUCT COLUMNS
-- ----------------------------------------------------------------------------
ALTER TABLE public.catalogue_products
    DROP COLUMN IF EXISTS barcode_type,
    DROP COLUMN IF EXISTS subcategory,
    DROP COLUMN IF EXISTS pack_size,
    DROP COLUMN IF EXISTS unit,
    DROP COLUMN IF EXISTS country_of_origin,
    DROP COLUMN IF EXISTS market_scope;

-- ----------------------------------------------------------------------------
-- 4. REMOVE PHASE 107 STORE LOCATION COLUMNS + INDEX
-- ----------------------------------------------------------------------------
DROP INDEX IF EXISTS public.idx_stores_geo;

ALTER TABLE public.stores
    DROP COLUMN IF EXISTS country,
    DROP COLUMN IF EXISTS country_code,
    DROP COLUMN IF EXISTS district;

-- ----------------------------------------------------------------------------
-- 5. REMOVE PHASE 107 CONFIG KEY (Phase 106 auto-publish switch is preserved)
-- ----------------------------------------------------------------------------
DELETE FROM public.catalogue_config WHERE key = 'contribution_rate_limit_per_hour';

COMMIT;

-- ============================================================================
-- VERIFICATION
-- ============================================================================
-- SELECT to_regclass('public.catalogue_contributions');  -- expect NULL
-- SELECT proname FROM pg_proc WHERE proname LIKE 'fn_search_global_products_v2';  -- expect 0 rows
-- SELECT proname FROM pg_proc WHERE proname = 'fn_publish_product_to_catalogue';  -- expect 1 row (Phase 106 preserved)
-- ============================================================================
