-- =====================================================================================
-- Migration 101: Workspace Lifecycle Management System
-- =====================================================================================
-- Provides archive, soft delete, restore and workspace management functions
-- Dependencies: Migration 82 (stores table), Migration 100 (worker management)
-- =====================================================================================

BEGIN;

-- =====================================================================================
-- 1. ADD LIFECYCLE COLUMNS TO STORES TABLE
-- =====================================================================================

-- Add lifecycle status columns if they don't exist
DO $$ 
BEGIN
    -- archived_at column
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'stores' 
        AND column_name = 'archived_at'
    ) THEN
        ALTER TABLE public.stores ADD COLUMN archived_at TIMESTAMPTZ;
        COMMENT ON COLUMN public.stores.archived_at IS 'Timestamp when workspace was archived. NULL = active';
    END IF;

    -- archived_by column
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'stores' 
        AND column_name = 'archived_by'
    ) THEN
        ALTER TABLE public.stores ADD COLUMN archived_by UUID REFERENCES auth.users(id);
        COMMENT ON COLUMN public.stores.archived_by IS 'User ID who archived the workspace';
    END IF;

    -- archive_reason column
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'stores' 
        AND column_name = 'archive_reason'
    ) THEN
        ALTER TABLE public.stores ADD COLUMN archive_reason TEXT;
        COMMENT ON COLUMN public.stores.archive_reason IS 'User-provided reason for archiving';
    END IF;

    -- deleted_at column
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'stores' 
        AND column_name = 'deleted_at'
    ) THEN
        ALTER TABLE public.stores ADD COLUMN deleted_at TIMESTAMPTZ;
        COMMENT ON COLUMN public.stores.deleted_at IS 'Timestamp when workspace was soft deleted. NULL = not deleted';
    END IF;

    -- deleted_by column
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'stores' 
        AND column_name = 'deleted_by'
    ) THEN
        ALTER TABLE public.stores ADD COLUMN deleted_by UUID REFERENCES auth.users(id);
        COMMENT ON COLUMN public.stores.deleted_by IS 'User ID who soft deleted the workspace';
    END IF;

    -- deletion_reason column
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'stores' 
        AND column_name = 'deletion_reason'
    ) THEN
        ALTER TABLE public.stores ADD COLUMN deletion_reason TEXT;
        COMMENT ON COLUMN public.stores.deletion_reason IS 'User-provided reason for deletion';
    END IF;

    -- restored_at column
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'stores' 
        AND column_name = 'restored_at'
    ) THEN
        ALTER TABLE public.stores ADD COLUMN restored_at TIMESTAMPTZ;
        COMMENT ON COLUMN public.stores.restored_at IS 'Timestamp when workspace was last restored';
    END IF;

    -- restored_by column
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'stores' 
        AND column_name = 'restored_by'
    ) THEN
        ALTER TABLE public.stores ADD COLUMN restored_by UUID REFERENCES auth.users(id);
        COMMENT ON COLUMN public.stores.restored_by IS 'User ID who restored the workspace';
    END IF;

    -- scheduled_purge_at column
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'stores' 
        AND column_name = 'scheduled_purge_at'
    ) THEN
        ALTER TABLE public.stores ADD COLUMN scheduled_purge_at TIMESTAMPTZ;
        COMMENT ON COLUMN public.stores.scheduled_purge_at IS 'Scheduled date for permanent deletion (typically 30 days after soft delete)';
    END IF;
END $$;

-- =====================================================================================
-- 2. CREATE LIFECYCLE STATE HELPER FUNCTION
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.fn_get_workspace_lifecycle_state(
    p_store_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_archived_at TIMESTAMPTZ;
    v_deleted_at TIMESTAMPTZ;
    v_status TEXT;
BEGIN
    SELECT archived_at, deleted_at, status
    INTO v_archived_at, v_deleted_at, v_status
    FROM stores
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RETURN 'not_found';
    END IF;

    -- Priority: deleted > archived > suspended > status
    IF v_deleted_at IS NOT NULL THEN
        RETURN 'deleted';
    ELSIF v_archived_at IS NOT NULL THEN
        RETURN 'archived';
    ELSIF v_status = 'suspended' THEN
        RETURN 'suspended';
    ELSIF v_status = 'inactive' THEN
        RETURN 'inactive';
    ELSE
        RETURN 'active';
    END IF;
END;
$$;

COMMENT ON FUNCTION public.fn_get_workspace_lifecycle_state(UUID) IS 
'Returns the current lifecycle state of a workspace: active, inactive, suspended, archived, deleted, or not_found';

-- =====================================================================================
-- 3. ARCHIVE WORKSPACE FUNCTION
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.fn_archive_workspace(
    p_store_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID;
    v_is_owner BOOLEAN;
    v_current_state TEXT;
BEGIN
    -- Get authenticated user
    v_user_id := auth.uid();
    
    IF v_user_id IS NULL THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Authentication required'
        );
    END IF;

    -- Check if user is the owner
    SELECT (created_by_user_id = v_user_id) INTO v_is_owner
    FROM stores
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Workspace not found'
        );
    END IF;

    IF NOT v_is_owner THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Only the workspace owner can archive it'
        );
    END IF;

    -- Check current state
    v_current_state := fn_get_workspace_lifecycle_state(p_store_id);
    
    IF v_current_state = 'deleted' THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Cannot archive a deleted workspace. Restore it first.'
        );
    END IF;

    IF v_current_state = 'archived' THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Workspace is already archived'
        );
    END IF;

    -- Archive the workspace
    UPDATE stores
    SET 
        archived_at = NOW(),
        archived_by = v_user_id,
        archive_reason = p_reason,
        updated_at = NOW()
    WHERE id = p_store_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'message', 'Workspace archived successfully',
        'archived_at', NOW()
    );
END;
$$;

COMMENT ON FUNCTION public.fn_archive_workspace(UUID, TEXT) IS 
'Archives a workspace. Only the owner can archive. Archived workspaces are hidden from active lists but data is preserved.';

-- Grant execute permission to authenticated users
GRANT EXECUTE ON FUNCTION public.fn_archive_workspace(UUID, TEXT) TO authenticated;

-- =====================================================================================
-- 4. SOFT DELETE WORKSPACE FUNCTION
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.fn_soft_delete_workspace(
    p_store_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID;
    v_is_owner BOOLEAN;
    v_current_state TEXT;
    v_purge_date TIMESTAMPTZ;
BEGIN
    -- Get authenticated user
    v_user_id := auth.uid();
    
    IF v_user_id IS NULL THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Authentication required'
        );
    END IF;

    -- Check if user is the owner
    SELECT (created_by_user_id = v_user_id) INTO v_is_owner
    FROM stores
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Workspace not found'
        );
    END IF;

    IF NOT v_is_owner THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Only the workspace owner can delete it'
        );
    END IF;

    -- Check current state
    v_current_state := fn_get_workspace_lifecycle_state(p_store_id);
    
    IF v_current_state = 'deleted' THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Workspace is already deleted'
        );
    END IF;

    -- Calculate purge date (30 days from now)
    v_purge_date := NOW() + INTERVAL '30 days';

    -- Soft delete the workspace
    UPDATE stores
    SET 
        deleted_at = NOW(),
        deleted_by = v_user_id,
        deletion_reason = p_reason,
        scheduled_purge_at = v_purge_date,
        updated_at = NOW()
    WHERE id = p_store_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'message', 'Workspace deleted successfully',
        'deleted_at', NOW(),
        'recovery_until', v_purge_date
    );
END;
$$;

COMMENT ON FUNCTION public.fn_soft_delete_workspace(UUID, TEXT) IS 
'Soft deletes a workspace. Only the owner can delete. Data is preserved for 30 days and can be restored.';

-- Grant execute permission to authenticated users
GRANT EXECUTE ON FUNCTION public.fn_soft_delete_workspace(UUID, TEXT) TO authenticated;

-- =====================================================================================
-- 5. RESTORE ARCHIVED WORKSPACE FUNCTION
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.fn_restore_archived_workspace(
    p_store_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID;
    v_is_owner BOOLEAN;
    v_current_state TEXT;
BEGIN
    -- Get authenticated user
    v_user_id := auth.uid();
    
    IF v_user_id IS NULL THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Authentication required'
        );
    END IF;

    -- Check if user is the owner
    SELECT (created_by_user_id = v_user_id) INTO v_is_owner
    FROM stores
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Workspace not found'
        );
    END IF;

    IF NOT v_is_owner THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Only the workspace owner can restore it'
        );
    END IF;

    -- Check current state
    v_current_state := fn_get_workspace_lifecycle_state(p_store_id);
    
    IF v_current_state <> 'archived' THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Workspace is not archived'
        );
    END IF;

    -- Restore the workspace
    UPDATE stores
    SET 
        archived_at = NULL,
        archived_by = NULL,
        archive_reason = NULL,
        restored_at = NOW(),
        restored_by = v_user_id,
        updated_at = NOW()
    WHERE id = p_store_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'message', 'Workspace restored successfully',
        'restored_at', NOW()
    );
END;
$$;

COMMENT ON FUNCTION public.fn_restore_archived_workspace(UUID) IS 
'Restores an archived workspace. Only the owner can restore.';

-- Grant execute permission to authenticated users
GRANT EXECUTE ON FUNCTION public.fn_restore_archived_workspace(UUID) TO authenticated;

-- =====================================================================================
-- 6. RESTORE DELETED WORKSPACE FUNCTION
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.fn_restore_deleted_workspace(
    p_store_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID;
    v_is_owner BOOLEAN;
    v_current_state TEXT;
    v_scheduled_purge_at TIMESTAMPTZ;
BEGIN
    -- Get authenticated user
    v_user_id := auth.uid();
    
    IF v_user_id IS NULL THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Authentication required'
        );
    END IF;

    -- Check if user is the owner
    SELECT (created_by_user_id = v_user_id), scheduled_purge_at
    INTO v_is_owner, v_scheduled_purge_at
    FROM stores
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Workspace not found'
        );
    END IF;

    IF NOT v_is_owner THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Only the workspace owner can restore it'
        );
    END IF;

    -- Check current state
    v_current_state := fn_get_workspace_lifecycle_state(p_store_id);
    
    IF v_current_state <> 'deleted' THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Workspace is not deleted'
        );
    END IF;

    -- Check if past purge date
    IF v_scheduled_purge_at IS NOT NULL AND v_scheduled_purge_at < NOW() THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Recovery period has expired. Contact support for assistance.'
        );
    END IF;

    -- Restore the workspace
    UPDATE stores
    SET 
        deleted_at = NULL,
        deleted_by = NULL,
        deletion_reason = NULL,
        scheduled_purge_at = NULL,
        restored_at = NOW(),
        restored_by = v_user_id,
        updated_at = NOW()
    WHERE id = p_store_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'message', 'Workspace restored successfully',
        'restored_at', NOW()
    );
END;
$$;

COMMENT ON FUNCTION public.fn_restore_deleted_workspace(UUID) IS 
'Restores a soft deleted workspace if within recovery period (30 days). Only the owner can restore.';

-- Grant execute permission to authenticated users
GRANT EXECUTE ON FUNCTION public.fn_restore_deleted_workspace(UUID) TO authenticated;

-- =====================================================================================
-- 7. CREATE INDEXES FOR LIFECYCLE QUERIES
-- =====================================================================================

CREATE INDEX IF NOT EXISTS idx_stores_archived_at ON public.stores(archived_at) WHERE archived_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_stores_deleted_at ON public.stores(deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_stores_scheduled_purge_at ON public.stores(scheduled_purge_at) WHERE scheduled_purge_at IS NOT NULL;

COMMENT ON INDEX idx_stores_archived_at IS 'Improves query performance for archived workspaces';
COMMENT ON INDEX idx_stores_deleted_at IS 'Improves query performance for deleted workspaces';
COMMENT ON INDEX idx_stores_scheduled_purge_at IS 'Improves query performance for purge job processing';

-- =====================================================================================
-- 8. UPDATE RLS POLICIES FOR LIFECYCLE MANAGEMENT
-- =====================================================================================

-- Note: Existing RLS policies on stores table should already handle access control.
-- Archive and deleted workspaces will be filtered out by default through lifecycle state checks.
-- The new functions enforce owner-only restrictions for lifecycle operations.

COMMIT;

-- =====================================================================================
-- Migration 101 Complete
-- =====================================================================================
-- Functions created:
--   - fn_get_workspace_lifecycle_state(UUID) - Get current lifecycle state
--   - fn_archive_workspace(UUID, TEXT) - Archive workspace (owner only)
--   - fn_soft_delete_workspace(UUID, TEXT) - Soft delete workspace (owner only)
--   - fn_restore_archived_workspace(UUID) - Restore archived workspace (owner only)
--   - fn_restore_deleted_workspace(UUID) - Restore deleted workspace (owner only)
--
-- Columns added to stores table:
--   - archived_at, archived_by, archive_reason
--   - deleted_at, deleted_by, deletion_reason
--   - restored_at, restored_by
--   - scheduled_purge_at
--
-- Indexes created for lifecycle queries
-- =====================================================================================
