-- ============================================================================
-- QUIKER ERP — PHASE 116 (SINGLE ALL-IN-ONE COMPLETE SQL UPDATE)
-- File: supabase/migrations/116_phase116_all_in_one_complete_update.sql
-- ============================================================================
-- Run ONLY this single SQL file once in Supabase Dashboard -> SQL Editor.
-- It is 100% idempotent (safe to re-run even if Phase 115 was already applied)
-- and includes EVERYTHING:
--   1. All Phase 115 updates (workspace permanent delete/archive/restore fixes,
--      live workspace summary counts, per-device Master Password lock table &
--      RPCs, strict cross-user public.profiles RLS + fn_update_my_profile,
--      signup mobile number trigger fix + backfill, and security hardening).
--   2. Phase 116 Branch Management RPCs for Settings -> Manage Branches:
--      - fn_update_business_branch(...)
--      - fn_set_default_branch(...)
--      - fn_archive_business_branch(...)
--      - Updated fn_get_my_workspaces() returning phone, address & pincode on
--        branches so Edit Branch loads full details cleanly.
-- ============================================================================
BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 0. PREREQUISITE CHECK
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regclass('public.profiles') IS NULL
       OR to_regclass('public.stores') IS NULL THEN
        RAISE EXCEPTION 'Phase 115 prerequisites missing: public.profiles or public.stores not found.';
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. ENSURE REQUIRED COLUMNS ON public.profiles & public.stores
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS phone VARCHAR(30),
    ADD COLUMN IF NOT EXISTS phone_country_code VARCHAR(10) NOT NULL DEFAULT '+91',
    ADD COLUMN IF NOT EXISTS avatar_url TEXT,
    ADD COLUMN IF NOT EXISTS master_passcode_hash VARCHAR(128),
    ADD COLUMN IF NOT EXISTS master_passcode_length INT,
    ADD COLUMN IF NOT EXISTS master_lock_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS master_unlock_method VARCHAR(20) NOT NULL DEFAULT 'both',
    ADD COLUMN IF NOT EXISTS master_passcode_configured_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS active_store_id UUID,
    ADD COLUMN IF NOT EXISTS active_branch_id UUID,
    ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS terms_version VARCHAR(24),
    ADD COLUMN IF NOT EXISTS last_workspace_switched_at TIMESTAMPTZ;

ALTER TABLE public.profiles
    ALTER COLUMN master_lock_enabled SET DEFAULT FALSE;

ALTER TABLE public.stores
    ADD COLUMN IF NOT EXISTS status VARCHAR(24) NOT NULL DEFAULT 'active',
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS archived_by UUID,
    ADD COLUMN IF NOT EXISTS archive_reason TEXT,
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_by UUID,
    ADD COLUMN IF NOT EXISTS deletion_reason TEXT,
    ADD COLUMN IF NOT EXISTS restored_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS restored_by UUID,
    ADD COLUMN IF NOT EXISTS scheduled_purge_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_stores_archived_at
    ON public.stores (archived_at) WHERE archived_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_stores_deleted_at
    ON public.stores (deleted_at) WHERE deleted_at IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. PER-DEVICE MASTER PASSWORD SETTINGS TABLE (DEVICE-WISE ON/OFF)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_device_security_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id UUID NOT NULL,
    device_id VARCHAR(128) NOT NULL,
    device_label VARCHAR(160),
    master_lock_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    master_unlock_method VARCHAR(20) NOT NULL DEFAULT 'both'
        CHECK (master_unlock_method IN ('both', 'password', 'fingerprint')),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_user_device_security UNIQUE (auth_user_id, device_id)
);

CREATE INDEX IF NOT EXISTS idx_user_device_sec_user
    ON public.user_device_security_settings (auth_user_id, last_seen_at DESC);

ALTER TABLE public.user_device_security_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.user_device_security_settings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_device_security_settings TO authenticated, service_role;

DO $$
DECLARE
    v_pol RECORD;
BEGIN
    FOR v_pol IN
        SELECT policyname FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'user_device_security_settings'
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.user_device_security_settings;', v_pol.policyname);
    END LOOP;
END $$;

CREATE POLICY "user_device_sec_select_own"
    ON public.user_device_security_settings
    FOR SELECT TO authenticated
    USING (auth_user_id = (SELECT auth.uid()));

CREATE POLICY "user_device_sec_insert_own"
    ON public.user_device_security_settings
    FOR INSERT TO authenticated
    WITH CHECK (auth_user_id = (SELECT auth.uid()));

CREATE POLICY "user_device_sec_update_own"
    ON public.user_device_security_settings
    FOR UPDATE TO authenticated
    USING (auth_user_id = (SELECT auth.uid()))
    WITH CHECK (auth_user_id = (SELECT auth.uid()));

CREATE POLICY "user_device_sec_delete_own"
    ON public.user_device_security_settings
    FOR DELETE TO authenticated
    USING (auth_user_id = (SELECT auth.uid()));

-- ----------------------------------------------------------------------------
-- 3. STRICT RLS & ANTI-TAMPERING ON public.profiles (FIX CROSS-USER UPDATES)
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.profiles FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

DO $$
DECLARE
    v_pol RECORD;
BEGIN
    FOR v_pol IN
        SELECT policyname FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'profiles'
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.profiles;', v_pol.policyname);
    END LOOP;
END $$;

-- Read ONLY:
--   1. Your own profile row
--   2. Super admin
--   3. Store owner viewing non-owner workers inside their own active store
CREATE POLICY "profiles_p115_select"
    ON public.profiles
    FOR SELECT TO authenticated
    USING (
        id = (SELECT auth.uid())
        OR auth_user_id = (SELECT auth.uid())
        OR public.is_super_admin()
        OR (
            store_id IS NOT NULL
            AND store_id = public.current_user_store_id()
            AND public.is_store_owner(store_id)
            AND COALESCE(is_store_owner, FALSE) = FALSE
        )
    );

-- Update ONLY your own profile row (or super admin).
-- Owners CANNOT directly UPDATE another user's profile row via REST API;
-- worker management happens exclusively through owner-scoped RPCs.
CREATE POLICY "profiles_p115_update_own"
    ON public.profiles
    FOR UPDATE TO authenticated
    USING (
        id = (SELECT auth.uid())
        OR auth_user_id = (SELECT auth.uid())
        OR public.is_super_admin()
    )
    WITH CHECK (
        id = (SELECT auth.uid())
        OR auth_user_id = (SELECT auth.uid())
        OR public.is_super_admin()
    );

-- Harden column guard trigger so clients cannot spoof privileged fields directly
CREATE OR REPLACE FUNCTION public.trg_fn_guard_profile_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_is_trusted BOOLEAN := COALESCE(current_setting('app.trusted_workspace_switch', true), '') = 'on';
BEGIN
    IF v_is_trusted OR current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
        RETURN NEW;
    END IF;

    IF (SELECT auth.uid()) IS NULL THEN
        RETURN NEW;
    END IF;

    IF NOT public.is_super_admin() THEN
        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id
           OR NEW.email IS DISTINCT FROM OLD.email
           OR NEW.store_id IS DISTINCT FROM OLD.store_id
           OR NEW.active_store_id IS DISTINCT FROM OLD.active_store_id
           OR NEW.active_branch_id IS DISTINCT FROM OLD.active_branch_id
           OR NEW.role IS DISTINCT FROM OLD.role
           OR NEW.is_store_owner IS DISTINCT FROM OLD.is_store_owner
           OR NEW.worker_code IS DISTINCT FROM OLD.worker_code
           OR NEW.admin_slot IS DISTINCT FROM OLD.admin_slot THEN
            RAISE EXCEPTION 'FORBIDDEN: Privileged profile fields cannot be modified directly.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_privileged_columns ON public.profiles;
CREATE TRIGGER trg_guard_profile_privileged_columns
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.trg_fn_guard_profile_privileged_columns();

-- Safe self-only profile update RPC (avatar, full_name, phone, country_code)
CREATE OR REPLACE FUNCTION public.fn_update_my_profile(
    p_full_name TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_phone_country_code TEXT DEFAULT NULL,
    p_avatar_url TEXT DEFAULT NULL,
    p_clear_avatar BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_profile_id UUID;
    v_clean_name TEXT;
    v_clean_phone TEXT;
    v_clean_cc TEXT;
    v_clean_avatar TEXT;
    v_row RECORD;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.';
    END IF;

    SELECT id INTO v_profile_id
    FROM public.profiles
    WHERE id = v_uid OR auth_user_id = v_uid
    ORDER BY (auth_user_id = v_uid) DESC, (id = v_uid) DESC
    LIMIT 1;

    IF v_profile_id IS NULL THEN
        v_profile_id := public.fn_resolve_or_provision_caller_profile();
    END IF;

    IF p_full_name IS NOT NULL THEN
        v_clean_name := LEFT(NULLIF(REGEXP_REPLACE(TRIM(p_full_name), '[[:cntrl:]]', '', 'g'), ''), 150);
    END IF;

    IF p_phone IS NOT NULL THEN
        v_clean_phone := LEFT(NULLIF(REGEXP_REPLACE(TRIM(p_phone), '[^0-9+\- ]', '', 'g'), ''), 30);
    END IF;

    IF p_phone_country_code IS NOT NULL THEN
        v_clean_cc := LEFT(COALESCE(NULLIF(REGEXP_REPLACE(TRIM(p_phone_country_code), '[^0-9+]', '', 'g'), ''), '+91'), 10);
    END IF;

    IF p_avatar_url IS NOT NULL THEN
        v_clean_avatar := NULLIF(TRIM(p_avatar_url), '');
        IF v_clean_avatar IS NOT NULL AND v_clean_avatar !~* '^https?://' THEN
            RAISE EXCEPTION 'INVALID_AVATAR_URL: Avatar URL must start with https:// or http://';
        END IF;
        v_clean_avatar := LEFT(v_clean_avatar, 1024);
    END IF;

    UPDATE public.profiles
    SET full_name = COALESCE(v_clean_name, full_name),
        phone = CASE
            WHEN p_phone IS NOT NULL THEN v_clean_phone
            ELSE phone
        END,
        phone_country_code = COALESCE(v_clean_cc, phone_country_code),
        avatar_url = CASE
            WHEN COALESCE(p_clear_avatar, FALSE) = TRUE THEN NULL
            WHEN p_avatar_url IS NOT NULL THEN v_clean_avatar
            ELSE avatar_url
        END,
        updated_at = NOW()
    WHERE id = v_profile_id
      AND (id = v_uid OR auth_user_id = v_uid)
    RETURNING id, email, full_name, phone, phone_country_code, avatar_url, updated_at
    INTO v_row;

    IF v_row.id IS NULL THEN
        RAISE EXCEPTION 'PROFILE_NOT_FOUND: Could not update caller profile.';
    END IF;

    RETURN jsonb_build_object(
        'id', v_row.id,
        'email', v_row.email,
        'full_name', v_row.full_name,
        'phone', v_row.phone,
        'phone_country_code', v_row.phone_country_code,
        'avatar_url', v_row.avatar_url,
        'updated_at', v_row.updated_at
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. MOBILE NUMBER FIX: handle_new_user() + TRIGGER + BACKFILL + PROFILE HEAL
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_catalog
AS $$
DECLARE
    v_clean_email TEXT := LOWER(TRIM(COALESCE(NEW.email, '')));
    v_meta JSONB := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
    v_req_role TEXT := NULLIF(TRIM(COALESCE(v_meta->>'role', '')), '');
    v_separate_onboarding BOOLEAN := LOWER(COALESCE(v_meta->>'separate_onboarding', 'false')) = 'true';
    v_has_shop_name BOOLEAN := NULLIF(TRIM(COALESCE(v_meta->>'shop_name', v_meta->>'business_name', '')), '') IS NOT NULL;
    v_store_id UUID := NULL;
    v_branch_id UUID := NULL;
    v_is_owner BOOLEAN := FALSE;
    v_role VARCHAR(50) := 'Owner';
    v_slot INTEGER := NULL;
    v_redirect VARCHAR(50) := 'onboarding';
    v_full_name VARCHAR(150);
    v_raw_phone TEXT;
    v_phone VARCHAR(30);
    v_country_code VARCHAR(10);
    v_terms_accepted BOOLEAN := LOWER(COALESCE(v_meta->>'terms_accepted', 'false')) = 'true';
    v_terms_version VARCHAR(24) := LEFT(NULLIF(TRIM(COALESCE(v_meta->>'terms_version', '')), ''), 24);
    v_shop_name VARCHAR(200);
    v_store_code VARCHAR(50);
    v_username VARCHAR(60);
    v_worker_code VARCHAR(40);
    v_existing_prof_id UUID := NULL;
    v_caller_worker_store_id UUID := NULL;
BEGIN
    v_full_name := LEFT(COALESCE(
        NULLIF(REGEXP_REPLACE(TRIM(COALESCE(v_meta->>'full_name', v_meta->>'name', '')), '[[:cntrl:]]', '', 'g'), ''),
        NULLIF(SPLIT_PART(v_clean_email, '@', 1), ''),
        'Quiker ERP User'
    ), 150);

    v_raw_phone := COALESCE(
        NULLIF(TRIM(COALESCE(v_meta->>'phone', '')), ''),
        NULLIF(TRIM(COALESCE(v_meta->>'mobile', '')), ''),
        NULLIF(TRIM(COALESCE(v_meta->>'phone_number', '')), ''),
        NULLIF(TRIM(COALESCE(v_meta->>'contact_phone', '')), ''),
        NULLIF(TRIM(COALESCE(NEW.phone, '')), '')
    );
    v_phone := LEFT(NULLIF(REGEXP_REPLACE(COALESCE(v_raw_phone, ''), '[^0-9+\- ]', '', 'g'), ''), 30);
    v_country_code := LEFT(COALESCE(NULLIF(REGEXP_REPLACE(TRIM(COALESCE(v_meta->>'country_code', '')), '[^0-9+]', '', 'g'), ''), '+91'), 10);

    -- Check if this auth user was provisioned inside store_workers
    IF to_regclass('public.store_workers') IS NOT NULL THEN
        SELECT store_id INTO v_caller_worker_store_id
        FROM public.store_workers
        WHERE LOWER(TRIM(login_email)) = v_clean_email
        LIMIT 1;
    END IF;

    -- 1. Legacy main store accounts (preserved safely)
    IF v_clean_email = 'yogeshwaridairy9896@gmail.com' THEN
        SELECT id INTO v_store_id FROM public.stores WHERE code = 'YOGESHWARI_MAIN' LIMIT 1;
        v_role := 'Owner';
        v_is_owner := TRUE;
        v_redirect := 'dashboard';
        v_worker_code := 'OWNER-01';
    ELSIF v_clean_email = 'nilusakhare2003@gmail.com' THEN
        SELECT id INTO v_store_id FROM public.stores WHERE code = 'YOGESHWARI_MAIN' LIMIT 1;
        v_role := 'Admin';
        v_slot := 1;
        v_redirect := 'pos';
        v_is_owner := FALSE;
        v_worker_code := 'ADMIN-01';

    -- 2. E-Commerce Customer signup
    ELSIF LOWER(COALESCE(v_req_role, '')) = 'customer' THEN
        v_role := 'customer';
        v_is_owner := FALSE;
        v_redirect := 'dashboard';
        v_store_id := NULL;

    -- 3. Authorized Worker row created via Owner RPC
    ELSIF v_caller_worker_store_id IS NOT NULL THEN
        v_store_id := v_caller_worker_store_id;
        v_role := CASE
            WHEN v_req_role IN ('Admin', 'Manager', 'Cashier', 'store_admin', 'store_manager', 'inventory_staff', 'admin', 'manager', 'cashier', 'packer', 'delivery_boy')
                THEN v_req_role
            ELSE 'Cashier'
        END;
        v_is_owner := FALSE;
        v_redirect := 'pos';
        v_username := LEFT(NULLIF(LOWER(TRIM(COALESCE(v_meta->>'username', ''))), ''), 60);
        v_worker_code := LEFT(NULLIF(UPPER(TRIM(COALESCE(v_meta->>'worker_code', ''))), ''), 40);

    -- 4. Separate personal-account onboarding (never honors spoofed super_admin/store_id!)
    ELSIF v_separate_onboarding OR NOT v_has_shop_name THEN
        v_role := 'Owner';
        v_is_owner := FALSE;
        v_store_id := NULL;
        v_redirect := 'onboarding';

    -- 5. Legacy signup supplying shop_name
    ELSE
        v_role := 'Owner';
        v_is_owner := TRUE;
        v_redirect := 'dashboard';
        v_worker_code := 'OWNER-01';
        v_shop_name := LEFT(TRIM(COALESCE(v_meta->>'shop_name', v_meta->>'business_name')), 200);
        v_store_code := 'QKR-' || UPPER(SUBSTR(REPLACE(gen_random_uuid()::text, '-', ''), 1, 8));

        INSERT INTO public.stores (
            code, name, email, phone, owner_auth_user_id, city, state, pincode,
            country, is_open, delivery_eta, is_active, status, onboarding_completed
        ) VALUES (
            v_store_code,
            v_shop_name,
            NULLIF(v_clean_email, ''),
            v_phone,
            NEW.id,
            LEFT(NULLIF(TRIM(COALESCE(v_meta->>'city', '')), ''), 100),
            LEFT(NULLIF(TRIM(COALESCE(v_meta->>'state', '')), ''), 100),
            LEFT(NULLIF(TRIM(COALESCE(v_meta->>'pincode', '')), ''), 15),
            'India',
            TRUE,
            '15-25 mins',
            TRUE,
            'active',
            TRUE
        )
        RETURNING id INTO v_store_id;

        IF to_regclass('public.business_branches') IS NOT NULL THEN
            INSERT INTO public.business_branches (
                store_id, branch_code, name, branch_type, is_default, is_active
            ) VALUES (
                v_store_id, 'MAIN', v_shop_name || ' â€” Main', 'main', TRUE, TRUE
            )
            RETURNING id INTO v_branch_id;
        END IF;
    END IF;

    v_username := LEFT(COALESCE(
        NULLIF(v_username, ''),
        NULLIF(LOWER(REGEXP_REPLACE(SPLIT_PART(v_clean_email, '@', 1), '[^a-zA-Z0-9_]+', '_', 'g')), ''),
        'user_' || SUBSTR(REPLACE(NEW.id::text, '-', ''), 1, 6)
    ), 60);

    SELECT id INTO v_existing_prof_id
    FROM public.profiles
    WHERE id = NEW.id
       OR auth_user_id = NEW.id
       OR (v_clean_email <> '' AND LOWER(TRIM(COALESCE(email, ''))) = v_clean_email)
    ORDER BY (id = NEW.id) DESC
    LIMIT 1;

    IF v_existing_prof_id IS NOT NULL THEN
        PERFORM set_config('app.trusted_workspace_switch', 'on', true);
        UPDATE public.profiles
        SET auth_user_id = NEW.id,
            store_id = COALESCE(public.profiles.store_id, v_store_id),
            active_store_id = COALESCE(public.profiles.active_store_id, v_store_id),
            active_branch_id = COALESCE(public.profiles.active_branch_id, v_branch_id),
            full_name = COALESCE(NULLIF(TRIM(public.profiles.full_name), ''), v_full_name),
            phone = COALESCE(NULLIF(TRIM(public.profiles.phone), ''), v_phone),
            phone_country_code = COALESCE(NULLIF(TRIM(public.profiles.phone_country_code), ''), v_country_code),
            terms_accepted_at = COALESCE(public.profiles.terms_accepted_at, CASE WHEN v_terms_accepted THEN NOW() ELSE NULL END),
            terms_version = COALESCE(public.profiles.terms_version, v_terms_version),
            is_active = TRUE,
            updated_at = NOW()
        WHERE id = v_existing_prof_id;
    ELSE
        INSERT INTO public.profiles (
            id, auth_user_id, store_id, active_store_id, active_branch_id,
            email, full_name, phone, phone_country_code,
            terms_accepted_at, terms_version,
            avatar_url, role, admin_slot, is_store_owner,
            username, worker_code, default_redirect_view,
            master_lock_enabled, is_active, created_at, updated_at
        ) VALUES (
            NEW.id,
            NEW.id,
            v_store_id,
            v_store_id,
            v_branch_id,
            NULLIF(v_clean_email, ''),
            v_full_name,
            v_phone,
            v_country_code,
            CASE WHEN v_terms_accepted THEN NOW() ELSE NULL END,
            v_terms_version,
            NULL,
            v_role,
            v_slot,
            v_is_owner,
            v_username,
            v_worker_code,
            v_redirect,
            FALSE,
            TRUE,
            NOW(),
            NOW()
        );
    END IF;

    IF v_store_id IS NOT NULL AND v_role <> 'customer' AND to_regclass('public.business_memberships') IS NOT NULL THEN
        INSERT INTO public.business_memberships (
            auth_user_id, profile_id, store_id, default_branch_id,
            role, is_primary_owner, status
        ) VALUES (
            NEW.id,
            COALESCE(v_existing_prof_id, NEW.id),
            v_store_id,
            v_branch_id,
            v_role,
            v_is_owner,
            'active'
        )
        ON CONFLICT (auth_user_id, store_id) DO NOTHING;

        IF v_is_owner THEN
            UPDATE public.stores
            SET owner_id = COALESCE(owner_id, COALESCE(v_existing_prof_id, NEW.id)),
                owner_auth_user_id = COALESCE(owner_auth_user_id, NEW.id)
            WHERE id = v_store_id;
        END IF;
    END IF;

    RETURN NEW;
EXCEPTION
    WHEN OTHERS THEN
        RAISE WARNING 'handle_new_user Phase 115 notice: %', SQLERRM;
        RETURN NEW;
END;
$$;

-- Re-attach auth trigger cleanly so every new signup runs Phase 115 handle_new_user()
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Backfill mobile number & country code into public.profiles for existing accounts
UPDATE public.profiles p
SET phone = LEFT(NULLIF(REGEXP_REPLACE(COALESCE(
        NULLIF(TRIM(COALESCE(u.raw_user_meta_data->>'phone', '')), ''),
        NULLIF(TRIM(COALESCE(u.raw_user_meta_data->>'mobile', '')), ''),
        NULLIF(TRIM(COALESCE(u.raw_user_meta_data->>'phone_number', '')), ''),
        NULLIF(TRIM(COALESCE(u.raw_user_meta_data->>'contact_phone', '')), ''),
        NULLIF(TRIM(COALESCE(u.phone, '')), ''),
        ''
    ), '[^0-9+\- ]', '', 'g'), ''), 30),
    phone_country_code = COALESCE(
        NULLIF(TRIM(p.phone_country_code), ''),
        LEFT(NULLIF(REGEXP_REPLACE(TRIM(COALESCE(u.raw_user_meta_data->>'country_code', '')), '[^0-9+]', '', 'g'), ''), 10),
        '+91'
    ),
    updated_at = NOW()
FROM auth.users u
WHERE (p.auth_user_id = u.id OR p.id = u.id)
  AND (p.phone IS NULL OR TRIM(p.phone) = '')
  AND COALESCE(
        NULLIF(TRIM(COALESCE(u.raw_user_meta_data->>'phone', '')), ''),
        NULLIF(TRIM(COALESCE(u.raw_user_meta_data->>'mobile', '')), ''),
        NULLIF(TRIM(COALESCE(u.raw_user_meta_data->>'phone_number', '')), ''),
        NULLIF(TRIM(COALESCE(u.raw_user_meta_data->>'contact_phone', '')), ''),
        NULLIF(TRIM(COALESCE(u.phone, '')), '')
      ) IS NOT NULL;

-- Safe self-healing caller lookup:
--   - Copies phone & country_code from auth.users metadata when missing.
--   - NEVER attaches unassigned new users to YOGESHWARI_MAIN!
CREATE OR REPLACE FUNCTION public.fn_resolve_or_provision_caller_profile()
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_auth_uid UUID := (SELECT auth.uid());
    v_profile_id UUID;
    v_auth_email TEXT;
    v_meta JSONB := '{}'::jsonb;
    v_full_name TEXT;
    v_phone TEXT;
    v_country_code TEXT;
    v_store_id UUID := NULL;
    v_is_owner BOOLEAN := FALSE;
    v_redirect TEXT := 'onboarding';
BEGIN
    IF v_auth_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Active session required.';
    END IF;

    SELECT LOWER(TRIM(COALESCE(email, ''))), COALESCE(raw_user_meta_data, '{}'::jsonb)
    INTO v_auth_email, v_meta
    FROM auth.users
    WHERE id = v_auth_uid;

    v_phone := LEFT(NULLIF(REGEXP_REPLACE(COALESCE(
        NULLIF(TRIM(COALESCE(v_meta->>'phone', '')), ''),
        NULLIF(TRIM(COALESCE(v_meta->>'mobile', '')), ''),
        NULLIF(TRIM(COALESCE(v_meta->>'phone_number', '')), ''),
        NULLIF(TRIM(COALESCE(v_meta->>'contact_phone', '')), ''),
        ''
    ), '[^0-9+\- ]', '', 'g'), ''), 30);
    v_country_code := LEFT(COALESCE(NULLIF(REGEXP_REPLACE(TRIM(COALESCE(v_meta->>'country_code', '')), '[^0-9+]', '', 'g'), ''), '+91'), 10);

    SELECT id INTO v_profile_id
    FROM public.profiles
    WHERE id = v_auth_uid OR auth_user_id = v_auth_uid
    ORDER BY (auth_user_id = v_auth_uid) DESC, (id = v_auth_uid) DESC
    LIMIT 1;

    IF v_profile_id IS NOT NULL THEN
        -- Backfill missing phone without overwriting existing data
        IF v_phone IS NOT NULL THEN
            UPDATE public.profiles
            SET phone = COALESCE(NULLIF(TRIM(phone), ''), v_phone),
                phone_country_code = COALESCE(NULLIF(TRIM(phone_country_code), ''), v_country_code),
                updated_at = NOW()
            WHERE id = v_profile_id AND (phone IS NULL OR TRIM(phone) = '');
        END IF;
        RETURN v_profile_id;
    END IF;

    IF v_auth_email IS NULL OR v_auth_email = '' THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authenticated user record not found.';
    END IF;

    -- Link unlinked existing profile ONLY when auth_user_id is NULL (prevents hijacking!)
    PERFORM set_config('app.trusted_workspace_switch', 'on', true);
    UPDATE public.profiles
    SET auth_user_id = v_auth_uid,
        phone = COALESCE(NULLIF(TRIM(phone), ''), v_phone),
        phone_country_code = COALESCE(NULLIF(TRIM(phone_country_code), ''), v_country_code),
        is_active = TRUE,
        updated_at = NOW()
    WHERE LOWER(TRIM(COALESCE(email, ''))) = v_auth_email
      AND auth_user_id IS NULL
    RETURNING id INTO v_profile_id;

    IF v_profile_id IS NOT NULL THEN
        RETURN v_profile_id;
    END IF;

    -- Legacy Yogeshwari owner only
    IF v_auth_email = 'yogeshwaridairy9896@gmail.com' THEN
        SELECT id INTO v_store_id FROM public.stores WHERE code = 'YOGESHWARI_MAIN' LIMIT 1;
        v_is_owner := v_store_id IS NOT NULL;
        v_redirect := 'dashboard';
    END IF;

    v_full_name := LEFT(COALESCE(
        NULLIF(TRIM(COALESCE(v_meta->>'full_name', v_meta->>'name', '')), ''),
        NULLIF(SPLIT_PART(v_auth_email, '@', 1), ''),
        'Quiker ERP User'
    ), 150);

    INSERT INTO public.profiles (
        id, auth_user_id, store_id, active_store_id, email, full_name,
        phone, phone_country_code, role, is_store_owner,
        username, default_redirect_view, master_lock_enabled,
        is_active, created_at, updated_at
    ) VALUES (
        v_auth_uid,
        v_auth_uid,
        v_store_id,
        v_store_id,
        v_auth_email,
        v_full_name,
        v_phone,
        v_country_code,
        'Owner',
        v_is_owner,
        LOWER(REGEXP_REPLACE(SPLIT_PART(v_auth_email, '@', 1), '[^a-zA-Z0-9_]+', '_', 'g')),
        v_redirect,
        FALSE,
        TRUE,
        NOW(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        auth_user_id = COALESCE(public.profiles.auth_user_id, EXCLUDED.auth_user_id),
        phone = COALESCE(NULLIF(TRIM(public.profiles.phone), ''), EXCLUDED.phone),
        phone_country_code = COALESCE(NULLIF(TRIM(public.profiles.phone_country_code), ''), EXCLUDED.phone_country_code),
        updated_at = NOW()
    RETURNING id INTO v_profile_id;

    RETURN v_profile_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. DEVICE-WISE MASTER PASSWORD RPCS (DROP OLD AMBIGUOUS SIGNATURES FIRST)
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.fn_get_my_security_config();
DROP FUNCTION IF EXISTS public.fn_get_my_security_config(TEXT);
DROP FUNCTION IF EXISTS public.fn_save_my_master_passcode(TEXT, INT, BOOLEAN, TEXT);
DROP FUNCTION IF EXISTS public.fn_save_my_master_passcode(TEXT, INT, BOOLEAN, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.fn_get_my_security_config(
    p_device_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_row RECORD;
    v_dev RECORD;
    v_clean_device TEXT := LEFT(NULLIF(REGEXP_REPLACE(TRIM(COALESCE(p_device_id, '')), '[^a-zA-Z0-9._-]', '', 'g'), ''), 128);
    v_has_hash BOOLEAN := FALSE;
    v_lock_enabled BOOLEAN := FALSE;
    v_unlock_method TEXT := 'both';
    v_device_found BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT
        id,
        store_id,
        master_passcode_hash,
        master_passcode_length,
        COALESCE(master_lock_enabled, FALSE) AS master_lock_enabled,
        COALESCE(NULLIF(TRIM(master_unlock_method), ''), 'both') AS master_unlock_method,
        (master_passcode_hash IS NOT NULL AND TRIM(master_passcode_hash) <> '') AS has_configured_passcode,
        default_redirect_view
    INTO v_row
    FROM public.profiles
    WHERE id = v_uid OR auth_user_id = v_uid
    ORDER BY (auth_user_id = v_uid) DESC, (id = v_uid) DESC
    LIMIT 1;

    IF v_row.id IS NULL THEN
        RETURN NULL;
    END IF;

    v_has_hash := COALESCE(v_row.has_configured_passcode, FALSE);

    IF v_clean_device IS NOT NULL THEN
        SELECT master_lock_enabled, master_unlock_method
        INTO v_dev
        FROM public.user_device_security_settings
        WHERE auth_user_id = v_uid
          AND device_id = v_clean_device
        LIMIT 1;

        IF FOUND THEN
            v_device_found := TRUE;
            v_lock_enabled := v_has_hash AND COALESCE(v_dev.master_lock_enabled, FALSE);
            v_unlock_method := COALESCE(NULLIF(TRIM(v_dev.master_unlock_method), ''), 'both');
        ELSE
            -- Device has not chosen its own lock setting yet -> start OFF on this device
            v_lock_enabled := FALSE;
            v_unlock_method := COALESCE(NULLIF(TRIM(v_row.master_unlock_method), ''), 'both');
        END IF;
    ELSE
        v_lock_enabled := v_has_hash AND COALESCE(v_row.master_lock_enabled, FALSE);
        v_unlock_method := COALESCE(NULLIF(TRIM(v_row.master_unlock_method), ''), 'both');
    END IF;

    RETURN jsonb_build_object(
        'profile_id', v_row.id,
        'store_id', v_row.store_id,
        'device_id', v_clean_device,
        'device_setting_exists', v_device_found,
        'master_passcode_hash', v_row.master_passcode_hash,
        'master_passcode_length', v_row.master_passcode_length,
        'master_lock_enabled', v_lock_enabled,
        'master_unlock_method', v_unlock_method,
        'has_configured_passcode', v_has_hash,
        'default_redirect_view', v_row.default_redirect_view
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_save_my_device_security(
    p_device_id TEXT,
    p_lock_enabled BOOLEAN DEFAULT NULL,
    p_unlock_method TEXT DEFAULT NULL,
    p_device_label TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_clean_device TEXT := LEFT(NULLIF(REGEXP_REPLACE(TRIM(COALESCE(p_device_id, '')), '[^a-zA-Z0-9._-]', '', 'g'), ''), 128);
    v_clean_label TEXT := LEFT(NULLIF(REGEXP_REPLACE(TRIM(COALESCE(p_device_label, '')), '[[:cntrl:]]', '', 'g'), ''), 160);
    v_clean_method TEXT := NULLIF(LOWER(TRIM(COALESCE(p_unlock_method, ''))), '');
    v_has_hash BOOLEAN := FALSE;
    v_effective_lock BOOLEAN;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.';
    END IF;

    IF v_clean_device IS NULL OR LENGTH(v_clean_device) < 4 THEN
        RAISE EXCEPTION 'INVALID_DEVICE_ID: A valid device identifier is required.';
    END IF;

    IF v_clean_method IS NOT NULL AND v_clean_method NOT IN ('both', 'password', 'fingerprint') THEN
        v_clean_method := 'both';
    END IF;

    SELECT (master_passcode_hash IS NOT NULL AND TRIM(master_passcode_hash) <> '')
    INTO v_has_hash
    FROM public.profiles
    WHERE id = v_uid OR auth_user_id = v_uid
    ORDER BY (auth_user_id = v_uid) DESC, (id = v_uid) DESC
    LIMIT 1;

    v_has_hash := COALESCE(v_has_hash, FALSE);
    v_effective_lock := CASE
        WHEN NOT v_has_hash THEN FALSE
        ELSE COALESCE(p_lock_enabled, FALSE)
    END;

    INSERT INTO public.user_device_security_settings (
        auth_user_id, device_id, device_label,
        master_lock_enabled, master_unlock_method,
        last_seen_at, created_at, updated_at
    ) VALUES (
        v_uid,
        v_clean_device,
        v_clean_label,
        v_effective_lock,
        COALESCE(v_clean_method, 'both'),
        NOW(),
        NOW(),
        NOW()
    )
    ON CONFLICT (auth_user_id, device_id) DO UPDATE SET
        device_label = COALESCE(EXCLUDED.device_label, public.user_device_security_settings.device_label),
        master_lock_enabled = CASE
            WHEN NOT v_has_hash THEN FALSE
            WHEN p_lock_enabled IS NOT NULL THEN p_lock_enabled
            ELSE public.user_device_security_settings.master_lock_enabled
        END,
        master_unlock_method = COALESCE(v_clean_method, public.user_device_security_settings.master_unlock_method),
        last_seen_at = NOW(),
        updated_at = NOW();

    RETURN public.fn_get_my_security_config(v_clean_device);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_save_my_master_passcode(
    p_hash TEXT DEFAULT NULL,
    p_length INT DEFAULT NULL,
    p_lock_enabled BOOLEAN DEFAULT NULL,
    p_unlock_method TEXT DEFAULT NULL,
    p_device_id TEXT DEFAULT NULL,
    p_device_label TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_profile_id UUID;
    v_existing_hash TEXT;
    v_clean_hash TEXT := NULLIF(LOWER(TRIM(COALESCE(p_hash, ''))), '');
    v_clean_method TEXT := NULLIF(LOWER(TRIM(COALESCE(p_unlock_method, ''))), '');
    v_clean_device TEXT := LEFT(NULLIF(REGEXP_REPLACE(TRIM(COALESCE(p_device_id, '')), '[^a-zA-Z0-9._-]', '', 'g'), ''), 128);
    v_effective_hash TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.';
    END IF;

    IF v_clean_hash IS NOT NULL AND v_clean_hash !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'INVALID_HASH: Passcode hash must be 64-char SHA-256 hex.';
    END IF;

    IF p_length IS NOT NULL AND (p_length < 1 OR p_length > 16) THEN
        RAISE EXCEPTION 'INVALID_LENGTH: Passcode length must be between 1 and 16.';
    END IF;

    IF v_clean_method IS NOT NULL AND v_clean_method NOT IN ('both', 'password', 'fingerprint') THEN
        v_clean_method := 'both';
    END IF;

    SELECT id, NULLIF(TRIM(COALESCE(master_passcode_hash, '')), '')
    INTO v_profile_id, v_existing_hash
    FROM public.profiles
    WHERE id = v_uid OR auth_user_id = v_uid
    ORDER BY (auth_user_id = v_uid) DESC, (id = v_uid) DESC
    LIMIT 1;

    IF v_profile_id IS NULL THEN
        v_profile_id := public.fn_resolve_or_provision_caller_profile();
    END IF;

    v_effective_hash := COALESCE(v_clean_hash, v_existing_hash);

    -- Update shared passcode hash on profile (PIN itself belongs to the user account).
    -- When p_device_id is provided, DO NOT overwrite global master_lock_enabled /
    -- master_unlock_method so other logged-in devices stay independent!
    UPDATE public.profiles
    SET master_passcode_hash = COALESCE(v_clean_hash, master_passcode_hash),
        master_passcode_length = COALESCE(p_length, master_passcode_length),
        master_passcode_configured_at = CASE
            WHEN v_clean_hash IS NOT NULL THEN COALESCE(master_passcode_configured_at, NOW())
            ELSE master_passcode_configured_at
        END,
        master_lock_enabled = CASE
            WHEN v_clean_device IS NOT NULL THEN master_lock_enabled
            WHEN v_effective_hash IS NULL THEN FALSE
            ELSE COALESCE(p_lock_enabled, master_lock_enabled, FALSE)
        END,
        master_unlock_method = CASE
            WHEN v_clean_device IS NOT NULL THEN master_unlock_method
            ELSE COALESCE(v_clean_method, master_unlock_method, 'both')
        END,
        updated_at = NOW()
    WHERE id = v_profile_id
      AND (id = v_uid OR auth_user_id = v_uid);

    -- Store lock ON/OFF & unlock method strictly for this device when device_id supplied
    IF v_clean_device IS NOT NULL AND (p_lock_enabled IS NOT NULL OR p_unlock_method IS NOT NULL) THEN
        RETURN public.fn_save_my_device_security(v_clean_device, p_lock_enabled, v_clean_method, p_device_label);
    END IF;

    RETURN public.fn_get_my_security_config(v_clean_device);
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. WORKSPACE OWNERSHIP HELPER + LIFECYCLE + PERMANENT DELETE + SUMMARY RPCS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_is_caller_workspace_owner(p_store_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT (SELECT auth.uid()) IS NOT NULL AND (
        public.is_super_admin()
        OR EXISTS (
            SELECT 1
            FROM public.stores s
            WHERE s.id = p_store_id
              AND (
                  s.owner_auth_user_id = (SELECT auth.uid())
                  OR s.owner_id IN (
                      SELECT p.id FROM public.profiles p
                      WHERE p.id = (SELECT auth.uid()) OR p.auth_user_id = (SELECT auth.uid())
                  )
              )
        )
        OR EXISTS (
            SELECT 1
            FROM public.business_memberships m
            WHERE m.store_id = p_store_id
              AND m.auth_user_id = (SELECT auth.uid())
              AND m.status = 'active'
              AND (m.is_primary_owner = TRUE OR LOWER(COALESCE(m.role, '')) IN ('owner', 'store_admin'))
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.fn_get_workspace_lifecycle_state(p_store_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_archived_at TIMESTAMPTZ;
    v_deleted_at TIMESTAMPTZ;
    v_status TEXT;
BEGIN
    SELECT archived_at, deleted_at, status
    INTO v_archived_at, v_deleted_at, v_status
    FROM public.stores
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RETURN 'not_found';
    END IF;

    IF v_deleted_at IS NOT NULL THEN
        RETURN 'deleted';
    ELSIF v_archived_at IS NOT NULL OR v_status = 'archived' THEN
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

CREATE OR REPLACE FUNCTION public.fn_archive_workspace(
    p_store_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_current_state TEXT;
    v_clean_reason TEXT := LEFT(NULLIF(TRIM(COALESCE(p_reason, '')), ''), 500);
    v_next_store_id UUID;
    v_next_branch_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Authentication required');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.stores WHERE id = p_store_id) THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Workspace not found');
    END IF;

    IF NOT public.fn_is_caller_workspace_owner(p_store_id) THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Only the workspace owner can archive it');
    END IF;

    v_current_state := public.fn_get_workspace_lifecycle_state(p_store_id);
    IF v_current_state = 'deleted' THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Cannot archive a deleted workspace.');
    END IF;
    IF v_current_state = 'archived' THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Workspace is already archived');
    END IF;

    UPDATE public.stores
    SET archived_at = NOW(),
        archived_by = v_uid,
        archive_reason = v_clean_reason,
        status = 'archived',
        is_active = FALSE,
        updated_at = NOW()
    WHERE id = p_store_id;

    -- Move caller profile off the archived store cleanly
    SELECT s.id INTO v_next_store_id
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

    IF v_next_store_id IS NOT NULL AND to_regclass('public.business_branches') IS NOT NULL THEN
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
        is_store_owner = (v_next_store_id IS NOT NULL),
        default_redirect_view = CASE WHEN v_next_store_id IS NULL THEN 'onboarding' ELSE 'dashboard' END,
        updated_at = NOW()
    WHERE (id = v_uid OR auth_user_id = v_uid)
      AND (store_id = p_store_id OR active_store_id = p_store_id);

    RETURN jsonb_build_object(
        'success', TRUE,
        'message', 'Workspace archived successfully',
        'archived_at', NOW(),
        'next_store_id', v_next_store_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_soft_delete_workspace(
    p_store_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_purge_date TIMESTAMPTZ := NOW() + INTERVAL '30 days';
    v_clean_reason TEXT := LEFT(NULLIF(TRIM(COALESCE(p_reason, '')), ''), 500);
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Authentication required');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.stores WHERE id = p_store_id) THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Workspace not found');
    END IF;

    IF NOT public.fn_is_caller_workspace_owner(p_store_id) THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Only the workspace owner can delete it');
    END IF;

    IF public.fn_get_workspace_lifecycle_state(p_store_id) = 'deleted' THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Workspace is already deleted');
    END IF;

    UPDATE public.stores
    SET deleted_at = NOW(),
        deleted_by = v_uid,
        deletion_reason = v_clean_reason,
        scheduled_purge_at = v_purge_date,
        is_active = FALSE,
        updated_at = NOW()
    WHERE id = p_store_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'message', 'Workspace scheduled for deletion',
        'deleted_at', NOW(),
        'recovery_until', v_purge_date
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_restore_archived_workspace(p_store_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Authentication required');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.stores WHERE id = p_store_id) THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Workspace not found');
    END IF;
    IF NOT public.fn_is_caller_workspace_owner(p_store_id) THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Only the workspace owner can restore it');
    END IF;

    UPDATE public.stores
    SET archived_at = NULL,
        archived_by = NULL,
        archive_reason = NULL,
        status = 'active',
        is_active = TRUE,
        restored_at = NOW(),
        restored_by = v_uid,
        updated_at = NOW()
    WHERE id = p_store_id;

    RETURN jsonb_build_object('success', TRUE, 'message', 'Workspace restored successfully', 'restored_at', NOW());
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_restore_deleted_workspace(p_store_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_purge TIMESTAMPTZ;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Authentication required');
    END IF;

    SELECT scheduled_purge_at INTO v_purge FROM public.stores WHERE id = p_store_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Workspace not found');
    END IF;
    IF NOT public.fn_is_caller_workspace_owner(p_store_id) THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Only the workspace owner can restore it');
    END IF;
    IF v_purge IS NOT NULL AND v_purge < NOW() THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Recovery period has expired.');
    END IF;

    UPDATE public.stores
    SET deleted_at = NULL,
        deleted_by = NULL,
        deletion_reason = NULL,
        scheduled_purge_at = NULL,
        status = 'active',
        is_active = TRUE,
        restored_at = NOW(),
        restored_by = v_uid,
        updated_at = NOW()
    WHERE id = p_store_id;

    RETURN jsonb_build_object('success', TRUE, 'message', 'Workspace restored successfully', 'restored_at', NOW());
END;
$$;

-- PERMANENT WORKSPACE DELETE (Owner only + exact workspace code confirmation)
CREATE OR REPLACE FUNCTION public.fn_delete_workspace_permanently(
    p_store_id UUID,
    p_confirm_code TEXT,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_store RECORD;
    v_tbl TEXT;
    v_next_store_id UUID := NULL;
    v_next_branch_id UUID := NULL;
    v_next_is_owner BOOLEAN := FALSE;
    v_next_role TEXT := 'Owner';
    v_remaining INT := 0;
    -- Strictly hardcoded allowlist of child tables ordered children -> parents
    v_child_tables TEXT[] := ARRAY[
        'ecommerce_order_item_allocations',
        'ecommerce_order_status_history',
        'ecommerce_order_items',
        'stock_reservations',
        'coupon_redemptions',
        'ecommerce_orders',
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
        'offline_sync_queue',
        'catalog_import_logs',
        'app_notifications',
        'store_settings',
        'promotional_banners',
        'coupons',
        'delivery_zones',
        'riders',
        'categories',
        'brands',
        'units',
        'payment_transactions',
        'subscription_invoices',
        'subscriptions',
        'store_workers',
        'business_invitations',
        'business_categories',
        'business_counters',
        'business_branches',
        'business_settings',
        'business_memberships'
    ];
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Authentication required.');
    END IF;

    IF p_store_id IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Workspace ID is required.');
    END IF;

    SELECT id, code, name
    INTO v_store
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

    -- Nullify onboarding draft reference first
    IF to_regclass('public.onboarding_drafts') IS NOT NULL THEN
        UPDATE public.onboarding_drafts
        SET created_store_id = NULL, updated_at = NOW()
        WHERE created_store_id = p_store_id;
    END IF;

    -- Delete tenant-scoped rows cleanly from every existing child table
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

    -- Resolve the caller's next active workspace (if they own/belong to another business)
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

    IF v_next_store_id IS NOT NULL AND v_next_branch_id IS NULL AND to_regclass('public.business_branches') IS NOT NULL THEN
        SELECT id INTO v_next_branch_id
        FROM public.business_branches
        WHERE store_id = v_next_store_id AND is_active = TRUE
        ORDER BY is_default DESC, created_at ASC
        LIMIT 1;
    END IF;

    -- Safely detach ALL profiles pointing to the deleted store before deleting stores row
    PERFORM set_config('app.trusted_workspace_switch', 'on', true);

    -- Caller profile: move smoothly to next workspace or back to personal onboarding state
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
    WHERE (id = v_uid OR auth_user_id = v_uid)
      AND (store_id = p_store_id OR active_store_id = p_store_id);

    -- Any other profiles (e.g. workers) whose active store was this deleted store
    UPDATE public.profiles
    SET store_id = CASE WHEN store_id = p_store_id THEN NULL ELSE store_id END,
        active_store_id = CASE WHEN active_store_id = p_store_id THEN NULL ELSE active_store_id END,
        active_branch_id = CASE WHEN active_store_id = p_store_id OR store_id = p_store_id THEN NULL ELSE active_branch_id END,
        is_store_owner = CASE WHEN store_id = p_store_id THEN FALSE ELSE is_store_owner END,
        updated_at = NOW()
    WHERE (store_id = p_store_id OR active_store_id = p_store_id)
      AND id <> v_uid
      AND COALESCE(auth_user_id, '00000000-0000-0000-0000-000000000000'::uuid) <> v_uid;

    -- Finally delete the workspace row itself
    DELETE FROM public.stores WHERE id = p_store_id;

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
END;
$$;

-- Live workspace summary counts for ManageWorkspacePage
CREATE OR REPLACE FUNCTION public.fn_get_workspace_summary(p_store_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_products BIGINT := 0;
    v_sales BIGINT := 0;
    v_workers BIGINT := 0;
    v_branches BIGINT := 0;
    v_customers BIGINT := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.';
    END IF;

    IF NOT (
        public.fn_is_caller_workspace_owner(p_store_id)
        OR (to_regclass('public.business_memberships') IS NOT NULL AND public.has_business_membership(p_store_id))
    ) THEN
        RAISE EXCEPTION 'FORBIDDEN: Access denied for this workspace.';
    END IF;

    IF to_regclass('public.products') IS NOT NULL THEN
        SELECT COUNT(*) INTO v_products FROM public.products WHERE store_id = p_store_id;
    END IF;
    IF to_regclass('public.sales') IS NOT NULL THEN
        SELECT COUNT(*) INTO v_sales FROM public.sales WHERE store_id = p_store_id;
    END IF;
    IF to_regclass('public.store_workers') IS NOT NULL THEN
        SELECT COUNT(*) INTO v_workers FROM public.store_workers WHERE store_id = p_store_id;
    END IF;
    IF to_regclass('public.business_branches') IS NOT NULL THEN
        SELECT COUNT(*) INTO v_branches FROM public.business_branches WHERE store_id = p_store_id AND is_active = TRUE;
    END IF;
    IF to_regclass('public.udhar_customers') IS NOT NULL THEN
        SELECT COUNT(*) INTO v_customers FROM public.udhar_customers WHERE store_id = p_store_id;
    END IF;

    RETURN jsonb_build_object(
        'store_id', p_store_id,
        'products', v_products,
        'sales', v_sales,
        'invoices', v_sales,
        'workers', v_workers,
        'branches', v_branches,
        'customers', v_customers
    );
END;
$$;

-- Update fn_get_my_workspaces() so archived & deleted workspaces are excluded
CREATE OR REPLACE FUNCTION public.fn_get_my_workspaces()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_profile RECORD;
    v_workspaces JSONB := '[]'::jsonb;
    v_draft JSONB := NULL;
    v_pending_invites JSONB := '[]'::jsonb;
    v_is_super BOOLEAN := public.is_super_admin();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.';
    END IF;

    SELECT id, email, full_name, phone, phone_country_code, role, store_id, active_store_id, active_branch_id, is_store_owner
    INTO v_profile
    FROM public.profiles
    WHERE id = v_uid OR auth_user_id = v_uid
    ORDER BY (auth_user_id = v_uid) DESC, (id = v_uid) DESC
    LIMIT 1;

    IF to_regclass('public.business_memberships') IS NOT NULL THEN
        SELECT COALESCE(jsonb_agg(item ORDER BY (item->>'is_last_used')::boolean DESC, (item->>'created_at') DESC), '[]'::jsonb)
        INTO v_workspaces
        FROM (
            SELECT jsonb_build_object(
                'store_id', s.id,
                'code', s.code,
                'name', s.name,
                'legal_name', s.legal_name,
                'logo_url', s.logo_url,
                'business_type_code', COALESCE(bs.primary_business_type, s.business_type_code, 'dairy_shop'),
                'custom_business_type', COALESCE(bs.custom_business_type, s.custom_business_type),
                'ownership_type', COALESCE(bs.ownership_type, s.ownership_type, 'individual'),
                'operating_model', COALESCE(bs.operating_model, s.operating_model, 'retail'),
                'status', COALESCE(s.status, CASE WHEN COALESCE(s.is_active, TRUE) THEN 'active' ELSE 'suspended' END),
                'suspension_reason', s.suspension_reason,
                'onboarding_completed', COALESCE(s.onboarding_completed, TRUE),
                'structure_type', COALESCE(s.structure_type, 'single_shop'),
                'role', m.role,
                'is_primary_owner', m.is_primary_owner,
                'membership_status', m.status,
                'permissions', m.permissions,
                'default_branch_id', m.default_branch_id,
                'is_last_used', (s.id = COALESCE(v_profile.active_store_id, v_profile.store_id)),
                'city', s.city,
                'state', s.state,
                'country', COALESCE(s.country, 'India'),
                'branch_count', (SELECT COUNT(*) FROM public.business_branches b WHERE b.store_id = s.id AND b.is_active = TRUE),
                'branches', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', b.id,
                        'branch_code', b.branch_code,
                        'name', b.name,
                        'branch_type', b.branch_type,
                        'city', b.city,
                        'state', b.state,
                        'is_default', b.is_default,
                        'phone', b.phone,
                        'address', b.address,
                        'pincode', b.pincode,
                        'is_active', b.is_active
                    ) ORDER BY b.is_default DESC, b.created_at ASC)
                    FROM public.business_branches b
                    WHERE b.store_id = s.id AND b.is_active = TRUE
                ), '[]'::jsonb),
                'categories', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', c.id,
                        'category_key', c.category_key,
                        'name', c.name,
                        'parent_key', c.parent_key,
                        'is_custom', c.is_custom,
                        'is_archived', c.is_archived
                    ) ORDER BY c.sort_order ASC, c.name ASC)
                    FROM public.business_categories c
                    WHERE c.store_id = s.id AND c.is_archived = FALSE
                ), '[]'::jsonb),
                'settings', CASE WHEN bs.store_id IS NOT NULL THEN jsonb_build_object(
                    'primary_business_type', bs.primary_business_type,
                    'custom_business_type', bs.custom_business_type,
                    'ownership_type', bs.ownership_type,
                    'operating_model', bs.operating_model,
                    'inventory_modules', bs.inventory_modules,
                    'business_modules', bs.business_modules,
                    'billing_preferences', bs.billing_preferences,
                    'regional_settings', bs.regional_settings,
                    'tax_settings', bs.tax_settings,
                    'onboarding_checklist_dismissed', bs.onboarding_checklist_dismissed
                ) ELSE NULL END,
                'last_accessed_at', m.last_accessed_at,
                'created_at', s.created_at
            ) AS item
            FROM public.business_memberships m
            JOIN public.stores s ON s.id = m.store_id
            LEFT JOIN public.business_settings bs ON bs.store_id = s.id
            WHERE m.auth_user_id = v_uid
              AND m.status IN ('active', 'suspended')
              AND s.deleted_at IS NULL
              AND s.archived_at IS NULL
              AND COALESCE(s.status, 'active') <> 'archived'
        ) sub;
    END IF;

    IF to_regclass('public.onboarding_drafts') IS NOT NULL THEN
        SELECT jsonb_build_object(
            'id', d.id,
            'current_step', d.current_step,
            'completed_steps', d.completed_steps,
            'payload', d.payload,
            'idempotency_key', d.idempotency_key,
            'status', d.status,
            'last_saved_at', d.last_saved_at
        ) INTO v_draft
        FROM public.onboarding_drafts d
        WHERE d.auth_user_id = v_uid AND d.status = 'draft'
        ORDER BY d.last_saved_at DESC
        LIMIT 1;
    END IF;

    IF v_profile.email IS NOT NULL AND to_regclass('public.business_invitations') IS NOT NULL THEN
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'id', i.id,
            'store_id', i.store_id,
            'store_name', s.name,
            'store_code', s.code,
            'role', i.role,
            'expires_at', i.expires_at
        )), '[]'::jsonb)
        INTO v_pending_invites
        FROM public.business_invitations i
        JOIN public.stores s ON s.id = i.store_id
        WHERE LOWER(TRIM(i.email)) = LOWER(TRIM(v_profile.email))
          AND i.status = 'pending'
          AND i.expires_at > NOW()
          AND s.deleted_at IS NULL
          AND s.archived_at IS NULL;
    END IF;

    RETURN jsonb_build_object(
        'user_id', v_uid,
        'is_super_admin', v_is_super,
        'active_store_id', COALESCE(v_profile.active_store_id, v_profile.store_id),
        'active_branch_id', v_profile.active_branch_id,
        'profile_role', v_profile.role,
        'workspaces', v_workspaces,
        'draft', v_draft,
        'pending_invitations', v_pending_invites
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. STRICT EXECUTE GRANTS (AUTHENTICATED ONLY â€” NO PUBLIC/ANON EXPOSURE)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_update_my_profile(TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_resolve_or_provision_caller_profile() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_get_my_security_config(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_save_my_device_security(TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_save_my_master_passcode(TEXT, INT, BOOLEAN, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_is_caller_workspace_owner(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_get_workspace_lifecycle_state(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_archive_workspace(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_soft_delete_workspace(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_restore_archived_workspace(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_restore_deleted_workspace(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_delete_workspace_permanently(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_get_workspace_summary(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_get_my_workspaces() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_update_my_profile(TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_resolve_or_provision_caller_profile() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_get_my_security_config(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_save_my_device_security(TEXT, BOOLEAN, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_save_my_master_passcode(TEXT, INT, BOOLEAN, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_is_caller_workspace_owner(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_get_workspace_lifecycle_state(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_archive_workspace(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_soft_delete_workspace(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_restore_archived_workspace(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_restore_deleted_workspace(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_delete_workspace_permanently(UUID, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_get_workspace_summary(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_get_my_workspaces() TO authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 8. PHASE 116 — BRANCH MANAGEMENT RPCS (EDIT, SET DEFAULT, ARCHIVE)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_update_business_branch(
    p_store_id UUID,
    p_branch_id UUID,
    p_name TEXT,
    p_branch_type TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_address TEXT DEFAULT NULL,
    p_city TEXT DEFAULT NULL,
    p_state TEXT DEFAULT NULL,
    p_pincode TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $func$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_clean_name TEXT := LEFT(NULLIF(REGEXP_REPLACE(TRIM(COALESCE(p_name, '')), '[[:cntrl:]]', '', 'g'), ''), 150);
    v_clean_type TEXT := LOWER(TRIM(COALESCE(p_branch_type, '')));
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Authentication required.');
    END IF;

    IF NOT public.fn_is_caller_workspace_owner(p_store_id) THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Only the workspace owner can edit branches.');
    END IF;

    IF v_clean_name IS NULL OR LENGTH(v_clean_name) < 2 THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Branch name must be at least 2 characters.');
    END IF;

    IF v_clean_type NOT IN ('main', 'branch', 'warehouse', 'dark_store') THEN
        v_clean_type := NULL;
    END IF;

    IF to_regclass('public.business_branches') IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'business_branches table not found.');
    END IF;

    UPDATE public.business_branches
    SET name = v_clean_name,
        branch_type = COALESCE(v_clean_type, branch_type),
        phone = LEFT(NULLIF(REGEXP_REPLACE(TRIM(COALESCE(p_phone, '')), '[^0-9+\- ]', '', 'g'), ''), 30),
        address = NULLIF(TRIM(COALESCE(p_address, '')), ''),
        city = LEFT(NULLIF(TRIM(COALESCE(p_city, '')), ''), 100),
        state = LEFT(NULLIF(TRIM(COALESCE(p_state, '')), ''), 100),
        pincode = LEFT(NULLIF(TRIM(COALESCE(p_pincode, '')), ''), 20),
        updated_at = NOW()
    WHERE id = p_branch_id
      AND store_id = p_store_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Branch not found for this workspace.');
    END IF;

    RETURN jsonb_build_object('success', TRUE, 'message', 'Branch updated successfully.');
END;
$func$;

CREATE OR REPLACE FUNCTION public.fn_set_default_branch(
    p_store_id UUID,
    p_branch_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $func$
DECLARE
    v_uid UUID := (SELECT auth.uid());
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Authentication required.');
    END IF;

    IF NOT public.fn_is_caller_workspace_owner(p_store_id) THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Only the workspace owner can set the default branch.');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.business_branches
        WHERE id = p_branch_id AND store_id = p_store_id AND is_active = TRUE
    ) THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Active branch not found.');
    END IF;

    UPDATE public.business_branches
    SET is_default = (id = p_branch_id),
        updated_at = NOW()
    WHERE store_id = p_store_id;

    RETURN jsonb_build_object('success', TRUE, 'message', 'Default branch updated.');
END;
$func$;

CREATE OR REPLACE FUNCTION public.fn_archive_business_branch(
    p_store_id UUID,
    p_branch_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $func$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_active_count INT := 0;
    v_is_default BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Authentication required.');
    END IF;

    IF NOT public.fn_is_caller_workspace_owner(p_store_id) THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Only the workspace owner can archive branches.');
    END IF;

    SELECT is_default INTO v_is_default
    FROM public.business_branches
    WHERE id = p_branch_id AND store_id = p_store_id AND is_active = TRUE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Active branch not found.');
    END IF;

    IF v_is_default THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Set another branch as default before archiving this branch.');
    END IF;

    SELECT COUNT(*) INTO v_active_count
    FROM public.business_branches
    WHERE store_id = p_store_id AND is_active = TRUE;

    IF v_active_count <= 1 THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'Cannot archive the only active branch.');
    END IF;

    UPDATE public.business_branches
    SET is_active = FALSE,
        is_default = FALSE,
        updated_at = NOW()
    WHERE id = p_branch_id
      AND store_id = p_store_id;

    RETURN jsonb_build_object('success', TRUE, 'message', 'Branch archived successfully.');
END;
$func$;

REVOKE ALL ON FUNCTION public.fn_update_business_branch(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_set_default_branch(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_archive_business_branch(UUID, UUID) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_update_business_branch(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_set_default_branch(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_archive_business_branch(UUID, UUID) TO authenticated, service_role;

-- Reload PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';

COMMIT;

-- ============================================================================
-- VERIFICATION SUMMARY (PHASE 116 ALL-IN-ONE)
-- ============================================================================
SELECT
    'phase_116_complete' AS status,
    (SELECT COUNT(*) FROM public.profiles) AS total_profiles,
    (SELECT COUNT(*) FROM public.profiles WHERE phone IS NOT NULL AND TRIM(phone) <> '') AS profiles_with_phone,
    (SELECT COUNT(*) FROM public.stores WHERE deleted_at IS NULL AND archived_at IS NULL) AS active_workspaces,
    (SELECT COUNT(*) FROM public.user_device_security_settings) AS device_security_rows;