-- ============================================================================
-- PHASE 125 — P0 CRITICAL USER PROFILE DATA ISOLATION & MULTI-TENANT HARDENING
-- File: supabase/migrations/125_phase125_user_profile_and_tenant_isolation_security.sql
-- ============================================================================
-- PURPOSE:
--   Eliminates all database-layer cross-user profile data exposure vectors:
--     1. Drops ALL legacy/permissive RLS policies on `public.profiles` (in
--        PostgreSQL, permissive policies OR together — a single leftover
--        `USING (true)` or broad authenticated SELECT leaks EVERY user's
--        name, email, phone, avatar, role, and master_passcode_hash).
--     2. Replaces `public.profiles` RLS with strict self-only / Super Admin
--        policies (`id = auth.uid() OR auth_user_id = auth.uid() OR is_super_admin()`).
--        Store Owners can NO longer SELECT raw private `profiles` rows of
--        other users or workers (no email/phone/passcode_hash exposure).
--     3. Adds column-level `UPDATE` privileges + hardened trigger
--        `trg_fn_guard_profile_privileged_columns()` blocking direct client
--        writes to `id`, `auth_user_id`, `email`, `store_id`, `active_store_id`,
--        `active_branch_id`, `role`, `is_store_owner`, `is_active`,
--        `custom_permissions`, `worker_code`, `admin_slot`, `terms_accepted_at`,
--        `privacy_accepted_at`, `created_at`, and `master_passcode_hash`.
--     4. Provides minimal-projection RPC `fn_get_my_workspace_members()` so
--        authorized workspace Owners can view worker display names, roles,
--        worker codes, counter names, and membership status — NEVER private
--        emails, phones, avatars, auth metadata, or passcode hashes.
--     5. Hardens `public.fn_update_my_profile()` strictly against `auth.uid()`.
--     6. Hardens `public.store_workers` and `public.user_device_security_settings`
--        RLS policies (no cross-tenant leakage).
--     7. Includes Section A preflight/exposure audit, Section B verification
--        queries, Section C non-PII incident count query, and Section D rollback.
--
-- DO NOT execute automatically against production. Review Section A first.
-- Preserve migration history — never edit earlier applied migrations.
-- ============================================================================

/* ============================================================================
   A. READ-ONLY SECURITY PREFLIGHT & EXISTING POLICY AUDIT (run BEFORE BEGIN;)
   ============================================================================
-- 1. Inspect ALL existing policies on profiles, store_workers, user_device_security_settings:
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('profiles', 'store_workers', 'user_device_security_settings', 'business_memberships')
ORDER BY tablename, policyname;

-- 2. Detect any dangerous USING (true) / WITH CHECK (true) policies across public schema:
SELECT tablename, policyname, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND (
      REGEXP_REPLACE(LOWER(COALESCE(qual, '')), '\s+', '', 'g') = 'true'
      OR REGEXP_REPLACE(LOWER(COALESCE(with_check, '')), '\s+', '', 'g') = 'true'
  )
ORDER BY tablename, policyname;

-- 3. Check current column privileges on public.profiles:
SELECT grantee, privilege_type, column_name
FROM information_schema.column_privileges
WHERE table_schema = 'public' AND table_name = 'profiles'
  AND grantee IN ('PUBLIC', 'anon', 'authenticated')
ORDER BY grantee, privilege_type, column_name;
============================================================================ */

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. PREREQUISITE GUARD
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regclass('public.profiles') IS NULL THEN
        RAISE EXCEPTION 'Phase 125 prerequisite missing: public.profiles not found.';
    END IF;
    IF to_regprocedure('public.is_super_admin()') IS NULL THEN
        RAISE EXCEPTION 'Phase 125 prerequisite missing: public.is_super_admin() not found.';
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. STRICT `public.profiles` RLS (DROP ALL LEGACY PERMISSIVE POLICIES FIRST!)
--    No unrelated user — and no store owner — can SELECT raw `public.profiles`
--    rows of another user via REST API or Realtime.
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.profiles FROM PUBLIC, anon;
REVOKE ALL ON public.profiles FROM authenticated;
GRANT SELECT ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

-- Column-level UPDATE grant ONLY on user-editable non-privileged columns
DO $$
DECLARE
    v_col TEXT;
    v_safe_cols TEXT[] := ARRAY[
        'full_name',
        'phone',
        'phone_country_code',
        'avatar_url',
        'preferred_language',
        'default_redirect_view',
        'ecommerce_delivery_time',
        'updated_at'
    ];
    v_grant_list TEXT[] := ARRAY[]::TEXT[];
BEGIN
    FOREACH v_col IN ARRAY v_safe_cols LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = v_col
        ) THEN
            v_grant_list := array_append(v_grant_list, quote_ident(v_col));
        END IF;
    END LOOP;

    IF cardinality(v_grant_list) > 0 THEN
        EXECUTE format('GRANT UPDATE (%s) ON public.profiles TO authenticated;', array_to_string(v_grant_list, ', '));
    END IF;
END $$;

-- Drop every existing policy on public.profiles so no old permissive OR-policy survives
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

CREATE POLICY "profiles_p125_select_self_or_admin"
    ON public.profiles
    FOR SELECT TO authenticated
    USING (
        id = (SELECT auth.uid())
        OR auth_user_id = (SELECT auth.uid())
        OR public.is_super_admin()
    );

CREATE POLICY "profiles_p125_update_self_or_admin"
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

-- Explicitly NO client INSERT or DELETE policies for `authenticated` on public.profiles.

-- ----------------------------------------------------------------------------
-- 2. HARDENED PRIVILEGED-COLUMN GUARD TRIGGER ON `public.profiles`
--    Defense-in-depth alongside column-level UPDATE privileges.
-- ----------------------------------------------------------------------------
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
           OR NEW.is_active IS DISTINCT FROM OLD.is_active
           OR NEW.custom_permissions IS DISTINCT FROM OLD.custom_permissions
           OR NEW.worker_code IS DISTINCT FROM OLD.worker_code
           OR NEW.admin_slot IS DISTINCT FROM OLD.admin_slot
           OR NEW.master_passcode_hash IS DISTINCT FROM OLD.master_passcode_hash
           OR NEW.master_passcode_length IS DISTINCT FROM OLD.master_passcode_length
           OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'FORBIDDEN: Privileged profile fields cannot be modified directly.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_privileged_columns ON public.profiles;
CREATE TRIGGER trg_guard_profile_privileged_columns
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.trg_fn_guard_profile_privileged_columns();

-- ----------------------------------------------------------------------------
-- 3. HARDENED SELF-ONLY PROFILE UPDATE RPC (STRICTLY `auth.uid()`-SCOPED)
-- ----------------------------------------------------------------------------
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
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
    END IF;

    SELECT id INTO v_profile_id
    FROM public.profiles
    WHERE id = v_uid OR auth_user_id = v_uid
    ORDER BY (auth_user_id = v_uid) DESC, (id = v_uid) DESC
    LIMIT 1;

    IF v_profile_id IS NULL THEN
        RAISE EXCEPTION 'PROFILE_NOT_FOUND: Caller profile does not exist.';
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
           phone = CASE WHEN p_phone IS NOT NULL THEN v_clean_phone ELSE phone END,
           phone_country_code = COALESCE(v_clean_cc, phone_country_code),
           avatar_url = CASE
               WHEN COALESCE(p_clear_avatar, FALSE) = TRUE THEN NULL
               WHEN p_avatar_url IS NOT NULL THEN v_clean_avatar
               ELSE avatar_url
           END,
           updated_at = NOW()
     WHERE id = v_profile_id
       AND (id = v_uid OR auth_user_id = v_uid)
    RETURNING id, auth_user_id, full_name, phone, phone_country_code, avatar_url, updated_at
      INTO v_row;

    IF v_row.id IS NULL THEN
        RAISE EXCEPTION 'FORBIDDEN: Caller identity mismatch.' USING ERRCODE = '42501';
    END IF;

    RETURN jsonb_build_object(
        'id', v_row.id,
        'auth_user_id', v_row.auth_user_id,
        'full_name', v_row.full_name,
        'phone', v_row.phone,
        'phone_country_code', v_row.phone_country_code,
        'avatar_url', v_row.avatar_url,
        'updated_at', v_row.updated_at
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. MINIMUM-PROJECTION AUTHORIZED WORKSPACE MEMBER DIRECTORY RPC
--    Owners can inspect ONLY authorized members of stores they manage —
--    NEVER private emails, phones, avatars, passcode hashes, or auth metadata!
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_get_my_workspace_members(
    p_store_id UUID DEFAULT NULL
)
RETURNS TABLE (
    member_id UUID,
    display_name TEXT,
    role TEXT,
    worker_code TEXT,
    counter_name TEXT,
    membership_status TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_store_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
    END IF;

    IF to_regprocedure('public.fn_resolve_authorized_store(uuid)') IS NOT NULL THEN
        v_store_id := public.fn_resolve_authorized_store(p_store_id);
    ELSE
        v_store_id := p_store_id;
    END IF;

    IF v_store_id IS NULL THEN
        RAISE EXCEPTION 'FORBIDDEN: Authorized store context required.' USING ERRCODE = '42501';
    END IF;

    IF NOT public.is_super_admin() THEN
        IF to_regprocedure('public.is_business_owner_member(uuid)') IS NOT NULL THEN
            IF NOT public.is_business_owner_member(v_store_id) THEN
                RAISE EXCEPTION 'FORBIDDEN: Only workspace owners may view member directory.' USING ERRCODE = '42501';
            END IF;
        ELSIF to_regprocedure('public.is_store_owner(uuid)') IS NOT NULL THEN
            IF NOT public.is_store_owner(v_store_id) THEN
                RAISE EXCEPTION 'FORBIDDEN: Only workspace owners may view member directory.' USING ERRCODE = '42501';
            END IF;
        ELSE
            RAISE EXCEPTION 'FORBIDDEN: Authorization helper unavailable.' USING ERRCODE = '42501';
        END IF;
    END IF;

    IF to_regclass('public.store_workers') IS NOT NULL THEN
        RETURN QUERY
        SELECT sw.id,
               COALESCE(NULLIF(TRIM(sw.full_name), ''), sw.username)::TEXT AS display_name,
               sw.role::TEXT,
               sw.worker_code::TEXT,
               sw.counter_name::TEXT,
               CASE WHEN COALESCE(sw.is_active, TRUE) THEN 'active' ELSE 'inactive' END::TEXT AS membership_status
        FROM public.store_workers sw
        WHERE sw.store_id = v_store_id
        ORDER BY sw.created_at DESC;
    END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. HARDEN `public.store_workers` & `public.user_device_security_settings` RLS
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_pol RECORD;
BEGIN
    IF to_regclass('public.store_workers') IS NOT NULL THEN
        ALTER TABLE public.store_workers ENABLE ROW LEVEL SECURITY;
        REVOKE ALL ON public.store_workers FROM PUBLIC, anon;
        GRANT SELECT ON public.store_workers TO authenticated;

        FOR v_pol IN
            SELECT policyname FROM pg_policies
            WHERE schemaname = 'public' AND tablename = 'store_workers'
        LOOP
            EXECUTE format('DROP POLICY IF EXISTS %I ON public.store_workers;', v_pol.policyname);
        END LOOP;

        IF to_regprocedure('public.is_business_owner_member(uuid)') IS NOT NULL THEN
            EXECUTE $p$
                CREATE POLICY "store_workers_p125_select"
                    ON public.store_workers
                    FOR SELECT TO authenticated
                    USING (
                        auth_user_id = (SELECT auth.uid())
                        OR public.is_super_admin()
                        OR public.is_business_owner_member(store_id)
                    );
            $p$;
        ELSE
            EXECUTE $p$
                CREATE POLICY "store_workers_p125_select"
                    ON public.store_workers
                    FOR SELECT TO authenticated
                    USING (
                        auth_user_id = (SELECT auth.uid())
                        OR public.is_super_admin()
                    );
            $p$;
        END IF;
    END IF;

    IF to_regclass('public.user_device_security_settings') IS NOT NULL THEN
        ALTER TABLE public.user_device_security_settings ENABLE ROW LEVEL SECURITY;
        REVOKE ALL ON public.user_device_security_settings FROM PUBLIC, anon;
        GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_device_security_settings TO authenticated;

        FOR v_pol IN
            SELECT policyname FROM pg_policies
            WHERE schemaname = 'public' AND tablename = 'user_device_security_settings'
        LOOP
            EXECUTE format('DROP POLICY IF EXISTS %I ON public.user_device_security_settings;', v_pol.policyname);
        END LOOP;

        EXECUTE $p$
            CREATE POLICY "device_sec_p125_own_only"
                ON public.user_device_security_settings
                FOR ALL TO authenticated
                USING (auth_user_id = (SELECT auth.uid()))
                WITH CHECK (auth_user_id = (SELECT auth.uid()));
        $p$;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6. LEAST-PRIVILEGE RPC GRANTS
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_update_my_profile(TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_get_my_workspace_members(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.trg_fn_guard_profile_privileged_columns() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.fn_update_my_profile(TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_get_my_workspace_members(UUID) TO authenticated, service_role;

COMMIT;

/* ============================================================================
   B. POST-MIGRATION VERIFICATION QUERIES (read-only)
   ============================================================================ */
SELECT tablename, policyname, cmd, qual
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('profiles', 'store_workers', 'user_device_security_settings')
ORDER BY tablename, policyname;

/* ============================================================================
   C. INCIDENT IMPACT SUMMARY (NO PRIVATE USER DATA / NO PII EXPORTED!)
   ============================================================================ */
SELECT
    (SELECT COUNT(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles') AS profiles_policy_count,
    (SELECT COUNT(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' AND REGEXP_REPLACE(LOWER(COALESCE(qual, '')), '\s+', '', 'g') = 'true') AS unsafe_profiles_true_policies,
    (SELECT COUNT(*) FROM public.profiles) AS total_profiles_count,
    (SELECT COUNT(*) FROM public.store_workers) AS total_workers_count;

/* ============================================================================
   D. SAFE ROLLBACK (manual only — NEVER re-enable USING (true)!)
   ----------------------------------------------------------------------------
   BEGIN;
   DROP FUNCTION IF EXISTS public.fn_get_my_workspace_members(UUID);
   -- Keep strict self-only RLS policies active unless replacing with an equally
   -- strict verified authorization policy.
   COMMIT;
   ============================================================================ */
