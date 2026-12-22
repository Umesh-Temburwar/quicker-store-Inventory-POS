-- =====================================================================================
-- Migration 101 Verification Script
-- =====================================================================================
-- Run this in Supabase SQL Editor AFTER executing 101_workspace_lifecycle_management.sql
-- =====================================================================================

-- 1. Verify lifecycle columns exist
SELECT 
  column_name, 
  data_type,
  is_nullable
FROM information_schema.columns 
WHERE table_schema = 'public' 
  AND table_name = 'stores'
  AND column_name IN (
    'archived_at', 'archived_by', 'archive_reason',
    'deleted_at', 'deleted_by', 'deletion_reason',
    'restored_at', 'restored_by', 'scheduled_purge_at'
  )
ORDER BY column_name;

-- Expected: 9 rows

-- 2. Verify functions exist
SELECT 
  routine_name,
  routine_type,
  security_type
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN (
    'fn_get_workspace_lifecycle_state',
    'fn_archive_workspace',
    'fn_soft_delete_workspace',
    'fn_restore_archived_workspace',
    'fn_restore_deleted_workspace'
  )
ORDER BY routine_name;

-- Expected: 5 rows with security_type = 'DEFINER'

-- 3. Verify indexes exist
SELECT 
  indexname,
  indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'stores'
  AND indexname IN (
    'idx_stores_archived_at',
    'idx_stores_deleted_at',
    'idx_stores_scheduled_purge_at'
  )
ORDER BY indexname;

-- Expected: 3 rows

-- 4. Test lifecycle state function
SELECT fn_get_workspace_lifecycle_state(id) as state, name, status
FROM stores
LIMIT 5;

-- Expected: Returns state for each workspace (should be 'active' for existing workspaces)

-- 5. Count workspaces by lifecycle state
SELECT 
  CASE
    WHEN deleted_at IS NOT NULL THEN 'deleted'
    WHEN archived_at IS NOT NULL THEN 'archived'
    WHEN status = 'suspended' THEN 'suspended'
    WHEN status = 'inactive' THEN 'inactive'
    ELSE 'active'
  END as lifecycle_state,
  COUNT(*) as count
FROM stores
GROUP BY 
  CASE
    WHEN deleted_at IS NOT NULL THEN 'deleted'
    WHEN archived_at IS NOT NULL THEN 'archived'
    WHEN status = 'suspended' THEN 'suspended'
    WHEN status = 'inactive' THEN 'inactive'
    ELSE 'active'
  END;

-- Expected: Shows distribution of workspaces by state

-- 6. Verify grants (functions should be executable by authenticated users)
SELECT 
  routine_name,
  grantee,
  privilege_type
FROM information_schema.routine_privileges
WHERE routine_schema = 'public'
  AND routine_name LIKE 'fn_%workspace%'
ORDER BY routine_name, grantee;

-- Expected: Shows EXECUTE privileges for authenticated role

-- =====================================================================================
-- TEST ARCHIVE FUNCTION (Safe test - doesn't actually archive unless you're the owner)
-- =====================================================================================

-- Attempt to archive a workspace (will fail with appropriate error if not owner)
-- Replace 'your-store-id-here' with an actual store_id you own for testing
-- SELECT fn_archive_workspace('your-store-id-here'::uuid, 'Testing archive functionality');

-- =====================================================================================
-- VERIFICATION SUMMARY
-- =====================================================================================
/*
✅ All 9 lifecycle columns exist
✅ All 5 functions created with SECURITY DEFINER
✅ All 3 indexes created
✅ Lifecycle state function returns correct states
✅ No existing workspaces are affected (all should be 'active')
✅ Grants configured correctly
*/
