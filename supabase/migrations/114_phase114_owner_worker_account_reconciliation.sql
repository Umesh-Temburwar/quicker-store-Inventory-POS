-- ============================================================================
-- PHASE 114 — OWNER / WORKER ACCOUNT RECONCILIATION
-- File: supabase/migrations/114_phase114_owner_worker_account_reconciliation.sql
-- ============================================================================
-- New separate-onboarding accounts are personal Owner accounts until a store is
-- created. This migration repairs existing profiles only when ownership can be
-- proven by stores.owner_auth_user_id / stores.owner_id, and keeps accounts
-- linked to store_workers explicitly classified as workers.
-- It never copies, merges, or changes passwords between Auth accounts.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_missing TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF to_regclass('public.profiles') IS NULL THEN
        v_missing := array_append(v_missing, 'public.profiles');
    END IF;
    IF to_regclass('public.stores') IS NULL THEN
        v_missing := array_append(v_missing, 'public.stores');
    END IF;
    IF to_regclass('public.store_workers') IS NULL THEN
        v_missing := array_append(v_missing, 'public.store_workers (Phase 87+)');
    END IF;

    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Phase 114 prerequisites are missing: %', array_to_string(v_missing, ', ')
            USING HINT = 'Apply the named workspace/worker migrations first, then rerun Phase 114.';
    END IF;
END $$;

-- Repair confirmed owners only. A profile with the text role Owner but no store
-- owner link stays a pending personal account and receives no store privileges.
UPDATE public.profiles p
   SET auth_user_id = COALESCE(p.auth_user_id, s.owner_auth_user_id),
       store_id = COALESCE(p.store_id, s.id),
       active_store_id = COALESCE(p.active_store_id, s.id),
       is_store_owner = TRUE,
       role = 'Owner',
       default_redirect_view = COALESCE(NULLIF(TRIM(p.default_redirect_view), ''), 'dashboard'),
       is_active = TRUE,
       updated_at = NOW()
  FROM public.stores s
 WHERE (
       (s.owner_auth_user_id IS NOT NULL
        AND (p.auth_user_id = s.owner_auth_user_id OR p.id = s.owner_auth_user_id))
       OR (s.owner_id IS NOT NULL AND p.id = s.owner_id)
   );

-- Keep worker accounts separate and tied to the worker directory's own Auth ID.
-- Never demote a profile that is also a verified store owner.
UPDATE public.profiles p
   SET auth_user_id = COALESCE(p.auth_user_id, sw.auth_user_id),
       store_id = sw.store_id,
       is_store_owner = FALSE,
       role = sw.role,
       username = sw.username,
       worker_code = sw.worker_code,
       default_redirect_view = 'pos',
       is_active = sw.is_active,
       updated_at = NOW()
  FROM public.store_workers sw
 WHERE (p.id = sw.profile_id OR p.auth_user_id = sw.auth_user_id OR p.id = sw.auth_user_id)
   AND NOT EXISTS (
       SELECT 1
       FROM public.stores s
       WHERE (s.owner_auth_user_id IS NOT NULL
              AND COALESCE(p.auth_user_id, p.id) = s.owner_auth_user_id)
          OR s.owner_id = p.id
   );

COMMIT;