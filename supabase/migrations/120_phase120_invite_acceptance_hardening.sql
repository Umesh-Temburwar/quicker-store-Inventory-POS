-- ============================================================================
-- PHASE 120 — HARDEN `fn_accept_business_invitation` (INVITE JOIN SECURITY)
-- File: supabase/migrations/120_phase120_invite_acceptance_hardening.sql
-- ============================================================================
-- PURPOSE:
--   Hardens `public.fn_accept_business_invitation(p_token)` from Phase 98:
--     1. Blocks joining archived, suspended, or inactive stores.
--     2. Verifies caller email against profiles.email OR auth.users.email
--        (never skips email verification when profiles.email is blank).
--     3. Blocks unauthorized role escalation (rejects Owner / store_admin invites).
--     4. Blocks duplicate active memberships and suspended-member bypasses.
--     5. Does NOT force-switch active workspace server-side; caller explicitly
--        chooses whether to stay or switch in the UI after joining.
--     6. Preserves SHA-256 token hashing, FOR UPDATE row locking, single-use
--        status transition, and expiry checking.
--
-- DO NOT RUN AUTOMATICALLY AGAINST PRODUCTION. Review preflight first.
-- ============================================================================

/* ============================================================================
   A. READ-ONLY PREFLIGHT QUERIES
   ============================================================================
SELECT id, store_id, role, status, expires_at
FROM public.business_invitations
WHERE status = 'pending'
ORDER BY expires_at ASC
LIMIT 50;
============================================================================ */

BEGIN;

DO $$
BEGIN
    IF to_regclass('public.business_invitations') IS NULL
       OR to_regclass('public.business_memberships') IS NULL
       OR to_regclass('public.stores') IS NULL THEN
        RAISE EXCEPTION 'Phase 120 requires Phase 98 tables (stores, business_memberships, business_invitations).';
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.fn_accept_business_invitation(
    p_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_catalog
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_clean_token TEXT := TRIM(COALESCE(p_token, ''));
    v_token_hash TEXT;
    v_inv public.business_invitations%ROWTYPE;
    v_caller_email TEXT;
    v_profile_id UUID;
    v_store_status TEXT;
    v_store_active BOOLEAN;
    v_store_name TEXT;
    v_existing_status TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.';
    END IF;

    IF v_clean_token = '' OR LENGTH(v_clean_token) < 8 THEN
        RAISE EXCEPTION 'INVALID_TOKEN: Enter a valid invitation token.';
    END IF;

    SELECT id, LOWER(TRIM(COALESCE(email, '')))
      INTO v_profile_id, v_caller_email
      FROM public.profiles
     WHERE id = v_uid OR auth_user_id = v_uid
     ORDER BY (auth_user_id = v_uid) DESC, (id = v_uid) DESC
     LIMIT 1;

    -- Fall back to auth.users.email so blank profiles.email cannot bypass check.
    IF COALESCE(v_caller_email, '') = '' THEN
        SELECT LOWER(TRIM(COALESCE(email, '')))
          INTO v_caller_email
          FROM auth.users
         WHERE id = v_uid;
    END IF;

    IF COALESCE(v_caller_email, '') = '' THEN
        RAISE EXCEPTION 'EMAIL_REQUIRED: Verified account email is required to accept an invitation.';
    END IF;

    v_token_hash := ENCODE(digest(v_clean_token, 'sha256'), 'hex');

    SELECT *
      INTO v_inv
      FROM public.business_invitations
     WHERE token_hash = v_token_hash
     FOR UPDATE;

    IF v_inv.id IS NULL THEN
        RAISE EXCEPTION 'INVITE_NOT_FOUND: Invalid invitation token.';
    END IF;

    IF v_inv.status = 'accepted' THEN
        RAISE EXCEPTION 'INVITE_ALREADY_USED: This invitation token has already been used.';
    END IF;

    IF v_inv.status = 'revoked' THEN
        RAISE EXCEPTION 'INVITE_REVOKED: This invitation has been revoked by the workspace owner.';
    END IF;

    IF v_inv.status <> 'pending' THEN
        RAISE EXCEPTION 'INVITE_INVALID_STATUS: This invitation is no longer valid.';
    END IF;

    IF v_inv.expires_at < NOW() THEN
        UPDATE public.business_invitations
           SET status = 'expired', updated_at = NOW()
         WHERE id = v_inv.id;
        RAISE EXCEPTION 'INVITE_EXPIRED: This invitation has expired.';
    END IF;

    IF LOWER(TRIM(v_inv.email)) <> v_caller_email THEN
        RAISE EXCEPTION 'INVITE_EMAIL_MISMATCH: This invitation was issued to a different email address.';
    END IF;

    -- Prevent unauthorized role escalation through tampered invitation rows.
    IF LOWER(TRIM(COALESCE(v_inv.role, ''))) IN ('owner', 'store_admin', 'super_admin') THEN
        RAISE EXCEPTION 'ROLE_ESCALATION_BLOCKED: Owner/Admin roles cannot be granted via invite token.';
    END IF;

    -- Reject archived, suspended, or inactive target workspaces.
    SELECT status, COALESCE(is_active, TRUE), name
      INTO v_store_status, v_store_active, v_store_name
      FROM public.stores
     WHERE id = v_inv.store_id;

    IF v_store_name IS NULL OR v_store_active = FALSE OR LOWER(COALESCE(v_store_status, 'active')) IN ('archived', 'suspended', 'deleted') THEN
        RAISE EXCEPTION 'WORKSPACE_INACTIVE: This workspace is archived, suspended, or no longer active.';
    END IF;

    -- Prevent duplicate memberships and suspended-member bypasses.
    SELECT status
      INTO v_existing_status
      FROM public.business_memberships
     WHERE auth_user_id = v_uid
       AND store_id = v_inv.store_id;

    IF v_existing_status = 'active' THEN
        RAISE EXCEPTION 'ALREADY_MEMBER: You are already an active member of this workspace.';
    END IF;

    IF v_existing_status = 'suspended' THEN
        RAISE EXCEPTION 'MEMBERSHIP_SUSPENDED: Your membership in this workspace is suspended. Contact the owner.';
    END IF;

    INSERT INTO public.business_memberships (
        auth_user_id, profile_id, store_id, default_branch_id, role,
        is_primary_owner, permissions, status, invited_by, joined_at, last_accessed_at
    ) VALUES (
        v_uid, v_profile_id, v_inv.store_id, v_inv.branch_id, v_inv.role,
        FALSE, v_inv.permissions, 'active', v_inv.invited_by, NOW(), NOW()
    );

    UPDATE public.business_invitations
       SET status = 'accepted',
           accepted_by = v_uid,
           accepted_at = NOW(),
           updated_at = NOW()
     WHERE id = v_inv.id;

    RETURN jsonb_build_object(
        'accepted', TRUE,
        'store_id', v_inv.store_id,
        'store_name', v_store_name,
        'branch_id', v_inv.branch_id,
        'role', v_inv.role
    );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_accept_business_invitation(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_accept_business_invitation(TEXT) TO authenticated, service_role;

COMMIT;

/* ============================================================================
   B. POST-MIGRATION VERIFICATION
   ============================================================================
SELECT prosrc LIKE '%WORKSPACE_INACTIVE%' AS checks_store_status,
       prosrc LIKE '%ALREADY_MEMBER%' AS blocks_duplicates,
       prosrc LIKE '%ROLE_ESCALATION_BLOCKED%' AS blocks_escalation
FROM pg_proc
WHERE proname = 'fn_accept_business_invitation'
  AND pronamespace = 'public'::regnamespace;

   C. ROLLBACK STRATEGY
   Re-run the `fn_accept_business_invitation` block from
   `supabase/98_phase98_multi_business_onboarding.sql` if reverting is required.
   ============================================================================ */
