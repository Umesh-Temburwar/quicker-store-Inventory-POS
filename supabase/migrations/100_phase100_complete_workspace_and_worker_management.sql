-- =====================================================================================
-- Phase 100: Complete Workspace Management + Worker Default View & Avatar Fixes
-- =====================================================================================
-- Combined migration including:
-- Part A: Worker default view calculation and avatar sync (Original Phase 100)
-- Part B: Complete workspace lifecycle management system
-- =====================================================================================

BEGIN;

-- =====================================================================================
-- PART A: WORKER DEFAULT VIEW & AVATAR FIXES (Original Phase 100)
-- =====================================================================================
-- Issue 1: New workers landing on Settings page instead of POS/Dashboard
-- Issue 2: Workers seeing owner's profile photo instead of their own
-- =====================================================================================

-- =====================================================================================
-- A1. ADD AVATAR_URL COLUMN TO STORE_WORKERS (if not exists)
-- =====================================================================================

DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'store_workers' 
        AND column_name = 'avatar_url'
    ) THEN
        ALTER TABLE public.store_workers 
        ADD COLUMN avatar_url TEXT;
        
        COMMENT ON COLUMN public.store_workers.avatar_url IS 
        'Worker profile photo URL (compressed to ≤20 KB). Stored in Supabase Storage bucket product-images/avatars/. Synced across devices when worker logs in from multiple counters.';
    END IF;
END $$;

-- =====================================================================================
-- A2. HELPER FUNCTION: Get Worker's Default Allowed View
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.fn_get_worker_default_view(
    p_worker_permissions JSONB
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_has_pos BOOLEAN;
    v_has_online_orders BOOLEAN;
    v_has_inventory_view BOOLEAN;
    v_has_inventory_edit BOOLEAN;
    v_has_khata BOOLEAN;
    v_has_expenses BOOLEAN;
    v_has_reports BOOLEAN;
BEGIN
    -- Extract permissions (default to false if not set)
    v_has_pos := COALESCE((p_worker_permissions->>'pos')::BOOLEAN, FALSE);
    v_has_online_orders := COALESCE((p_worker_permissions->>'online_orders')::BOOLEAN, FALSE);
    v_has_inventory_view := COALESCE((p_worker_permissions->>'inventory_view')::BOOLEAN, FALSE);
    v_has_inventory_edit := COALESCE((p_worker_permissions->>'inventory_edit')::BOOLEAN, FALSE);
    v_has_khata := COALESCE((p_worker_permissions->>'khata')::BOOLEAN, FALSE);
    v_has_expenses := COALESCE((p_worker_permissions->>'expenses')::BOOLEAN, FALSE);
    v_has_reports := COALESCE((p_worker_permissions->>'reports')::BOOLEAN, FALSE);

    -- Priority order matching frontend getDefaultAllowedView()
    IF v_has_pos THEN RETURN 'pos'; END IF;
    IF v_has_online_orders THEN RETURN 'ecommerce-orders'; END IF;
    IF v_has_inventory_view OR v_has_inventory_edit THEN RETURN 'inventory'; END IF;
    IF v_has_khata THEN RETURN 'udhar'; END IF;
    IF v_has_expenses THEN RETURN 'expenses'; END IF;
    IF v_has_reports THEN RETURN 'dashboard'; END IF;
    
    -- Fallback to POS if no permissions (should not happen but safe default)
    RETURN 'pos';
END;
$$;

COMMENT ON FUNCTION public.fn_get_worker_default_view(JSONB) IS 
'Returns the default view/page for a worker based on their permissions. Priority: pos > online_orders > inventory > udhar > expenses > dashboard. Matches frontend getDefaultAllowedView() logic.';

-- =====================================================================================
-- A3. UPDATE EXISTING WORKERS: Set default_redirect_view based on permissions
-- =====================================================================================

-- Update profiles table for all workers (non-owners)
UPDATE public.profiles p
SET 
    default_redirect_view = public.fn_get_worker_default_view(p.custom_permissions),
    updated_at = NOW()
WHERE 
    p.is_store_owner = FALSE
    AND p.custom_permissions IS NOT NULL
    AND (
        p.default_redirect_view IS NULL 
        OR p.default_redirect_view = '' 
        OR p.default_redirect_view = 'dashboard'
        OR p.default_redirect_view LIKE '%settings%'
    );

-- =====================================================================================
-- A4. TRIGGER: Auto-set worker default view on insert/update
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.trg_fn_set_worker_default_view()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- Only apply to workers (not owners)
    IF NEW.is_store_owner = FALSE AND NEW.custom_permissions IS NOT NULL THEN
        -- Calculate default view based on permissions
        NEW.default_redirect_view := public.fn_get_worker_default_view(NEW.custom_permissions);
    END IF;
    
    RETURN NEW;
END;
$$;

-- Drop existing trigger if exists
DROP TRIGGER IF EXISTS trg_set_worker_default_view ON public.profiles;

-- Create trigger
CREATE TRIGGER trg_set_worker_default_view
    BEFORE INSERT OR UPDATE OF custom_permissions
    ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_fn_set_worker_default_view();

COMMENT ON TRIGGER trg_set_worker_default_view ON public.profiles IS 
'Auto-calculates and sets default_redirect_view for workers based on their permissions whenever permissions are created or updated.';

-- =====================================================================================
-- A5. SYNC WORKER AVATARS: Link to profiles table
-- =====================================================================================

-- Update store_workers with avatar from profiles (if exists)
UPDATE public.store_workers sw
SET 
    avatar_url = p.avatar_url,
    updated_at = NOW()
FROM public.profiles p
WHERE 
    sw.auth_user_id = p.auth_user_id
    AND p.avatar_url IS NOT NULL
    AND p.avatar_url != ''
    AND (sw.avatar_url IS NULL OR sw.avatar_url = '');

-- =====================================================================================
-- A6. HELPER FUNCTION: Sync worker avatar between tables
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.fn_sync_worker_avatar()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- When profiles.avatar_url changes, sync to store_workers
    IF TG_TABLE_NAME = 'profiles' THEN
        IF NEW.avatar_url IS DISTINCT FROM OLD.avatar_url THEN
            UPDATE public.store_workers
            SET avatar_url = NEW.avatar_url, updated_at = NOW()
            WHERE auth_user_id = NEW.auth_user_id;
        END IF;
    END IF;
    
    -- When store_workers.avatar_url changes, sync to profiles
    IF TG_TABLE_NAME = 'store_workers' THEN
        IF NEW.avatar_url IS DISTINCT FROM OLD.avatar_url THEN
            UPDATE public.profiles
            SET avatar_url = NEW.avatar_url, updated_at = NOW()
            WHERE auth_user_id = NEW.auth_user_id;
        END IF;
    END IF;
    
    RETURN NEW;
END;
$$;

-- Drop existing triggers if they exist
DROP TRIGGER IF EXISTS trg_sync_worker_avatar_from_profiles ON public.profiles;
DROP TRIGGER IF EXISTS trg_sync_worker_avatar_from_store_workers ON public.store_workers;

-- Create bidirectional sync triggers
CREATE TRIGGER trg_sync_worker_avatar_from_profiles
    AFTER UPDATE OF avatar_url
    ON public.profiles
    FOR EACH ROW
    WHEN (NEW.is_store_owner = FALSE)
    EXECUTE FUNCTION public.fn_sync_worker_avatar();

CREATE TRIGGER trg_sync_worker_avatar_from_store_workers
    AFTER UPDATE OF avatar_url
    ON public.store_workers
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_sync_worker_avatar();

COMMENT ON FUNCTION public.fn_sync_worker_avatar() IS 
'Bidirectionally syncs worker avatar_url between profiles and store_workers tables to ensure consistency across both sources of truth.';

-- =====================================================================================
-- PART B: COMPLETE WORKSPACE LIFECYCLE MANAGEMENT
-- =====================================================================================

-- =====================================================================================
-- B1. WORKSPACE LIFECYCLE STATUS ENUM
-- =====================================================================================

DO $$ 
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'workspace_lifecycle_status') THEN
        CREATE TYPE workspace_lifecycle_status AS ENUM (
            'active',
            'inactive',
            'suspended',
            'archived',
            'pending_deletion',
            'soft_deleted',
            'permanently_deleted'
        );
    END IF;
END $$;

COMMENT ON TYPE workspace_lifecycle_status IS 
'Workspace lifecycle states: active > inactive > suspended > archived > pending_deletion > soft_deleted > permanently_deleted';

-- =====================================================================================
-- B2. STORES TABLE ENHANCEMENTS
-- =====================================================================================

-- Add lifecycle and metadata columns to stores table
DO $$ 
BEGIN
    -- Lifecycle status
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'stores' 
        AND column_name = 'lifecycle_status'
    ) THEN
        ALTER TABLE public.stores 
        ADD COLUMN lifecycle_status workspace_lifecycle_status DEFAULT 'active'::workspace_lifecycle_status;
    END IF;

    -- Business metadata
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'legal_business_name') THEN
        ALTER TABLE public.stores ADD COLUMN legal_business_name TEXT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'business_description') THEN
        ALTER TABLE public.stores ADD COLUMN business_description TEXT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'display_name') THEN
        ALTER TABLE public.stores ADD COLUMN display_name TEXT;
    END IF;

    -- Contact information
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'alternate_contact') THEN
        ALTER TABLE public.stores ADD COLUMN alternate_contact TEXT;
    END IF;

    -- Location details
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'district') THEN
        ALTER TABLE public.stores ADD COLUMN district TEXT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'landmark') THEN
        ALTER TABLE public.stores ADD COLUMN landmark TEXT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'address_line_2') THEN
        ALTER TABLE public.stores ADD COLUMN address_line_2 TEXT;
    END IF;

    -- Archive metadata
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'archived_at') THEN
        ALTER TABLE public.stores ADD COLUMN archived_at TIMESTAMPTZ;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'archived_by') THEN
        ALTER TABLE public.stores ADD COLUMN archived_by UUID REFERENCES auth.users(id);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'archive_reason') THEN
        ALTER TABLE public.stores ADD COLUMN archive_reason TEXT;
    END IF;

    -- Deletion metadata
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'deleted_at') THEN
        ALTER TABLE public.stores ADD COLUMN deleted_at TIMESTAMPTZ;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'deleted_by') THEN
        ALTER TABLE public.stores ADD COLUMN deleted_by UUID REFERENCES auth.users(id);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'deletion_reason') THEN
        ALTER TABLE public.stores ADD COLUMN deletion_reason TEXT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'scheduled_purge_at') THEN
        ALTER TABLE public.stores ADD COLUMN scheduled_purge_at TIMESTAMPTZ;
    END IF;

    -- Restoration metadata
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'restored_at') THEN
        ALTER TABLE public.stores ADD COLUMN restored_at TIMESTAMPTZ;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'restored_by') THEN
        ALTER TABLE public.stores ADD COLUMN restored_by UUID REFERENCES auth.users(id);
    END IF;

    -- Subscription metadata
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'subscription_plan') THEN
        ALTER TABLE public.stores ADD COLUMN subscription_plan TEXT DEFAULT 'free';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'subscription_status') THEN
        ALTER TABLE public.stores ADD COLUMN subscription_status TEXT DEFAULT 'active';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'plan_started_at') THEN
        ALTER TABLE public.stores ADD COLUMN plan_started_at TIMESTAMPTZ DEFAULT NOW();
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'plan_expires_at') THEN
        ALTER TABLE public.stores ADD COLUMN plan_expires_at TIMESTAMPTZ;
    END IF;

    -- Workspace preferences
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'is_default_workspace') THEN
        ALTER TABLE public.stores ADD COLUMN is_default_workspace BOOLEAN DEFAULT FALSE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'last_accessed_at') THEN
        ALTER TABLE public.stores ADD COLUMN last_accessed_at TIMESTAMPTZ;
    END IF;

    -- Cached counts
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'worker_count') THEN
        ALTER TABLE public.stores ADD COLUMN worker_count INTEGER DEFAULT 0;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'branch_count') THEN
        ALTER TABLE public.stores ADD COLUMN branch_count INTEGER DEFAULT 1;
    END IF;
END $$;

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_stores_lifecycle_status ON public.stores(lifecycle_status);
CREATE INDEX IF NOT EXISTS idx_stores_archived_at ON public.stores(archived_at) WHERE archived_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_stores_deleted_at ON public.stores(deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_stores_subscription_plan ON public.stores(subscription_plan);
CREATE INDEX IF NOT EXISTS idx_stores_last_accessed_at ON public.stores(last_accessed_at);

COMMENT ON COLUMN public.stores.lifecycle_status IS 'Current lifecycle stage of the workspace';
COMMENT ON COLUMN public.stores.worker_count IS 'Cached count of active workers';
COMMENT ON COLUMN public.stores.branch_count IS 'Cached count of active branches';

-- =====================================================================================
-- B3. BRANCHES TABLE
-- =====================================================================================

CREATE TABLE IF NOT EXISTS public.branches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    branch_code TEXT NOT NULL,
    name TEXT NOT NULL,
    branch_type TEXT DEFAULT 'branch', -- 'main', 'branch', 'warehouse', 'dark_store'
    
    -- Contact and location
    address TEXT,
    address_line_2 TEXT,
    city TEXT,
    district TEXT,
    state TEXT,
    pincode TEXT,
    landmark TEXT,
    contact_email TEXT,
    contact_mobile TEXT,
    
    -- Branch manager
    manager_id UUID REFERENCES auth.users(id),
    
    -- Status
    is_default BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    lifecycle_status workspace_lifecycle_status DEFAULT 'active'::workspace_lifecycle_status,
    
    -- Archive and deletion
    archived_at TIMESTAMPTZ,
    archived_by UUID REFERENCES auth.users(id),
    deleted_at TIMESTAMPTZ,
    deleted_by UUID REFERENCES auth.users(id),
    
    -- Timestamps
    opening_date DATE DEFAULT CURRENT_DATE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    
    UNIQUE(store_id, branch_code)
);

ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their branches" ON public.branches;
CREATE POLICY "Users can view their branches"
    ON public.branches FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.auth_user_id = auth.uid()
            AND p.store_id = branches.store_id
        )
    );

DROP POLICY IF EXISTS "Owners can manage branches" ON public.branches;
CREATE POLICY "Owners can manage branches"
    ON public.branches FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.auth_user_id = auth.uid()
            AND p.store_id = branches.store_id
            AND p.is_store_owner = TRUE
        )
    );

CREATE INDEX IF NOT EXISTS idx_branches_store_id ON public.branches(store_id);
CREATE INDEX IF NOT EXISTS idx_branches_lifecycle_status ON public.branches(lifecycle_status);

-- =====================================================================================
-- B4. WORKSPACE LIFECYCLE AUDIT
-- =====================================================================================

CREATE TABLE IF NOT EXISTS public.workspace_lifecycle_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
    event_type TEXT NOT NULL,
    old_status workspace_lifecycle_status,
    new_status workspace_lifecycle_status,
    performed_by UUID REFERENCES auth.users(id),
    reason TEXT,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.workspace_lifecycle_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view lifecycle events" ON public.workspace_lifecycle_events;
CREATE POLICY "Users can view lifecycle events"
    ON public.workspace_lifecycle_events FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.auth_user_id = auth.uid()
            AND p.store_id = workspace_lifecycle_events.store_id
        )
    );

CREATE INDEX IF NOT EXISTS idx_lifecycle_events_store_id ON public.workspace_lifecycle_events(store_id);
CREATE INDEX IF NOT EXISTS idx_lifecycle_events_created_at ON public.workspace_lifecycle_events(created_at DESC);

-- =====================================================================================
-- B5. WORKSPACE LIFECYCLE FUNCTIONS
-- =====================================================================================

-- Archive Workspace
CREATE OR REPLACE FUNCTION public.fn_archive_workspace(
    p_store_id UUID,
    p_archived_by UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    UPDATE public.stores
    SET 
        lifecycle_status = 'archived'::workspace_lifecycle_status,
        archived_at = NOW(),
        archived_by = p_archived_by,
        archive_reason = p_reason,
        updated_at = NOW()
    WHERE id = p_store_id;
    
    INSERT INTO public.workspace_lifecycle_events (
        store_id, event_type, old_status, new_status, performed_by, reason
    ) VALUES (
        p_store_id, 'archived', 'active'::workspace_lifecycle_status, 
        'archived'::workspace_lifecycle_status, p_archived_by, p_reason
    );
    
    RETURN TRUE;
END;
$$;

-- Restore Workspace
CREATE OR REPLACE FUNCTION public.fn_restore_workspace(
    p_store_id UUID,
    p_restored_by UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    UPDATE public.stores
    SET 
        lifecycle_status = 'active'::workspace_lifecycle_status,
        restored_at = NOW(),
        restored_by = p_restored_by,
        archived_at = NULL,
        deleted_at = NULL,
        updated_at = NOW()
    WHERE id = p_store_id;
    
    INSERT INTO public.workspace_lifecycle_events (
        store_id, event_type, new_status, performed_by
    ) VALUES (
        p_store_id, 'restored', 'active'::workspace_lifecycle_status, p_restored_by
    );
    
    RETURN TRUE;
END;
$$;

-- Soft Delete Workspace
CREATE OR REPLACE FUNCTION public.fn_soft_delete_workspace(
    p_store_id UUID,
    p_deleted_by UUID,
    p_reason TEXT DEFAULT NULL,
    p_recovery_days INTEGER DEFAULT 30
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    UPDATE public.stores
    SET 
        lifecycle_status = 'soft_deleted'::workspace_lifecycle_status,
        deleted_at = NOW(),
        deleted_by = p_deleted_by,
        deletion_reason = p_reason,
        scheduled_purge_at = NOW() + (p_recovery_days || ' days')::INTERVAL,
        updated_at = NOW()
    WHERE id = p_store_id;
    
    INSERT INTO public.workspace_lifecycle_events (
        store_id, event_type, new_status, performed_by, reason
    ) VALUES (
        p_store_id, 'soft_deleted', 'soft_deleted'::workspace_lifecycle_status, 
        p_deleted_by, p_reason
    );
    
    RETURN TRUE;
END;
$$;

-- Update Worker Count
CREATE OR REPLACE FUNCTION public.fn_update_worker_count(p_store_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO v_count
    FROM public.store_workers
    WHERE store_id = p_store_id AND is_active = TRUE;
    
    UPDATE public.stores
    SET worker_count = v_count, updated_at = NOW()
    WHERE id = p_store_id;
    
    RETURN v_count;
END;
$$;

-- Update Branch Count
CREATE OR REPLACE FUNCTION public.fn_update_branch_count(p_store_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO v_count
    FROM public.branches
    WHERE store_id = p_store_id 
    AND is_active = TRUE
    AND lifecycle_status = 'active'::workspace_lifecycle_status;
    
    UPDATE public.stores
    SET branch_count = v_count, updated_at = NOW()
    WHERE id = p_store_id;
    
    RETURN v_count;
END;
$$;

-- =====================================================================================
-- B6. AUTOMATIC COUNT SYNC TRIGGERS
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.trg_fn_sync_worker_count()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
        PERFORM public.fn_update_worker_count(NEW.store_id);
    ELSIF TG_OP = 'DELETE' THEN
        PERFORM public.fn_update_worker_count(OLD.store_id);
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_worker_count ON public.store_workers;
CREATE TRIGGER trg_sync_worker_count
    AFTER INSERT OR UPDATE OF is_active OR DELETE
    ON public.store_workers
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_fn_sync_worker_count();

CREATE OR REPLACE FUNCTION public.trg_fn_sync_branch_count()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
        PERFORM public.fn_update_branch_count(NEW.store_id);
    ELSIF TG_OP = 'DELETE' THEN
        PERFORM public.fn_update_branch_count(OLD.store_id);
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_branch_count ON public.branches;
CREATE TRIGGER trg_sync_branch_count
    AFTER INSERT OR UPDATE OF is_active, lifecycle_status OR DELETE
    ON public.branches
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_fn_sync_branch_count();

COMMIT;

-- =====================================================================================
-- VERIFICATION QUERIES (Run separately to test)
-- =====================================================================================

-- Check worker default view fix
-- SELECT email, role, default_redirect_view, custom_permissions 
-- FROM public.profiles 
-- WHERE is_store_owner = FALSE LIMIT 5;

-- Check avatar sync
-- SELECT sw.username, sw.avatar_url, p.avatar_url 
-- FROM public.store_workers sw
-- LEFT JOIN public.profiles p ON sw.auth_user_id = p.auth_user_id
-- LIMIT 5;

-- Check stores lifecycle columns
-- SELECT column_name, data_type 
-- FROM information_schema.columns 
-- WHERE table_schema = 'public' AND table_name = 'stores' 
-- AND column_name LIKE '%lifecycle%';

-- Check branches table
-- SELECT table_name FROM information_schema.tables 
-- WHERE table_schema = 'public' AND table_name = 'branches';

-- =====================================================================================
-- END OF PHASE 100 MIGRATION
-- =====================================================================================
