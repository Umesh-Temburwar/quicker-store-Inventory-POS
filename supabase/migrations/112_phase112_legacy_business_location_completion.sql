-- ============================================================================
-- PHASE 112 — LEGACY BUSINESS LOCATION COMPLETION
-- File: supabase/migrations/112_phase112_legacy_business_location_completion.sql
-- ============================================================================
-- Existing businesses with missing location must have an owner enter the real
-- state. This migration bootstraps the minimum state-reference objects needed
-- for location completion if Phase 110 has not run yet. It does NOT replace
-- Phase 110's broader state-catalogue access controls.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_missing TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF to_regclass('public.stores') IS NULL THEN
        v_missing := array_append(v_missing, 'public.stores');
    END IF;
    IF to_regclass('public.indian_states') IS NULL THEN
        v_missing := array_append(v_missing, 'public.indian_states (Phase 99)');
    END IF;
    IF to_regprocedure('public.fn_resolve_authorized_store(uuid)') IS NULL THEN
        v_missing := array_append(v_missing, 'public.fn_resolve_authorized_store(uuid) (Phase 104+)');
    END IF;
    IF to_regprocedure('public.is_store_owner(uuid)') IS NULL THEN
        v_missing := array_append(v_missing, 'public.is_store_owner(uuid)');
    END IF;
    IF to_regprocedure('public.is_super_admin()') IS NULL THEN
        v_missing := array_append(v_missing, 'public.is_super_admin()');
    END IF;

    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Phase 112 prerequisites are missing: %', array_to_string(v_missing, ', ')
            USING HINT = 'Apply the named foundational migrations first, then rerun Phase 112.';
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.catalogue_states (
    country_code VARCHAR(3) NOT NULL DEFAULT 'IN',
    state_code VARCHAR(8) NOT NULL,
    state_name VARCHAR(120) NOT NULL,
    region_type VARCHAR(20) NOT NULL DEFAULT 'state'
        CHECK (region_type IN ('state', 'union_territory', 'province', 'region')),
    aliases TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT catalogue_states_pkey PRIMARY KEY (country_code, state_code)
);

ALTER TABLE public.catalogue_states ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS catalogue_states_read ON public.catalogue_states;
CREATE POLICY catalogue_states_read
ON public.catalogue_states FOR SELECT
TO anon, authenticated
USING (TRUE);

DROP POLICY IF EXISTS catalogue_states_admin_write ON public.catalogue_states;
CREATE POLICY catalogue_states_admin_write
ON public.catalogue_states FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

INSERT INTO public.catalogue_states (country_code, state_code, state_name, region_type, aliases, sort_order)
SELECT 'IN', st.code, st.name, st.region_type,
       CASE st.code
           WHEN 'DL' THEN ARRAY['Delhi', 'New Delhi', 'Delhi (NCT)', 'NCT of Delhi']::TEXT[]
           WHEN 'OR' THEN ARRAY['Odisha', 'Orissa']::TEXT[]
           WHEN 'UT' THEN ARRAY['Uttarakhand', 'Uttaranchal']::TEXT[]
           ELSE ARRAY[]::TEXT[]
       END,
       st.sort_order
FROM public.indian_states st
ON CONFLICT (country_code, state_code) DO UPDATE
    SET state_name = EXCLUDED.state_name,
        region_type = EXCLUDED.region_type,
        aliases = EXCLUDED.aliases,
        sort_order = EXCLUDED.sort_order;

ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS state_code VARCHAR(8);

CREATE TABLE IF NOT EXISTS public.catalogue_state_audit (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    old_country_code VARCHAR(3),
    old_state_code VARCHAR(8),
    new_country_code VARCHAR(3),
    new_state_code VARCHAR(8),
    changed_by UUID,
    reason TEXT,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catalogue_state_audit_store
    ON public.catalogue_state_audit (store_id, changed_at DESC);

ALTER TABLE public.catalogue_state_audit ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS catalogue_state_audit_admin_read ON public.catalogue_state_audit;
CREATE POLICY catalogue_state_audit_admin_read
ON public.catalogue_state_audit FOR SELECT
TO authenticated
USING (public.is_super_admin() OR public.is_store_owner(store_id));

DROP POLICY IF EXISTS catalogue_state_audit_admin_write ON public.catalogue_state_audit;
CREATE POLICY catalogue_state_audit_admin_write
ON public.catalogue_state_audit FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

CREATE OR REPLACE FUNCTION public.fn_resolve_state_code(
    p_country_code TEXT,
    p_state_name TEXT
)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT cs.state_code
    FROM public.catalogue_states cs
    WHERE cs.country_code = COALESCE(NULLIF(UPPER(TRIM(p_country_code)), ''), 'IN')
      AND cs.is_active = TRUE
      AND (
          lower(TRIM(cs.state_name)) = lower(TRIM(COALESCE(p_state_name, '')))
          OR EXISTS (
              SELECT 1
              FROM unnest(COALESCE(cs.aliases, ARRAY[]::TEXT[])) a
              WHERE lower(TRIM(a)) = lower(TRIM(COALESCE(p_state_name, '')))
          )
      )
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.fn_resolve_state_code(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_resolve_state_code(TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fn_complete_legacy_business_location(
    p_store_id UUID,
    p_country_code TEXT,
    p_state_name TEXT,
    p_city TEXT DEFAULT NULL,
    p_pincode TEXT DEFAULT NULL,
    p_address TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store_id UUID;
    v_country_code TEXT := COALESCE(NULLIF(UPPER(TRIM(p_country_code)), ''), 'IN');
    v_state_code TEXT;
    v_state_name TEXT;
    v_old_country_code TEXT;
    v_old_state_code TEXT;
BEGIN
    v_store_id := public.fn_resolve_authorized_store(p_store_id);

    IF NOT public.is_store_owner(v_store_id) AND NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Only the business owner may complete the registered location'
            USING ERRCODE = '42501';
    END IF;

    v_state_code := public.fn_resolve_state_code(v_country_code, p_state_name);
    IF v_state_code IS NULL THEN
        RAISE EXCEPTION 'Select a valid registered state for country %', v_country_code
            USING ERRCODE = '22023';
    END IF;

    SELECT cs.state_name
      INTO v_state_name
    FROM public.catalogue_states cs
    WHERE cs.country_code = v_country_code
      AND cs.state_code = v_state_code;

    SELECT s.country_code, s.state_code
      INTO v_old_country_code, v_old_state_code
    FROM public.stores s
    WHERE s.id = v_store_id
    FOR UPDATE;

    UPDATE public.stores
       SET country_code = v_country_code,
           state_code = v_state_code,
           state = v_state_name,
           city = COALESCE(NULLIF(TRIM(p_city), ''), city),
           pincode = COALESCE(NULLIF(TRIM(p_pincode), ''), pincode),
           address = COALESCE(NULLIF(TRIM(p_address), ''), address),
           updated_at = NOW()
     WHERE id = v_store_id;

    IF v_old_country_code IS DISTINCT FROM v_country_code
       OR v_old_state_code IS DISTINCT FROM v_state_code THEN
        INSERT INTO public.catalogue_state_audit (
            store_id, old_country_code, old_state_code, new_country_code,
            new_state_code, changed_by, reason
        ) VALUES (
            v_store_id, v_old_country_code, v_old_state_code, v_country_code,
            v_state_code, auth.uid(), 'Legacy location completion'
        );
    END IF;

    RETURN jsonb_build_object(
        'store_id', v_store_id,
        'country_code', v_country_code,
        'state_code', v_state_code,
        'state_name', v_state_name,
        'location_completed', TRUE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_complete_legacy_business_location(UUID, TEXT, TEXT, TEXT, TEXT, TEXT)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_complete_legacy_business_location(UUID, TEXT, TEXT, TEXT, TEXT, TEXT)
    TO authenticated, service_role;

COMMIT;