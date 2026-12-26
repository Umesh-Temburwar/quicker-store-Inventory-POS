-- ============================================================================
-- QUIKER ERP — PHASE 117 (PERMANENT ACCOUNT & WORKSPACE DELETION FIX)
-- File: supabase/migrations/117_phase117_permanent_account_and_workspace_delete.sql
-- ============================================================================
-- Run this single SQL file in Supabase Dashboard -> SQL Editor.
-- Safe to re-run (100% idempotent). Assumes Phase 116 has been applied
-- (or safely checks every optional table before touching it).
--
-- ROOT CAUSES FIXED:
--   1. public.rider_cod_settlements.store_id used ON DELETE RESTRICT, which
--      blocked deleting a workspace (store). Rewritten to ON DELETE CASCADE.
--   2. Several columns referencing auth.users(id) had NO ON DELETE clause
--      (stores.archived_by/deleted_by/restored_by, branches.manager_id/
--      archived_by/deleted_by, workspace_lifecycle_events.performed_by,
--      catalogue submission submitted_by/reviewed_by), blocking DELETE FROM
--      auth.users with error 23503 (foreign_key_violation). Rewritten to
--      ON DELETE SET NULL where nullable.
--   3. fn_delete_workspace_permanently() previously used only a static list of
--      tables. It now ALSO sweeps pg_constraint dynamically across EVERY foreign
--      key referencing public.stores(id) so ZERO FK errors can ever happen.
--   4. Adds fn_delete_my_account_permanently(p_confirm_email, p_reason) and
--      fn_get_my_account_deletion_preview() so users can permanently delete
--      their entire Quiker ERP account (single-owner stores + profiles +
--      memberships + device settings + auth.users).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. FIX BLOCKING FOREIGN KEY CONSTRAINTS (NO ACTION / RESTRICT -> SAFE RULES)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_fk RECORD;
    v_is_nullable BOOLEAN;
    v_action_sql TEXT;
BEGIN
    -- A. Convert public.rider_cod_settlements.store_id RESTRICT -> CASCADE
    FOR v_fk IN
        SELECT con.conname,
               ns.nspname AS schema_name,
               rel.relname AS table_name,
               att.attname AS column_name
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace ns ON ns.oid = rel.relnamespace
        JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
        WHERE con.contype = 'f'
          AND con.confrelid = 'public.stores'::regclass
          AND array_length(con.conkey, 1) = 1
          AND con.confdeltype = 'r' -- RESTRICT
    LOOP
        EXECUTE format(
            'ALTER TABLE %I.%I DROP CONSTRAINT %I;',
            v_fk.schema_name, v_fk.table_name, v_fk.conname
        );
        EXECUTE format(
            'ALTER TABLE %I.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.stores(id) ON DELETE CASCADE;',
            v_fk.schema_name, v_fk.table_name, v_fk.conname, v_fk.column_name
        );
    END LOOP;

    -- B. Convert nullable public.* columns referencing auth.users(id) with
    --    NO ACTION ('a') or RESTRICT ('r') to ON DELETE SET NULL
    FOR v_fk IN
        SELECT con.conname,
               ns.nspname AS schema_name,
               rel.relname AS table_name,
               att.attname AS column_name,
               att.attnotnull AS is_not_null
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace ns ON ns.oid = rel.relnamespace
        JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
        WHERE con.contype = 'f'
          AND con.confrelid = 'auth.users'::regclass
          AND ns.nspname = 'public'
          AND array_length(con.conkey, 1) = 1
          AND con.confdeltype IN ('a', 'r')
    LOOP
        v_is_nullable := NOT v_fk.is_not_null;
        IF v_is_nullable THEN
            v_action_sql := 'ON DELETE SET NULL';
            EXECUTE format(
                'ALTER TABLE %I.%I DROP CONSTRAINT %I;',
                v_fk.schema_name, v_fk.table_name, v_fk.conname
            );
            EXECUTE format(
                'ALTER TABLE %I.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES auth.users(id) %s;',
                v_fk.schema_name, v_fk.table_name, v_fk.conname, v_fk.column_name, v_action_sql
            );
        END IF;
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 2. INTERNAL HELPER: COMPLETELY PURGE A STORE (NEVER EXPOSED TO CLIENTS!)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_internal_purge_store(p_store_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $func$
DECLARE
    v_tbl TEXT;
    v_fk RECORD;
    v_pass INT;
    v_child_tables TEXT[] := ARRAY[
        'ecommerce_order_item_allocations',
        'ecommerce_order_status_history',
        'ecommerce_order_items',
        'stock_reservations',
        'coupon_redemptions',
        'ecommerce_orders',
        'rider_cod_settlements',
        'rider_location_logs',
        'riders',
        'delivery_zones',
        'sale_batch_allocations',
        'sale_items',
        'product_returns',
        'supplier_returns',
        'sales',
        'udhar_transactions',
        'udhar_customers',
        'damage_records',
        'stock_movements',
        'purchases',
        'batches',
        'product_barcodes',
        'products',
        'suppliers',
        'expenses',
        'admin_audit_logs',
        'audit_logs',
        'offline_sync_queue',
        'catalog_import_logs',
        'app_notifications',
        'store_settings',
        'promotional_banners',
        'coupons',
        'categories',
        'brands',
        'units',
        'payment_transactions',
        'subscription_invoices',
        'subscriptions',
        'store_notification_preferences',
        'store_product_adoptions',
        'state_catalogue_contributions',
        'business_locations',
        'workspace_lifecycle_events',
        'branches',
        'store_workers',
        'business_invitations',
        'business_categories',
        'business_counters',
        'business_branches',
        'business_settings',
        'business_memberships'
    ];
BEGIN
    IF p_store_id IS NULL THEN
        RETURN;
    END IF;

    -- Nullify onboarding draft reference first
    IF to_regclass('public.onboarding_drafts') IS NOT NULL THEN
        UPDATE public.onboarding_drafts
        SET created_store_id = NULL, updated_at = NOW()
        WHERE created_store_id = p_store_id;
    END IF;

    -- Detach profiles pointing at this store
    PERFORM set_config('app.trusted_workspace_switch', 'on', true);
    IF to_regclass('public.profiles') IS NOT NULL THEN
        UPDATE public.profiles
        SET store_id = CASE WHEN store_id = p_store_id THEN NULL ELSE store_id END,
            active_store_id = CASE WHEN active_store_id = p_store_id THEN NULL ELSE active_store_id END,
            active_branch_id = CASE WHEN store_id = p_store_id OR active_store_id = p_store_id THEN NULL ELSE active_branch_id END,
            is_store_owner = CASE WHEN store_id = p_store_id THEN FALSE ELSE is_store_owner END,
            updated_at = NOW()
        WHERE store_id = p_store_id OR active_store_id = p_store_id;
    END IF;

    -- Pass 1: ordered explicit delete across all known tenant tables
    FOREACH v_tbl IN ARRAY v_child_tables LOOP
        IF to_regclass('public.' || v_tbl) IS NOT NULL
           AND EXISTS (
               SELECT 1
               FROM information_schema.columns
               WHERE table_schema = 'public'
                 AND table_name = v_tbl
                 AND column_name = 'store_id'
           ) THEN
            EXECUTE format('DELETE FROM public.%I WHERE store_id = $1;', v_tbl) USING p_store_id;
        END IF;
    END LOOP;

    -- Pass 2: dynamic pg_constraint sweep across EVERY remaining FK referencing public.stores(id)
    -- (Handles custom/future tables and nullable columns like reported_by_store!)
    FOR v_pass IN 1..2 LOOP
        FOR v_fk IN
            SELECT ns.nspname AS schema_name,
                   rel.relname AS table_name,
                   att.attname AS column_name,
                   att.attnotnull AS is_not_null
            FROM pg_constraint con
            JOIN pg_class rel ON rel.oid = con.conrelid
            JOIN pg_namespace ns ON ns.oid = rel.relnamespace
            JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
            WHERE con.contype = 'f'
              AND con.confrelid = 'public.stores'::regclass
              AND ns.nspname = 'public'
              AND rel.relname <> 'profiles'
              AND array_length(con.conkey, 1) = 1
        LOOP
            IF v_fk.is_not_null THEN
                EXECUTE format(
                    'DELETE FROM %I.%I WHERE %I = $1;',
                    v_fk.schema_name, v_fk.table_name, v_fk.column_name
                ) USING p_store_id;
            ELSE
                EXECUTE format(
                    'UPDATE %I.%I SET %I = NULL WHERE %I = $1;',
                    v_fk.schema_name, v_fk.table_name, v_fk.column_name, v_fk.column_name
                ) USING p_store_id;
            END IF;
        END LOOP;
    END LOOP;

    -- Finally delete the store itself
    DELETE FROM public.stores WHERE id = p_store_id;
END;
$func$;

-- Lock down internal helper completely (callable ONLY by server RPCs & service_role!)
REVOKE ALL ON FUNCTION public.fn_internal_purge_store(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_internal_purge_store(UUID) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. UPGRADED PUBLIC WORKSPACE DELETE (USES DYNAMIC FK SWEEP)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_delete_workspace_permanently(
    p_store_id UUID,
    p_confirm_code TEXT,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $func$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_store RECORD;
    v_next_store_id UUID := NULL;
    v_next_branch_id UUID := NULL;
    v_next_is_owner BOOLEAN := FALSE;
    v_next_role TEXT := 'Owner';
    v_remaining INT := 0;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Authentication required.');
    END IF;

    IF p_store_id IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Workspace ID is required.');
    END IF;

    SELECT id, code, name INTO v_store
    FROM public.stores
    WHERE id = p_store_id
    FOR UPDATE;

    IF v_store.id IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Workspace not found.');
    END IF;

    IF NOT public.fn_is_caller_workspace_owner(p_store_id) THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Only the workspace owner can permanently delete it.');
    END IF;

    IF UPPER(TRIM(COALESCE(p_confirm_code, ''))) <> UPPER(TRIM(COALESCE(v_store.code, ''))) THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Confirmation code does not match workspace code.');
    END IF;

    -- Find caller's next active workspace before deleting this one
    IF to_regclass('public.business_memberships') IS NOT NULL THEN
        SELECT m.store_id, m.default_branch_id,
               (m.is_primary_owner OR LOWER(COALESCE(m.role, '')) IN ('owner', 'store_admin')),
               COALESCE(m.role, 'Owner')
        INTO v_next_store_id, v_next_branch_id, v_next_is_owner, v_next_role
        FROM public.business_memberships m
        JOIN public.stores s ON s.id = m.store_id
        WHERE m.auth_user_id = v_uid
          AND m.status = 'active'
          AND s.id <> p_store_id
          AND s.deleted_at IS NULL
          AND s.archived_at IS NULL
          AND COALESCE(s.status, 'active') <> 'archived'
        ORDER BY m.last_accessed_at DESC NULLS LAST, s.created_at DESC
        LIMIT 1;

        SELECT COUNT(*) INTO v_remaining
        FROM public.business_memberships m
        JOIN public.stores s ON s.id = m.store_id
        WHERE m.auth_user_id = v_uid
          AND m.status = 'active'
          AND s.id <> p_store_id
          AND s.deleted_at IS NULL
          AND s.archived_at IS NULL
          AND COALESCE(s.status, 'active') <> 'archived';
    END IF;

    -- Purge all tenant data & FKs cleanly, then delete store row
    PERFORM public.fn_internal_purge_store(p_store_id);

    -- Move caller profile cleanly to next workspace (or onboarding if none remain)
    IF v_next_store_id IS NOT NULL AND v_next_branch_id IS NULL AND to_regclass('public.business_branches') IS NOT NULL THEN
        SELECT id INTO v_next_branch_id
        FROM public.business_branches
        WHERE store_id = v_next_store_id AND is_active = TRUE
        ORDER BY is_default DESC, created_at ASC
        LIMIT 1;
    END IF;

    PERFORM set_config('app.trusted_workspace_switch', 'on', true);
    UPDATE public.profiles
    SET store_id = v_next_store_id,
        active_store_id = v_next_store_id,
        active_branch_id = v_next_branch_id,
        is_store_owner = CASE WHEN v_next_store_id IS NULL THEN FALSE ELSE v_next_is_owner END,
        role = CASE
            WHEN public.is_super_admin() THEN role
            WHEN v_next_store_id IS NULL THEN 'Owner'
            WHEN v_next_is_owner THEN 'Owner'
            ELSE v_next_role
        END,
        default_redirect_view = CASE WHEN v_next_store_id IS NULL THEN 'onboarding' ELSE 'dashboard' END,
        updated_at = NOW()
    WHERE id = v_uid OR auth_user_id = v_uid;

    RETURN jsonb_build_object(
        'success', TRUE,
        'message', 'Workspace permanently deleted.',
        'deleted_store_id', v_store.id,
        'deleted_store_code', v_store.code,
        'deleted_store_name', v_store.name,
        'next_store_id', v_next_store_id,
        'next_branch_id', v_next_branch_id,
        'remaining_workspaces', v_remaining
    );
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object(
        'success', FALSE,
        'error', 'Delete failed: ' || SQLERRM
    );
END;
$func$;

-- ----------------------------------------------------------------------------
-- 4. ACCOUNT DELETION PREVIEW (SHOWS EXACT STORES AFFECTED)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_get_my_account_deletion_preview()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $func$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_email TEXT := '';
    v_owned JSONB := '[]'::jsonb;
    v_memberships INT := 0;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Authentication required.');
    END IF;

    SELECT LOWER(TRIM(COALESCE(email, ''))) INTO v_email
    FROM auth.users WHERE id = v_uid;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'store_id', s.id,
        'code', s.code,
        'name', s.name
    ) ORDER BY s.created_at DESC), '[]'::jsonb)
    INTO v_owned
    FROM public.stores s
    WHERE s.owner_auth_user_id = v_uid
       OR s.owner_id IN (SELECT id FROM public.profiles WHERE id = v_uid OR auth_user_id = v_uid);

    IF to_regclass('public.business_memberships') IS NOT NULL THEN
        SELECT COUNT(*) INTO v_memberships
        FROM public.business_memberships
        WHERE auth_user_id = v_uid;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'email', v_email,
        'owned_stores', v_owned,
        'memberships_count', v_memberships
    );
END;
$func$;

-- ----------------------------------------------------------------------------
-- 5. PERMANENT ACCOUNT DELETION (DELETES OWNED STORES + PROFILE + auth.users)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_delete_my_account_permanently(
    p_confirm_email TEXT,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $func$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_email TEXT;
    v_profile_ids UUID[];
    v_store_rec RECORD;
    v_co_owner RECORD;
    v_deleted_stores INT := 0;
    v_transferred_stores INT := 0;
    v_fk RECORD;
    v_prof_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Authentication required.');
    END IF;

    SELECT LOWER(TRIM(COALESCE(email, '')))
    INTO v_email
    FROM auth.users
    WHERE id = v_uid;

    IF v_email IS NULL OR v_email = '' THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Account record not found.');
    END IF;

    IF LOWER(TRIM(COALESCE(p_confirm_email, ''))) <> v_email THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Confirmation email does not match your account email.'
        );
    END IF;

    -- Collect all profile IDs tied to this auth user
    SELECT COALESCE(array_agg(id), ARRAY[]::uuid[])
    INTO v_profile_ids
    FROM public.profiles
    WHERE id = v_uid OR auth_user_id = v_uid;

    -- Step 1: Handle every store owned by this user
    FOR v_store_rec IN
        SELECT DISTINCT s.id, s.code, s.name
        FROM public.stores s
        WHERE s.owner_auth_user_id = v_uid
           OR s.owner_id = ANY(v_profile_ids)
    LOOP
        v_co_owner := NULL;
        IF to_regclass('public.business_memberships') IS NOT NULL THEN
            SELECT m.auth_user_id, m.profile_id
            INTO v_co_owner
            FROM public.business_memberships m
            WHERE m.store_id = v_store_rec.id
              AND m.auth_user_id <> v_uid
              AND m.status = 'active'
              AND (m.is_primary_owner = TRUE OR LOWER(COALESCE(m.role, '')) IN ('owner', 'store_admin'))
            ORDER BY m.is_primary_owner DESC, m.created_at ASC
            LIMIT 1;
        END IF;

        IF v_co_owner.auth_user_id IS NOT NULL THEN
            -- Transfer store ownership to co-owner rather than wiping their business
            UPDATE public.stores
            SET owner_auth_user_id = v_co_owner.auth_user_id,
                owner_id = v_co_owner.profile_id,
                updated_at = NOW()
            WHERE id = v_store_rec.id;
            v_transferred_stores := v_transferred_stores + 1;
        ELSE
            -- Permanently purge solo-owned store and all its data
            PERFORM public.fn_internal_purge_store(v_store_rec.id);
            v_deleted_stores := v_deleted_stores + 1;
        END IF;
    END LOOP;

    -- Step 2: Clean user-scoped tables
    IF to_regclass('public.user_device_security_settings') IS NOT NULL THEN
        DELETE FROM public.user_device_security_settings WHERE auth_user_id = v_uid;
    END IF;
    IF to_regclass('public.onboarding_drafts') IS NOT NULL THEN
        DELETE FROM public.onboarding_drafts WHERE auth_user_id = v_uid;
    END IF;
    IF to_regclass('public.business_memberships') IS NOT NULL THEN
        DELETE FROM public.business_memberships WHERE auth_user_id = v_uid;
    END IF;
    IF to_regclass('public.store_workers') IS NOT NULL THEN
        DELETE FROM public.store_workers
        WHERE auth_user_id = v_uid OR profile_id = ANY(v_profile_ids);
    END IF;

    -- Step 3: Dynamically clean EVERY FK in public.* referencing public.profiles(id)
    FOREACH v_prof_id IN ARRAY v_profile_ids LOOP
        FOR v_fk IN
            SELECT ns.nspname AS schema_name,
                   rel.relname AS table_name,
                   att.attname AS column_name,
                   att.attnotnull AS is_not_null
            FROM pg_constraint con
            JOIN pg_class rel ON rel.oid = con.conrelid
            JOIN pg_namespace ns ON ns.oid = rel.relnamespace
            JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
            WHERE con.contype = 'f'
              AND con.confrelid = 'public.profiles'::regclass
              AND ns.nspname = 'public'
              AND array_length(con.conkey, 1) = 1
        LOOP
            IF v_fk.is_not_null THEN
                EXECUTE format(
                    'DELETE FROM %I.%I WHERE %I = $1;',
                    v_fk.schema_name, v_fk.table_name, v_fk.column_name
                ) USING v_prof_id;
            ELSE
                EXECUTE format(
                    'UPDATE %I.%I SET %I = NULL WHERE %I = $1;',
                    v_fk.schema_name, v_fk.table_name, v_fk.column_name, v_fk.column_name
                ) USING v_prof_id;
            END IF;
        END LOOP;
    END LOOP;

    -- Step 4: Dynamically clean EVERY FK in public.* referencing auth.users(id)
    FOR v_fk IN
        SELECT ns.nspname AS schema_name,
               rel.relname AS table_name,
               att.attname AS column_name,
               att.attnotnull AS is_not_null
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace ns ON ns.oid = rel.relnamespace
        JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
        WHERE con.contype = 'f'
          AND con.confrelid = 'auth.users'::regclass
          AND ns.nspname = 'public'
          AND array_length(con.conkey, 1) = 1
    LOOP
        IF v_fk.is_not_null THEN
            EXECUTE format(
                'DELETE FROM %I.%I WHERE %I = $1;',
                v_fk.schema_name, v_fk.table_name, v_fk.column_name
            ) USING v_uid;
        ELSE
            EXECUTE format(
                'UPDATE %I.%I SET %I = NULL WHERE %I = $1;',
                v_fk.schema_name, v_fk.table_name, v_fk.column_name, v_fk.column_name
            ) USING v_uid;
        END IF;
    END LOOP;

    -- Step 5: Delete profile row(s)
    PERFORM set_config('app.trusted_workspace_switch', 'on', true);
    DELETE FROM public.profiles WHERE id = v_uid OR auth_user_id = v_uid;

    -- Step 6: Permanently delete the Supabase Auth user record
    -- (Cascades auth.identities, auth.sessions, auth.refresh_tokens, auth.mfa_factors)
    DELETE FROM auth.users WHERE id = v_uid;

    RETURN jsonb_build_object(
        'success', TRUE,
        'message', 'Account permanently deleted.',
        'deleted_user_id', v_uid,
        'deleted_email', v_email,
        'deleted_stores_count', v_deleted_stores,
        'transferred_stores_count', v_transferred_stores
    );
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object(
        'success', FALSE,
        'error', 'Account deletion failed: ' || SQLERRM
    );
END;
$func$;

-- Strict grants (authenticated only — never PUBLIC/anon)
REVOKE ALL ON FUNCTION public.fn_delete_workspace_permanently(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_get_my_account_deletion_preview() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_delete_my_account_permanently(TEXT, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_delete_workspace_permanently(UUID, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_get_my_account_deletion_preview() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_delete_my_account_permanently(TEXT, TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

SELECT
    'phase_117_complete' AS status,
    (SELECT COUNT(*) FROM pg_proc WHERE proname = 'fn_delete_my_account_permanently') AS delete_account_rpc,
    (SELECT COUNT(*) FROM pg_proc WHERE proname = 'fn_delete_workspace_permanently') AS delete_workspace_rpc,
    (SELECT COUNT(*) FROM pg_constraint con JOIN pg_class rel ON rel.oid = con.conrelid WHERE con.contype = 'f' AND con.confrelid = 'public.stores'::regclass AND con.confdeltype = 'r') AS remaining_restrict_store_fks;
