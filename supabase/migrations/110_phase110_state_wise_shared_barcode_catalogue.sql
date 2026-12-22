-- ============================================================================
-- PHASE 110 — STRICT STATE-WISE SHARED PRODUCT BARCODE CATALOGUE
-- File: supabase/migrations/110_phase110_state_wise_shared_barcode_catalogue.sql
-- ============================================================================
-- PREREQUISITE (all must ALREADY be applied — the guard below fails fast):
--   * Phase 98  — multi-business onboarding (business_memberships, stores, ...)
--   * Phase 99  — retail v1 scope: public.indian_states (28 states + 8 UTs),
--                 public.business_database_assignments (store -> state_code).
--   * Phase 102 — global catalogue tables (catalogue_products,
--                 catalogue_product_barcodes).
--   * Phase 104 — public.fn_resolve_authorized_store + lookup/search RPCs.
--   * Phase 105 — public.fn_adopt_catalogue_product_into_store.
--   * Phase 106 — public.catalogue_config + publish RPC.
--   * Phase 107 — catalogue_contributions + location columns on public.stores
--                 (country, country_code, district) + search v2.
--   * Phase 108 — onboarding consent columns on public.stores.
--
-- CONTEXT / PROBLEM (Phase 102–108):
--   The shared catalogue was WORLD-WIDE. Any approved catalogue product was
--   discoverable by every authenticated business on the planet. Location was
--   only used for RANKING (own city -> district -> state -> country -> global),
--   never for ACCESS. That leaks a business's contribution to unrelated states.
--
-- GOAL (Phase 110 — STRICT STATE SCOPING):
--   1. Catalogue visibility boundary = (country_code + canonical state_code),
--      derived SERVER-SIDE from the authenticated business workspace. The
--      owner's residential address, IP or GPS is NEVER used.
--   2. A manufacturer barcode contributed in Maharashtra is discoverable ONLY
--      by authorized Maharashtra businesses (Pune, Mumbai, Nashik, Beed,
--      Solapur, ...). Gujarat / Karnataka / Telangana cannot discover it.
--      A Gujarat business may independently register the SAME manufacturer
--      barcode for Gujarat without duplicating the canonical product record.
--   3. New table public.catalogue_state_products = approved state-specific
--      catalogue availability, mapped on canonical product/barcode identity
--      with a UNIQUE (country_code, state_code, catalogue_product_id).
--   4. Publishing, lookup, search, autocomplete and adoption RPCs enforce:
--        Priority 1 — own business products.
--        Priority 2 — approved shared products of the SAME country + state.
--      ALL world-wide / country-wide / cross-state fallbacks are REMOVED.
--   5. RLS on catalogue_products / catalogue_product_barcodes is state-scoped
--      so DIRECT table queries cannot bypass state isolation (not frontend-only).
--   6. District / taluka / city / PIN remain stored for administration and
--      contribution history but MUST NOT determine catalogue access.
--   7. Consent versioning: previous global contribution consent is NOT auto-
--      converted into state-sharing consent. A new explicit consent flag +
--      version are recorded (stores.catalogue_state_share_consent,
--      stores.catalogue_consent_version).
--   8. Legacy data: state mappings are created ONLY from reliable existing
--      contribution / business-location records. Unattributed products remain
--      UNASSIGNED (no auto-assignment to Maharashtra / every state). Deletion:
--      none. A safe super-admin import/assignment process is provided.
--
-- SAFE / IDEMPOTENT / NON-DESTRUCTIVE:
--   ADD COLUMN IF NOT EXISTS · CREATE TABLE IF NOT EXISTS · CREATE OR REPLACE
--   FUNCTION · guarded DROP POLICY. No catalogue record is deleted. Existing
--   private inventory, POS, billing and FEFO are untouched. Re-runnable.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. GUARDS — required Phase 99 / 102 / 107 / 108 objects must exist
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regclass('public.catalogue_products') IS NULL
       OR to_regclass('public.catalogue_product_barcodes') IS NULL THEN
        RAISE EXCEPTION
            'Phase 110 requires the Phase 102 catalogue tables. Run 102_phase102_global_barcode_catalogue.sql first.';
    END IF;

    IF to_regclass('public.stores') IS NULL
       OR to_regclass('public.catalogue_contributions') IS NULL THEN
        RAISE EXCEPTION
            'Phase 110 requires Phase 107 (catalogue_contributions + stores location). Run 107_phase107_location_aware_global_barcode_catalogue.sql first.';
    END IF;

    IF to_regprocedure('public.fn_resolve_authorized_store(uuid)') IS NULL THEN
        RAISE EXCEPTION
            'Phase 110 requires Phase 104 helper fn_resolve_authorized_store. Run 104_phase104_global_product_search_and_inventory_visibility.sql first.';
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. CANONICAL STATE REFERENCE — (country_code, state_code) identity boundary
--    Generalises public.indian_states so NON-India countries can be added later.
--    Free-text state names are NEVER trusted for access decisions.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.catalogue_states (
    country_code VARCHAR(3)  NOT NULL DEFAULT 'IN',
    state_code   VARCHAR(8)  NOT NULL,
    state_name   VARCHAR(120) NOT NULL,
    region_type  VARCHAR(20) NOT NULL DEFAULT 'state'
                 CHECK (region_type IN ('state', 'union_territory', 'province', 'region')),
    aliases      TEXT[]      NOT NULL DEFAULT ARRAY[]::text[],
    sort_order   INTEGER     NOT NULL DEFAULT 0,
    is_active    BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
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

-- Seed the canonical Indian states / UTs from Phase 99 (kept in sync).
DO $$
BEGIN
    IF to_regclass('public.indian_states') IS NOT NULL THEN
        INSERT INTO public.catalogue_states (country_code, state_code, state_name, region_type, aliases, sort_order)
        SELECT 'IN', st.code, st.name, st.region_type,
               CASE st.code
                   WHEN 'DL' THEN ARRAY['Delhi', 'New Delhi', 'Delhi (NCT)', 'NCT of Delhi']::text[]
                   WHEN 'OR' THEN ARRAY['Odisha', 'Orissa']::text[]
                   WHEN 'UT' THEN ARRAY['Uttarakhand', 'Uttaranchal']::text[]
                   ELSE ARRAY[]::text[]
               END,
               st.sort_order
        FROM public.indian_states st
        ON CONFLICT (country_code, state_code) DO UPDATE
            SET state_name = EXCLUDED.state_name,
                region_type = EXCLUDED.region_type,
                aliases = EXCLUDED.aliases,
                sort_order = EXCLUDED.sort_order;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. CANONICALISE STORE LOCATION + CONSENT VERSIONING
--    * stores.state_code — canonical state (ISO-3166-2:IN subdivision code).
--    * stores.catalogue_state_share_consent — NEW opt-in under the Phase 110
--      policy. DEFAULT FALSE: an existing global consent is deliberately NOT
--      auto-converted. The onboarding wizard / settings must re-consent.
-- ----------------------------------------------------------------------------
ALTER TABLE public.stores
    ADD COLUMN IF NOT EXISTS state_code VARCHAR(8),
    ADD COLUMN IF NOT EXISTS catalogue_state_share_consent    BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS catalogue_state_share_consent_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS catalogue_consent_version        VARCHAR(32) NOT NULL DEFAULT 'v1-global';

-- Backfill canonical state_code from the free-text state name (name + aliases).
UPDATE public.stores s
   SET state_code = cs.state_code
  FROM public.catalogue_states cs
 WHERE s.state_code IS NULL
   AND cs.country_code = COALESCE(NULLIF(UPPER(TRIM(s.country_code)), ''), 'IN')
   AND (
        lower(TRIM(cs.state_name)) = lower(TRIM(COALESCE(s.state, '')))
        OR EXISTS (
            SELECT 1 FROM unnest(COALESCE(cs.aliases, ARRAY[]::text[])) a
            WHERE lower(TRIM(a)) = lower(TRIM(COALESCE(s.state, '')))
        )
   );

-- Fallback: Phase 99 routing assignments already carry a canonical state_code.
DO $$
BEGIN
    IF to_regclass('public.business_database_assignments') IS NOT NULL THEN
        UPDATE public.stores s
           SET state_code = a.state_code
          FROM public.business_database_assignments a
         WHERE s.state_code IS NULL
           AND a.store_id = s.id
           AND a.state_code IS NOT NULL;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_stores_state_scope
    ON public.stores (country_code, state_code);

-- ----------------------------------------------------------------------------
-- 3. CANONICALISE CONTRIBUTION LOCATION (add canonical state_code)
-- ----------------------------------------------------------------------------
ALTER TABLE public.catalogue_contributions
    ADD COLUMN IF NOT EXISTS state_code VARCHAR(8);

UPDATE public.catalogue_contributions c
   SET state_code = cs.state_code
  FROM public.catalogue_states cs
 WHERE c.state_code IS NULL
   AND cs.country_code = COALESCE(NULLIF(UPPER(TRIM(c.country_code)), ''), 'IN')
   AND (
        lower(TRIM(cs.state_name)) = lower(TRIM(COALESCE(c.state, '')))
        OR EXISTS (
            SELECT 1 FROM unnest(COALESCE(cs.aliases, ARRAY[]::text[])) a
            WHERE lower(TRIM(a)) = lower(TRIM(COALESCE(c.state, '')))
        )
   );

CREATE INDEX IF NOT EXISTS idx_catalogue_contributions_state
    ON public.catalogue_contributions (country_code, state_code);

-- ----------------------------------------------------------------------------
-- 4. STATE-SPECIFIC CATALOGUE AVAILABILITY (the Phase 110 visibility boundary)
--    One row per (country, state, canonical catalogue product). A manufacturer
--    barcode may exist in MANY state catalogues while the canonical product
--    record stays unique. Canonical metadata is NOT exposed to a state until an
--    approved mapping row exists here.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.catalogue_state_products (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    catalogue_product_id UUID NOT NULL REFERENCES public.catalogue_products(id) ON DELETE CASCADE,
    country_code         VARCHAR(3) NOT NULL DEFAULT 'IN',
    state_code           VARCHAR(8) NOT NULL,
    status               TEXT NOT NULL DEFAULT 'approved'
                         CHECK (status IN ('pending', 'approved', 'rejected')),
    source               TEXT NOT NULL DEFAULT 'contribution',
    contribution_count   INTEGER NOT NULL DEFAULT 0,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    first_published_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_published_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    approved_at          TIMESTAMPTZ,
    approved_by          UUID,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT catalogue_state_products_key
        UNIQUE (country_code, state_code, catalogue_product_id),
    CONSTRAINT catalogue_state_products_state_fk
        FOREIGN KEY (country_code, state_code)
        REFERENCES public.catalogue_states (country_code, state_code)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_catalogue_state_products_scope
    ON public.catalogue_state_products (country_code, state_code, status, is_active);
CREATE INDEX IF NOT EXISTS idx_catalogue_state_products_product
    ON public.catalogue_state_products (catalogue_product_id);

ALTER TABLE public.catalogue_state_products ENABLE ROW LEVEL SECURITY;

-- NOTE: this table's SELECT/admin policies are deliberately created AFTER the
-- §6 scope helpers below. PostgreSQL resolves function references (e.g.
-- fn_caller_country_code) at CREATE POLICY time, so the helpers must exist first.

-- ----------------------------------------------------------------------------
-- 5. STATE AUDIT TRAIL — registered business state changes (Section 10)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.catalogue_state_audit (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id         UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    old_country_code VARCHAR(3),
    old_state_code   VARCHAR(8),
    new_country_code VARCHAR(3),
    new_state_code   VARCHAR(8),
    changed_by       UUID,
    reason           TEXT,
    changed_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catalogue_state_audit_store
    ON public.catalogue_state_audit (store_id, changed_at DESC);

ALTER TABLE public.catalogue_state_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS catalogue_state_audit_admin_read ON public.catalogue_state_audit;
CREATE POLICY catalogue_state_audit_admin_read
ON public.catalogue_state_audit FOR SELECT
TO authenticated
USING (public.is_super_admin() OR public.has_business_membership(store_id));

DROP POLICY IF EXISTS catalogue_state_audit_admin_write ON public.catalogue_state_audit;
CREATE POLICY catalogue_state_audit_admin_write
ON public.catalogue_state_audit FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 6. SCOPE HELPERS — derive the caller's authorized state SERVER-SIDE.
--    Every helper is SECURITY DEFINER (table-owner privileges) with a fixed
--    search_path so RLS policies can safely call them.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_resolve_state_code(
    p_country_code TEXT,
    p_state_name   TEXT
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
               SELECT 1 FROM unnest(COALESCE(cs.aliases, ARRAY[]::text[])) a
               WHERE lower(TRIM(a)) = lower(TRIM(COALESCE(p_state_name, '')))
           )
      )
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.fn_caller_country_code()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(NULLIF(UPPER(TRIM(s.country_code)), ''), 'IN')
    FROM public.stores s
    WHERE s.id = public.current_user_store_id();
$$;

CREATE OR REPLACE FUNCTION public.fn_caller_state_code()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT NULLIF(TRIM(s.state_code), '')
    FROM public.stores s
    WHERE s.id = public.current_user_store_id()
      AND s.state_code IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.fn_store_state_scope(p_store_id UUID)
RETURNS TABLE (country_code TEXT, state_code TEXT, state_name TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(NULLIF(UPPER(TRIM(s.country_code)), ''), 'IN')::TEXT,
           NULLIF(TRIM(s.state_code), '')::TEXT,
           COALESCE(cs.state_name, s.state)::TEXT
    FROM public.stores s
    LEFT JOIN public.catalogue_states cs
           ON cs.country_code = COALESCE(NULLIF(UPPER(TRIM(s.country_code)), ''), 'IN')
          AND cs.state_code   = s.state_code
    WHERE s.id = p_store_id;
$$;

-- RLS helper: is this canonical product approved for the caller's state?
CREATE OR REPLACE FUNCTION public.fn_is_product_in_caller_state_catalogue(p_catalogue_product_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.catalogue_state_products csp
        WHERE csp.catalogue_product_id = p_catalogue_product_id
          AND csp.status = 'approved'
          AND csp.is_active = TRUE
          AND csp.country_code = public.fn_caller_country_code()
          AND csp.state_code   = public.fn_caller_state_code()
    );
$$;

-- ----------------------------------------------------------------------------
-- 6b. STATE-SPECIFIC CATALOGUE POLICIES — created AFTER the §6 helpers.
--     PostgreSQL resolves fn_caller_country_code / fn_caller_state_code when the
--     policy is created, so this block MUST follow the helper definitions above.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS catalogue_state_products_read ON public.catalogue_state_products;
CREATE POLICY catalogue_state_products_read
ON public.catalogue_state_products FOR SELECT
TO authenticated
USING (
    public.is_super_admin()
    OR (
        status = 'approved'
        AND is_active = TRUE
        AND country_code = public.fn_caller_country_code()
        AND state_code   = public.fn_caller_state_code()
    )
);

DROP POLICY IF EXISTS catalogue_state_products_admin_write ON public.catalogue_state_products;
CREATE POLICY catalogue_state_products_admin_write
ON public.catalogue_state_products FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 7. RLS — STATE-SCOPED READ ON CANONICAL CATALOGUE TABLES
--    Removes the world-wide "approved => readable by everyone" policy so that
--    DIRECT table queries (PostgREST, psql as authenticated) cannot bypass the
--    state boundary. Frontend filtering is NOT relied upon.
-- ----------------------------------------------------------------------------
ALTER TABLE public.catalogue_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalogue_product_barcodes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS authenticated_users_select_approved ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_products_read_all          ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_products_read              ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_products_state_read        ON public.catalogue_products;
DROP POLICY IF EXISTS admin_full_access                    ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_products_admin_all         ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_products_insert            ON public.catalogue_products;
DROP POLICY IF EXISTS catalogue_products_update            ON public.catalogue_products;

CREATE POLICY catalogue_products_state_read
ON public.catalogue_products FOR SELECT
TO authenticated
USING (
    public.is_super_admin()
    OR (
        verification_status = 'approved'
        AND public.fn_is_product_in_caller_state_catalogue(id)
    )
);

CREATE POLICY catalogue_products_admin_all
ON public.catalogue_products FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS authenticated_users_select_barcodes    ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS catalogue_barcodes_read_all            ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS catalogue_product_barcodes_read        ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS catalogue_product_barcodes_write       ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS catalogue_product_barcodes_update      ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS admin_full_access_barcodes             ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS catalogue_barcodes_state_read          ON public.catalogue_product_barcodes;
DROP POLICY IF EXISTS catalogue_barcodes_admin_all           ON public.catalogue_product_barcodes;

CREATE POLICY catalogue_barcodes_state_read
ON public.catalogue_product_barcodes FOR SELECT
TO authenticated
USING (
    public.is_super_admin()
    OR public.fn_is_product_in_caller_state_catalogue(catalogue_product_id)
);

CREATE POLICY catalogue_barcodes_admin_all
ON public.catalogue_product_barcodes FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

-- Moderation queue was writable by ANY store owner (Phase 102) — restrict to
-- platform admins. All legitimate writes happen inside SECURITY DEFINER RPCs.
DROP POLICY IF EXISTS admin_full_access_moderation ON public.catalogue_moderation_queue;
DROP POLICY IF EXISTS catalogue_moderation_admin_all ON public.catalogue_moderation_queue;
CREATE POLICY catalogue_moderation_admin_all
ON public.catalogue_moderation_queue FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 8. PUBLISH RPC — state-scoped contribution (Phase 110)
--    Reuses / creates the canonical product, then creates the STATE mapping.
--    Never leaks whether the barcode already exists in another state.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_publish_product_to_catalogue(
    p_barcode           TEXT,
    p_product_name      TEXT,
    p_brand             TEXT DEFAULT NULL,
    p_category          TEXT DEFAULT NULL,
    p_manufacturer_gtin TEXT DEFAULT NULL,
    p_image_url         TEXT DEFAULT NULL,
    p_source            TEXT DEFAULT 'user_contribution'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store      UUID;
    v_barcode    TEXT;
    v_gtin       TEXT;
    v_name       TEXT;
    v_cp_id      UUID;
    v_auto       BOOLEAN := TRUE;
    v_status     TEXT;
    v_prev       TEXT;
    v_type       TEXT;
    v_enabled    BOOLEAN := TRUE;
    v_consent    BOOLEAN := FALSE;
    v_cc         TEXT;
    v_sc         TEXT;
    v_mapping_id UUID;
BEGIN
    -- 8.1 Authorized caller store (rejects missing / cross-tenant context)
    v_store := public.fn_resolve_authorized_store(NULL);

    v_barcode := NULLIF(TRIM(p_barcode), '');
    IF v_barcode IS NULL THEN
        RAISE EXCEPTION 'Barcode is required to publish a product' USING ERRCODE = '22023';
    END IF;

    v_name := NULLIF(TRIM(p_product_name), '');
    IF v_name IS NULL THEN
        RAISE EXCEPTION 'Product name is required to publish a product' USING ERRCODE = '22023';
    END IF;

    v_gtin := COALESCE(NULLIF(TRIM(p_manufacturer_gtin), ''), v_barcode);

    -- 8.2 NEVER publish store-generated / variable-weight / internal barcodes.
    IF NOT public.fn_is_publishable_barcode(v_barcode) THEN
        RETURN jsonb_build_object(
            'published',        FALSE,
            'state_mapped',     FALSE,
            'barcode',          v_barcode,
            'reason',           'not_publishable_barcode'
        );
    END IF;

    -- 8.3 SERVER-SIDE registered business state (never client-supplied)
    SELECT sc.country_code, sc.state_code
      INTO v_cc, v_sc
    FROM public.fn_store_state_scope(v_store) sc;

    -- 8.4 Consent gate. Previous global consent is NOT auto-converted; the new
    --     state-sharing consent flag (Phase 110 policy) must be explicit.
    SELECT COALESCE(s.catalogue_enabled, TRUE),
           COALESCE(s.catalogue_state_share_consent, FALSE)
      INTO v_enabled, v_consent
    FROM public.stores s
    WHERE s.id = v_store;

    IF v_enabled IS NOT TRUE OR v_consent IS NOT TRUE THEN
        -- Register privately: no state catalogue exposure, no error.
        RETURN jsonb_build_object(
            'published',        FALSE,
            'state_mapped',     FALSE,
            'barcode',          v_barcode,
            'reason',           'no_state_share_consent'
        );
    END IF;

    IF v_sc IS NULL OR v_cc IS NULL THEN
        -- Business has no verified/valid state => shared catalogue is off limits.
        RETURN jsonb_build_object(
            'published',        FALSE,
            'state_mapped',     FALSE,
            'barcode',          v_barcode,
            'reason',           'state_not_configured'
        );
    END IF;

    -- 8.5 Auto-publish switch (preserves Phase 106 configuration)
    SELECT COALESCE((value #>> '{}')::boolean, TRUE) INTO v_auto
    FROM public.catalogue_config WHERE key = 'contributions_auto_publish';
    IF v_auto IS NULL THEN v_auto := TRUE; END IF;

    -- 8.6 Search the authorized state catalogue / canonical identity (barcode
    --     first, then GTIN). Barcode identity is GLOBAL & unique so reusing it
    --     never duplicates the canonical product record.
    SELECT cpb.catalogue_product_id INTO v_cp_id
    FROM public.catalogue_product_barcodes cpb
    WHERE cpb.barcode_value = v_barcode
    LIMIT 1;

    IF v_cp_id IS NULL THEN
        SELECT cp.id INTO v_cp_id
        FROM public.catalogue_products cp
        WHERE cp.manufacturer_gtin IN (v_barcode, v_gtin)
        LIMIT 1;
    END IF;

    IF v_cp_id IS NULL THEN
        -- 8.7a Create the canonical product identity
        v_status := CASE WHEN v_auto THEN 'approved' ELSE 'pending' END;
        INSERT INTO public.catalogue_products (
            product_name, brand, category, manufacturer_gtin, image_url,
            verification_status, verified_at, source_reference
        ) VALUES (
            v_name,
            NULLIF(TRIM(p_brand), ''),
            NULLIF(TRIM(p_category), ''),
            v_gtin,
            p_image_url,
            v_status,
            CASE WHEN v_status = 'approved' THEN NOW() ELSE NULL END,
            COALESCE(NULLIF(TRIM(p_source), ''), 'user_contribution')
        )
        RETURNING id INTO v_cp_id;
    ELSE
        -- 8.7b Reuse the canonical product. Approved metadata is NEVER overwritten.
        SELECT verification_status INTO v_prev
        FROM public.catalogue_products WHERE id = v_cp_id;

        IF v_auto AND v_prev = 'pending' THEN
            UPDATE public.catalogue_products
               SET verification_status = 'approved', verified_at = NOW(), updated_at = NOW()
             WHERE id = v_cp_id;
            v_prev := 'approved';
        END IF;

        v_status := COALESCE(v_prev, 'pending');

        IF v_status = 'approved' THEN
            INSERT INTO public.catalogue_conflicts (
                catalogue_product_id, barcode_value, conflicting_product_name,
                existing_product_name, reported_by_store, submitted_by
            )
            SELECT v_cp_id, v_barcode, v_name, cp.product_name, v_store, auth.uid()
            FROM public.catalogue_products cp
            WHERE cp.id = v_cp_id
              AND lower(TRIM(cp.product_name)) <> lower(TRIM(v_name))
              AND NOT EXISTS (
                  SELECT 1 FROM public.catalogue_conflicts c
                  WHERE c.barcode_value = v_barcode
                    AND c.reported_by_store = v_store
                    AND c.status = 'pending'
              );
        END IF;
    END IF;

    -- 8.8 Ensure the barcode is linked (canonical identity, idempotent)
    v_type := CASE
        WHEN LENGTH(v_barcode) = 8  THEN 'EAN-8'
        WHEN LENGTH(v_barcode) = 12 THEN 'UPC-12'
        WHEN LENGTH(v_barcode) = 13 THEN 'EAN-13'
        ELSE 'CODE-128'
    END;

    INSERT INTO public.catalogue_product_barcodes (
        catalogue_product_id, barcode_value, barcode_type, is_primary
    ) VALUES (v_cp_id, v_barcode, v_type, TRUE)
    ON CONFLICT (barcode_value) DO NOTHING;

    -- 8.9 Create / refresh the STATE-SPECIFIC catalogue mapping (the boundary).
    INSERT INTO public.catalogue_state_products (
        catalogue_product_id, country_code, state_code, status, source,
        contribution_count, approved_at, approved_by
    ) VALUES (
        v_cp_id, v_cc, v_sc,
        CASE WHEN v_status = 'approved' THEN 'approved' ELSE 'pending' END,
        COALESCE(NULLIF(TRIM(p_source), ''), 'user_contribution'),
        1,
        CASE WHEN v_status = 'approved' THEN NOW() ELSE NULL END,
        CASE WHEN v_status = 'approved' THEN auth.uid() ELSE NULL END
    )
    ON CONFLICT (country_code, state_code, catalogue_product_id) DO UPDATE
        SET contribution_count = public.catalogue_state_products.contribution_count + 1,
            last_published_at  = NOW(),
            updated_at         = NOW(),
            status             = CASE
                                    WHEN public.catalogue_state_products.status = 'approved' THEN 'approved'
                                    WHEN EXCLUDED.status = 'approved' THEN 'approved'
                                    ELSE public.catalogue_state_products.status
                                 END,
            approved_at        = COALESCE(public.catalogue_state_products.approved_at, EXCLUDED.approved_at)
    RETURNING id INTO v_mapping_id;

    -- 8.10 Contribution history (canonical state_code; PIN never exposed)
    INSERT INTO public.catalogue_contributions (
        catalogue_product_id, store_id, country, country_code, state, state_code,
        district, city, pincode, contribution_count, first_seen_at, last_seen_at
    )
    SELECT v_cp_id, v_store, s.country,
           COALESCE(NULLIF(UPPER(TRIM(s.country_code)), ''), 'IN'),
           s.state, s.state_code, s.district, s.city, s.pincode, 1, NOW(), NOW()
    FROM public.stores s
    WHERE s.id = v_store
    ON CONFLICT (catalogue_product_id, store_id) DO UPDATE
        SET contribution_count = public.catalogue_contributions.contribution_count + 1,
            state_code    = COALESCE(EXCLUDED.state_code, public.catalogue_contributions.state_code),
            last_seen_at  = NOW();

    -- 8.11 Audit trail (moderation queue keeps a record of every contribution)
    INSERT INTO public.catalogue_moderation_queue (
        product_name, brand, category, manufacturer_gtin, barcode_value, image_url,
        submitted_by, status, reviewed_at
    ) VALUES (
        v_name,
        NULLIF(TRIM(p_brand), ''),
        NULLIF(TRIM(p_category), ''),
        v_gtin,
        v_barcode,
        p_image_url,
        auth.uid(),
        v_status,
        CASE WHEN v_status = 'approved' THEN NOW() ELSE NULL END
    );

    -- 8.12 Link the caller's own product row (if any) to this canonical entry
    UPDATE public.products p
       SET catalogue_product_id = v_cp_id
     WHERE p.store_id = v_store
       AND p.barcode = v_barcode
       AND (p.catalogue_product_id IS NULL OR p.catalogue_product_id <> v_cp_id);

    -- 8.13 Generic, non-leaking response (never reveals other-state existence).
    RETURN jsonb_build_object(
        'catalogue_product_id', v_cp_id,
        'barcode',              v_barcode,
        'verification_status',  v_status,
        'published',            TRUE,
        'state_mapped',         TRUE,
        'country_code',         v_cc,
        'state_code',           v_sc,
        'visible_within_state', (v_status = 'approved')
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. CONTRIBUTION RPC — state-gated (Phase 110)
--    Contributions may only be recorded for products already approved in the
--    caller's OWN state catalogue. Regional consent gate is preserved.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_record_catalogue_contribution(
    p_catalogue_product_id UUID DEFAULT NULL,
    p_barcode              TEXT DEFAULT NULL,
    p_unit                 TEXT DEFAULT NULL,
    p_pack_size            TEXT DEFAULT NULL,
    p_subcategory          TEXT DEFAULT NULL,
    p_barcode_type         TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store            UUID;
    v_barcode          TEXT;
    v_cp_id            UUID;
    v_status           TEXT;
    v_catalog_name     TEXT;
    v_local_name       TEXT;
    v_country          TEXT;
    v_country_code     TEXT;
    v_state            TEXT;
    v_state_code       TEXT;
    v_district         TEXT;
    v_city             TEXT;
    v_pincode          TEXT;
    v_limit            INT;
    v_recent           INT;
    v_count            INT;
    v_regional_consent BOOLEAN := TRUE;
BEGIN
    v_store := public.fn_resolve_authorized_store(NULL);

    -- Resolve the catalogue product (by id first, then by barcode)
    IF p_catalogue_product_id IS NOT NULL THEN
        SELECT cp.id, cp.verification_status, cp.product_name
          INTO v_cp_id, v_status, v_catalog_name
        FROM public.catalogue_products cp
        WHERE cp.id = p_catalogue_product_id
          AND cp.verification_status = 'approved'
        LIMIT 1;
    END IF;

    IF v_cp_id IS NULL THEN
        v_barcode := NULLIF(TRIM(p_barcode), '');
        IF v_barcode IS NOT NULL THEN
            SELECT cp.id, cp.verification_status, cp.product_name
              INTO v_cp_id, v_status, v_catalog_name
            FROM public.catalogue_product_barcodes cpb
            JOIN public.catalogue_products cp ON cp.id = cpb.catalogue_product_id
            WHERE cpb.barcode_value = v_barcode
              AND cp.verification_status = 'approved'
            LIMIT 1;
        END IF;
    END IF;

    IF v_cp_id IS NULL THEN
        RETURN jsonb_build_object('recorded', FALSE, 'reason', 'catalogue_product_not_found');
    END IF;

    IF v_barcode IS NULL THEN
        SELECT cpb.barcode_value INTO v_barcode
        FROM public.catalogue_product_barcodes cpb
        WHERE cpb.catalogue_product_id = v_cp_id
        ORDER BY cpb.is_primary DESC, cpb.created_at
        LIMIT 1;
    END IF;

    IF v_barcode IS NOT NULL AND NOT public.fn_is_publishable_barcode(v_barcode) THEN
        RETURN jsonb_build_object('recorded', FALSE, 'reason', 'internal_or_invalid_barcode');
    END IF;

    -- STATE BOUNDARY: only products already approved in the caller's state.
    SELECT sc.country_code, sc.state_code, sc.state_name
      INTO v_country_code, v_state_code, v_state
    FROM public.fn_store_state_scope(v_store) sc;

    IF v_state_code IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.catalogue_state_products csp
        WHERE csp.catalogue_product_id = v_cp_id
          AND csp.country_code = v_country_code
          AND csp.state_code   = v_state_code
          AND csp.status = 'approved'
          AND csp.is_active = TRUE
    ) THEN
        RETURN jsonb_build_object('recorded', FALSE, 'reason', 'not_in_state_catalogue');
    END IF;

    -- Rate limiting / spam guard (per store, per hour)
    SELECT COALESCE((value #>> '{}')::int, 60) INTO v_limit
    FROM public.catalogue_config WHERE key = 'contribution_rate_limit_per_hour';
    IF v_limit IS NULL THEN v_limit := 60; END IF;

    SELECT COUNT(*) INTO v_recent
    FROM public.catalogue_contributions cc
    WHERE cc.store_id = v_store
      AND cc.last_seen_at > NOW() - INTERVAL '1 hour';
    IF v_recent >= v_limit THEN
        RAISE EXCEPTION 'Contribution rate limit exceeded. Please try again later.'
            USING ERRCODE = '53400';
    END IF;

    -- Regional consent gate: when withheld, NO geographic metadata is written.
    SELECT COALESCE(s.catalogue_regional_consent, TRUE) INTO v_regional_consent
    FROM public.stores s WHERE s.id = v_store;

    IF v_regional_consent IS TRUE THEN
        SELECT s.country, s.country_code, s.state, s.state_code, s.district, s.city, s.pincode
          INTO v_country, v_country_code, v_state, v_state_code, v_district, v_city, v_pincode
        FROM public.stores s WHERE s.id = v_store;
    END IF;

    INSERT INTO public.catalogue_contributions (
        catalogue_product_id, store_id, country, country_code, state, state_code,
        district, city, pincode, contribution_count, first_seen_at, last_seen_at
    ) VALUES (
        v_cp_id, v_store, v_country, v_country_code, v_state, v_state_code,
        v_district, v_city, v_pincode, 1, NOW(), NOW()
    )
    ON CONFLICT (catalogue_product_id, store_id) DO UPDATE
        SET contribution_count = public.catalogue_contributions.contribution_count + 1,
            country      = COALESCE(EXCLUDED.country,      public.catalogue_contributions.country),
            country_code = COALESCE(EXCLUDED.country_code, public.catalogue_contributions.country_code),
            state        = COALESCE(EXCLUDED.state,        public.catalogue_contributions.state),
            state_code   = COALESCE(EXCLUDED.state_code,   public.catalogue_contributions.state_code),
            district     = COALESCE(EXCLUDED.district,     public.catalogue_contributions.district),
            city         = COALESCE(EXCLUDED.city,         public.catalogue_contributions.city),
            pincode      = COALESCE(EXCLUDED.pincode,      public.catalogue_contributions.pincode),
            last_seen_at = NOW();

    -- Enrich missing shared metadata (NEVER overwrite approved values)
    UPDATE public.catalogue_products cp
       SET unit         = COALESCE(cp.unit,         NULLIF(TRIM(p_unit), '')),
           pack_size    = COALESCE(cp.pack_size,    NULLIF(TRIM(p_pack_size), '')),
           subcategory  = COALESCE(cp.subcategory,  NULLIF(TRIM(p_subcategory), '')),
           barcode_type = COALESCE(cp.barcode_type, NULLIF(TRIM(p_barcode_type), '')),
           updated_at   = NOW()
     WHERE cp.id = v_cp_id
       AND (cp.unit IS NULL OR cp.pack_size IS NULL OR cp.subcategory IS NULL OR cp.barcode_type IS NULL);

    -- Conflict detection: caller's local product name vs approved catalogue name
    IF v_barcode IS NOT NULL THEN
        SELECT p.name INTO v_local_name
        FROM public.products p
        WHERE p.store_id = v_store AND p.barcode = v_barcode
        LIMIT 1;

        IF v_local_name IS NOT NULL
           AND lower(TRIM(v_local_name)) <> lower(TRIM(COALESCE(v_catalog_name, v_local_name)))
           AND NOT EXISTS (
               SELECT 1 FROM public.catalogue_conflicts c
               WHERE c.barcode_value = v_barcode
                 AND c.reported_by_store = v_store
                 AND c.status = 'pending'
           ) THEN
            INSERT INTO public.catalogue_conflicts (
                catalogue_product_id, barcode_value, conflicting_product_name,
                existing_product_name, reported_by_store, submitted_by
            ) VALUES (
                v_cp_id, v_barcode, v_local_name, v_catalog_name, v_store, auth.uid()
            );
        END IF;
    END IF;

    SELECT COUNT(DISTINCT store_id) INTO v_count
    FROM public.catalogue_contributions WHERE catalogue_product_id = v_cp_id;

    RETURN jsonb_build_object(
        'recorded',             TRUE,
        'catalogue_product_id', v_cp_id,
        'barcode',              v_barcode,
        'region_scope',         CASE WHEN v_regional_consent IS TRUE THEN 'same_state' ELSE 'consent_withheld' END,
        'regional_shared',      (v_regional_consent IS TRUE),
        'contribution_count',   COALESCE(v_count, 1),
        'country',              v_country,
        'state',                v_state,
        'district',             v_district,
        'city',                 v_city,
        'verification_status',  v_status
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. STATE-WISE SEARCH — own store(1) + SAME-STATE catalogue(2) ONLY.
--     No city/country/global fallback. District/city only tune display order
--     WITHIN the authorized state; they never grant access.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_search_global_products_v2(
    p_query    TEXT,
    p_store_id UUID DEFAULT NULL,
    p_limit    INT  DEFAULT 30,
    p_offset   INT  DEFAULT 0
)
RETURNS TABLE (
    product_id UUID, product_name TEXT, barcode TEXT, brand TEXT, category TEXT,
    unit TEXT, purchase_price NUMERIC, selling_price NUMERIC, stock_quantity NUMERIC,
    min_stock_alert NUMERIC, shelf_life_days INTEGER, image_url TEXT,
    is_active BOOLEAN, created_at TIMESTAMPTZ, source TEXT,
    region_scope TEXT, match_rank INTEGER, contribution_count INTEGER,
    contribution_country TEXT, contribution_state TEXT, contribution_city TEXT
) AS $$
DECLARE
    v_store        UUID;
    v_q            TEXT;
    v_like         TEXT;
    v_city         TEXT;
    v_district     TEXT;
    v_country_name TEXT;
    v_state_name   TEXT;
    v_state_code   TEXT;
    v_country_code TEXT;
    v_limit        INT := GREATEST(COALESCE(p_limit, 30), 1);
    v_offset       INT := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
    v_store := public.fn_resolve_authorized_store(p_store_id);

    v_q := TRIM(p_query);
    IF v_q IS NULL OR LENGTH(v_q) < 2 THEN
        RETURN;
    END IF;
    v_like := '%' || v_q || '%';

    SELECT s.city, s.district, s.country, s.state, s.state_code,
           COALESCE(NULLIF(UPPER(TRIM(s.country_code)), ''), 'IN')
      INTO v_city, v_district, v_country_name, v_state_name, v_state_code, v_country_code
    FROM public.stores s
    WHERE s.id = v_store;

    -- PRIORITY 1: own (authorized) store products — full pricing & stock
    RETURN QUERY
    SELECT p.id, p.name::TEXT, p.barcode::TEXT, p.brand::TEXT, p.category::TEXT, p.unit::TEXT,
           p.purchase_price, p.selling_price, p.stock_quantity, p.min_stock_alert,
           p.shelf_life_days, p.image_url::TEXT, p.is_active, p.created_at, 'own_store'::TEXT,
           'own_store'::TEXT, 1, 1,
           NULL::TEXT, NULL::TEXT, NULL::TEXT
    FROM public.products p
    WHERE p.store_id = v_store
      AND (p.name ILIKE v_like OR p.brand ILIKE v_like OR p.barcode ILIKE v_like)
    ORDER BY (p.stock_quantity > 0) DESC, p.name
    LIMIT v_limit OFFSET v_offset;

    -- PRIORITY 2: SAME-STATE approved catalogue ONLY.
    IF v_state_code IS NOT NULL THEN
        RETURN QUERY
        SELECT cp.id, cp.product_name::TEXT, cp.manufacturer_gtin::TEXT, cp.brand::TEXT, cp.category::TEXT,
               COALESCE(cp.unit, 'Piece')::TEXT, NULL::NUMERIC, NULL::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
               cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue'::TEXT,
               (CASE
                    WHEN v_city IS NOT NULL AND EXISTS (
                            SELECT 1 FROM public.catalogue_contributions cc
                            WHERE cc.catalogue_product_id = cp.id
                              AND cc.state_code = v_state_code
                              AND lower(cc.city) = lower(v_city)) THEN 'same_city'
                    WHEN v_district IS NOT NULL AND EXISTS (
                            SELECT 1 FROM public.catalogue_contributions cc
                            WHERE cc.catalogue_product_id = cp.id
                              AND cc.state_code = v_state_code
                              AND lower(cc.district) = lower(v_district)) THEN 'same_district'
                    ELSE 'same_state'
                END)::TEXT,
               2,
               (SELECT COUNT(DISTINCT cc.store_id)::INTEGER
                  FROM public.catalogue_contributions cc
                 WHERE cc.catalogue_product_id = cp.id AND cc.state_code = v_state_code),
               v_country_name::TEXT, v_state_name::TEXT, rep.city::TEXT
        FROM public.catalogue_products cp
        JOIN public.catalogue_state_products csp
          ON csp.catalogue_product_id = cp.id
         AND csp.country_code = v_country_code
         AND csp.state_code   = v_state_code
         AND csp.status = 'approved'
         AND csp.is_active = TRUE
        LEFT JOIN LATERAL (
            SELECT cc.city
            FROM public.catalogue_contributions cc
            WHERE cc.catalogue_product_id = cp.id
              AND cc.state_code = v_state_code
            ORDER BY (CASE WHEN v_city IS NOT NULL AND lower(cc.city) = lower(v_city) THEN 0 ELSE 1 END),
                     cc.last_seen_at DESC
            LIMIT 1
        ) rep ON TRUE
        WHERE cp.verification_status = 'approved'
          AND (cp.product_name ILIKE v_like OR cp.brand ILIKE v_like OR cp.manufacturer_gtin ILIKE v_like)
          AND NOT EXISTS (
              SELECT 1 FROM public.products p2
              WHERE p2.store_id = v_store
                AND p2.barcode = cp.manufacturer_gtin
          )
        ORDER BY
            (CASE
                WHEN v_city IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND cc.state_code = v_state_code
                          AND lower(cc.city) = lower(v_city)) THEN 0
                WHEN v_district IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND cc.state_code = v_state_code
                          AND lower(cc.district) = lower(v_district)) THEN 1
                ELSE 2
             END),
            cp.product_name
        LIMIT v_limit OFFSET v_offset;
    END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 11. EXACT BARCODE LOOKUP — own store first, then SAME-STATE catalogue only.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_lookup_global_product(
    p_barcode TEXT,
    p_store_id UUID DEFAULT NULL
)
RETURNS TABLE (
    product_id UUID, product_name TEXT, barcode TEXT, brand TEXT, category TEXT,
    unit TEXT, purchase_price NUMERIC, selling_price NUMERIC, stock_quantity NUMERIC,
    min_stock_alert NUMERIC, shelf_life_days INTEGER, image_url TEXT,
    is_active BOOLEAN, created_at TIMESTAMPTZ, source TEXT
) AS $$
DECLARE
    v_store    UUID;
    v_barcodes TEXT[];
    v_cc       TEXT;
    v_sc       TEXT;
BEGIN
    v_store := public.fn_resolve_authorized_store(p_store_id);

    v_barcodes := ARRAY[
        TRIM(p_barcode),
        '0' || TRIM(p_barcode),
        '00' || TRIM(p_barcode),
        LTRIM(TRIM(p_barcode), '0')
    ];

    SELECT COALESCE(NULLIF(UPPER(TRIM(s.country_code)), ''), 'IN'), NULLIF(TRIM(s.state_code), '')
      INTO v_cc, v_sc
    FROM public.stores s WHERE s.id = v_store;

    -- PRIORITY 1: authorized store product_barcodes
    RETURN QUERY
    SELECT p.id, p.name::TEXT, pb.barcode::TEXT, p.brand::TEXT, p.category::TEXT, p.unit::TEXT,
           p.purchase_price, p.selling_price, p.stock_quantity, p.min_stock_alert,
           p.shelf_life_days, p.image_url::TEXT, p.is_active, p.created_at, 'product_barcodes'::TEXT
    FROM public.product_barcodes pb
    JOIN public.products p ON p.id = pb.product_id
    WHERE pb.barcode = ANY(v_barcodes)
      AND p.store_id = v_store
    LIMIT 1;
    IF FOUND THEN RETURN; END IF;

    -- PRIORITY 2: authorized store products
    RETURN QUERY
    SELECT p.id, p.name::TEXT, p.barcode::TEXT, p.brand::TEXT, p.category::TEXT, p.unit::TEXT,
           p.purchase_price, p.selling_price, p.stock_quantity, p.min_stock_alert,
           p.shelf_life_days, p.image_url::TEXT, p.is_active, p.created_at, 'products'::TEXT
    FROM public.products p
    WHERE p.barcode = ANY(v_barcodes)
      AND p.store_id = v_store
    LIMIT 1;
    IF FOUND THEN RETURN; END IF;

    -- PRIORITY 3+4: SAME-STATE approved catalogue only (no cross-state fallback).
    IF v_sc IS NOT NULL THEN
        RETURN QUERY
        SELECT cp.id, cp.product_name::TEXT, cpb.barcode_value::TEXT, cp.brand::TEXT, cp.category::TEXT,
               'Piece'::TEXT, NULL::NUMERIC, NULL::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
               cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue_barcode'::TEXT
        FROM public.catalogue_product_barcodes cpb
        JOIN public.catalogue_products cp ON cp.id = cpb.catalogue_product_id
        JOIN public.catalogue_state_products csp ON csp.catalogue_product_id = cp.id
        WHERE cpb.barcode_value = ANY(v_barcodes)
          AND cp.verification_status = 'approved'
          AND csp.status = 'approved' AND csp.is_active = TRUE
          AND csp.country_code = v_cc AND csp.state_code = v_sc
        LIMIT 1;
        IF FOUND THEN RETURN; END IF;

        RETURN QUERY
        SELECT cp.id, cp.product_name::TEXT, cp.manufacturer_gtin::TEXT, cp.brand::TEXT, cp.category::TEXT,
               'Piece'::TEXT, NULL::NUMERIC, NULL::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
               cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue'::TEXT
        FROM public.catalogue_products cp
        JOIN public.catalogue_state_products csp ON csp.catalogue_product_id = cp.id
        WHERE cp.manufacturer_gtin = ANY(v_barcodes)
          AND cp.verification_status = 'approved'
          AND csp.status = 'approved' AND csp.is_active = TRUE
          AND csp.country_code = v_cc AND csp.state_code = v_sc
        LIMIT 1;
    END IF;

    RETURN;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 12. TEXT SEARCH (Phase 104 v1) — re-scoped to same-state (kept for callers).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_search_global_products(
    p_query TEXT,
    p_store_id UUID DEFAULT NULL,
    p_limit INT DEFAULT 30
)
RETURNS TABLE (
    product_id UUID, product_name TEXT, barcode TEXT, brand TEXT, category TEXT,
    unit TEXT, purchase_price NUMERIC, selling_price NUMERIC, stock_quantity NUMERIC,
    min_stock_alert NUMERIC, shelf_life_days INTEGER, image_url TEXT,
    is_active BOOLEAN, created_at TIMESTAMPTZ, source TEXT
) AS $$
DECLARE
    v_store UUID;
    v_q     TEXT;
    v_like  TEXT;
    v_cc    TEXT;
    v_sc    TEXT;
BEGIN
    v_store := public.fn_resolve_authorized_store(p_store_id);

    v_q := TRIM(p_query);
    IF v_q IS NULL OR LENGTH(v_q) < 2 THEN
        RETURN;
    END IF;
    v_like := '%' || v_q || '%';

    SELECT COALESCE(NULLIF(UPPER(TRIM(s.country_code)), ''), 'IN'), NULLIF(TRIM(s.state_code), '')
      INTO v_cc, v_sc
    FROM public.stores s WHERE s.id = v_store;

    -- PRIORITY 1: own store products
    RETURN QUERY
    SELECT p.id, p.name::TEXT, p.barcode::TEXT, p.brand::TEXT, p.category::TEXT, p.unit::TEXT,
           p.purchase_price, p.selling_price, p.stock_quantity, p.min_stock_alert,
           p.shelf_life_days, p.image_url::TEXT, p.is_active, p.created_at, 'own_store'::TEXT
    FROM public.products p
    WHERE p.store_id = v_store
      AND (p.name ILIKE v_like OR p.brand ILIKE v_like OR p.barcode ILIKE v_like)
    ORDER BY (p.stock_quantity > 0) DESC, p.name
    LIMIT GREATEST(p_limit, 1);

    -- PRIORITY 2: SAME-STATE approved catalogue only
    IF v_sc IS NOT NULL THEN
        RETURN QUERY
        SELECT cp.id, cp.product_name::TEXT, cp.manufacturer_gtin::TEXT, cp.brand::TEXT, cp.category::TEXT,
               COALESCE(cp.unit, 'Piece')::TEXT, NULL::NUMERIC, NULL::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
               cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue'::TEXT
        FROM public.catalogue_products cp
        JOIN public.catalogue_state_products csp
          ON csp.catalogue_product_id = cp.id
         AND csp.country_code = v_cc
         AND csp.state_code   = v_sc
         AND csp.status = 'approved'
         AND csp.is_active = TRUE
        WHERE cp.verification_status = 'approved'
          AND (cp.product_name ILIKE v_like OR cp.brand ILIKE v_like OR cp.manufacturer_gtin ILIKE v_like)
          AND NOT EXISTS (
              SELECT 1 FROM public.products p2
              WHERE p2.store_id = v_store
                AND p2.barcode = cp.manufacturer_gtin
          )
        ORDER BY cp.product_name
        LIMIT GREATEST(p_limit, 1);
    END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 13. ADOPT RPC — only products approved in the caller's OWN state catalogue.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_adopt_catalogue_product_into_store(
    p_catalogue_product_id UUID    DEFAULT NULL,
    p_barcode              TEXT    DEFAULT NULL,
    p_selling_price        NUMERIC DEFAULT NULL,
    p_purchase_price       NUMERIC DEFAULT NULL,
    p_initial_qty          NUMERIC DEFAULT 0,
    p_unit                 TEXT    DEFAULT NULL,
    p_name                 TEXT    DEFAULT NULL,
    p_category             TEXT    DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store    UUID;
    v_barcode  TEXT;
    v_cp_id    UUID;
    v_name     TEXT;
    v_brand    TEXT;
    v_category TEXT;
    v_unit     TEXT;
    v_image    TEXT;
    v_existing UUID;
    v_new_id   UUID;
    v_cc       TEXT;
    v_sc       TEXT;
BEGIN
    v_store := public.fn_resolve_authorized_store(NULL);

    v_barcode := NULLIF(TRIM(p_barcode), '');

    IF p_catalogue_product_id IS NOT NULL THEN
        SELECT cp.id, cp.product_name, cp.brand, cp.category, cp.image_url
        INTO   v_cp_id, v_name, v_brand, v_category, v_image
        FROM   public.catalogue_products cp
        WHERE  cp.id = p_catalogue_product_id
          AND  cp.verification_status = 'approved'
        LIMIT 1;
    END IF;

    IF v_cp_id IS NULL AND v_barcode IS NOT NULL THEN
        SELECT cp.id, cp.product_name, cp.brand, cp.category, cp.image_url
        INTO   v_cp_id, v_name, v_brand, v_category, v_image
        FROM   public.catalogue_product_barcodes cpb
        JOIN   public.catalogue_products cp ON cp.id = cpb.catalogue_product_id
        WHERE  cpb.barcode_value = v_barcode
          AND  cp.verification_status = 'approved'
        LIMIT 1;
    END IF;

    -- STATE BOUNDARY: the product must be approved in the caller's own state.
    SELECT sc.country_code, sc.state_code INTO v_cc, v_sc
    FROM public.fn_store_state_scope(v_store) sc;

    IF v_cp_id IS NULL OR v_sc IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.catalogue_state_products csp
        WHERE csp.catalogue_product_id = v_cp_id
          AND csp.country_code = v_cc
          AND csp.state_code   = v_sc
          AND csp.status = 'approved'
          AND csp.is_active = TRUE
    ) THEN
        -- Generic error: never reveals whether the product exists elsewhere.
        RAISE EXCEPTION 'Catalogue product not available in your state catalogue'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_barcode IS NULL THEN
        SELECT cpb.barcode_value INTO v_barcode
        FROM public.catalogue_product_barcodes cpb
        WHERE cpb.catalogue_product_id = v_cp_id
        ORDER BY cpb.is_primary DESC, cpb.created_at
        LIMIT 1;

        IF v_barcode IS NULL THEN
            SELECT cp.manufacturer_gtin INTO v_barcode
            FROM public.catalogue_products cp WHERE cp.id = v_cp_id;
        END IF;
    END IF;

    v_name     := COALESCE(NULLIF(TRIM(p_name), ''), v_name);
    v_category := COALESCE(NULLIF(TRIM(p_category), ''), v_category, 'Bakery & Extras');
    v_unit     := COALESCE(NULLIF(TRIM(p_unit), ''), 'Piece');

    IF v_name IS NULL THEN
        RAISE EXCEPTION 'Catalogue product name is missing; cannot adopt into inventory'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_barcode IS NOT NULL THEN
        SELECT p.id INTO v_existing
        FROM public.products p
        WHERE p.store_id = v_store AND p.barcode = v_barcode
        LIMIT 1;

        IF v_existing IS NULL THEN
            SELECT pb.product_id INTO v_existing
            FROM public.product_barcodes pb
            WHERE pb.store_id = v_store AND pb.barcode = v_barcode
            LIMIT 1;
        END IF;
    END IF;

    IF v_existing IS NULL THEN
        SELECT p.id INTO v_existing
        FROM public.products p
        WHERE p.store_id = v_store AND p.catalogue_product_id = v_cp_id
        LIMIT 1;
    END IF;

    IF v_existing IS NOT NULL THEN
        RETURN jsonb_build_object(
            'product_id',           v_existing,
            'created',              FALSE,
            'barcode',              v_barcode,
            'catalogue_product_id', v_cp_id
        );
    END IF;

    INSERT INTO public.products (
        store_id, name, brand, category, unit, purchase_price, selling_price,
        stock_quantity, min_stock_alert, shelf_life_days, has_expiry, barcode,
        image_url, is_active, catalogue_product_id
    ) VALUES (
        v_store, v_name, v_brand, v_category, v_unit,
        COALESCE(p_purchase_price, 0), COALESCE(p_selling_price, 0),
        COALESCE(p_initial_qty, 0), 5, 7, TRUE, v_barcode,
        v_image, TRUE, v_cp_id
    )
    RETURNING id INTO v_new_id;

    RETURN jsonb_build_object(
        'product_id',           v_new_id,
        'created',              TRUE,
        'barcode',              v_barcode,
        'catalogue_product_id', v_cp_id,
        'product_name',         v_name
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 14. CONSENT — explicitly record the NEW Phase 110 state-sharing consent.
--     This is the ONLY way a store opts into state-catalogue publishing; the
--     previous global consent is never auto-converted.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_set_state_share_consent(
    p_enabled BOOLEAN,
    p_version TEXT DEFAULT 'phase110-state-v1'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store UUID := public.fn_resolve_authorized_store(NULL);
    v_ver   TEXT := COALESCE(NULLIF(TRIM(p_version), ''), 'phase110-state-v1');
BEGIN
    UPDATE public.stores
       SET catalogue_state_share_consent    = COALESCE(p_enabled, FALSE),
           catalogue_state_share_consent_at = NOW(),
           catalogue_consent_version        = v_ver
     WHERE id = v_store;

    RETURN jsonb_build_object(
        'store_id',            v_store,
        'state_share_consent', COALESCE(p_enabled, FALSE),
        'consent_version',     v_ver
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 15. UI SUMMARY — active business state + state catalogue size (no leakage)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_state_catalogue_summary()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store UUID := public.fn_resolve_authorized_store(NULL);
    v_cc    TEXT;
    v_sc    TEXT;
    v_name  TEXT;
    v_count INT := 0;
BEGIN
    SELECT sc.country_code, sc.state_code, sc.state_name
      INTO v_cc, v_sc, v_name
    FROM public.fn_store_state_scope(v_store) sc;

    IF v_sc IS NOT NULL THEN
        SELECT COUNT(DISTINCT csp.catalogue_product_id) INTO v_count
        FROM public.catalogue_state_products csp
        WHERE csp.country_code = v_cc
          AND csp.state_code   = v_sc
          AND csp.status = 'approved'
          AND csp.is_active = TRUE;
    END IF;

    RETURN jsonb_build_object(
        'country_code',             v_cc,
        'state_code',               v_sc,
        'state_name',               v_name,
        'state_configured',         (v_sc IS NOT NULL),
        'catalogue_product_count',  COALESCE(v_count, 0),
        'consent_enabled',          COALESCE((SELECT s.catalogue_state_share_consent FROM public.stores s WHERE s.id = v_store), FALSE)
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 16. BUSINESS STATE CHANGE (Section 10) — validated + audited.
--     Historical products are NEVER auto-published into the new state and the
--     private inventory is untouched.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_update_business_state(
    p_country_code TEXT,
    p_state_code   TEXT,
    p_reason       TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store  UUID := public.fn_resolve_authorized_store(NULL);
    v_cc     TEXT := COALESCE(NULLIF(UPPER(TRIM(p_country_code)), ''), 'IN');
    v_sc     TEXT := UPPER(TRIM(COALESCE(p_state_code, '')));
    v_name   TEXT;
    v_old_cc TEXT;
    v_old_sc TEXT;
BEGIN
    IF NOT public.is_store_owner(v_store) THEN
        RAISE EXCEPTION 'Only the business owner may change the registered state'
            USING ERRCODE = '42501';
    END IF;

    IF v_sc = '' THEN
        RAISE EXCEPTION 'state_code is required' USING ERRCODE = '22023';
    END IF;

    SELECT cs.state_name INTO v_name
    FROM public.catalogue_states cs
    WHERE cs.country_code = v_cc AND cs.state_code = v_sc;

    IF v_name IS NULL THEN
        RAISE EXCEPTION 'Unknown state % for country %', v_sc, v_cc USING ERRCODE = '22023';
    END IF;

    SELECT s.country_code, s.state_code INTO v_old_cc, v_old_sc
    FROM public.stores s WHERE s.id = v_store;

    IF v_old_cc = v_cc AND v_old_sc = v_sc THEN
        RETURN jsonb_build_object('changed', FALSE, 'country_code', v_cc, 'state_code', v_sc, 'state_name', v_name);
    END IF;

    UPDATE public.stores
       SET country_code = v_cc,
           state_code   = v_sc,
           state        = v_name
     WHERE id = v_store;

    INSERT INTO public.catalogue_state_audit (
        store_id, old_country_code, old_state_code, new_country_code, new_state_code, changed_by, reason
    ) VALUES (
        v_store, v_old_cc, v_old_sc, v_cc, v_sc, auth.uid(), NULLIF(TRIM(p_reason), '')
    );

    RETURN jsonb_build_object(
        'changed',                    TRUE,
        'old_state_code',             v_old_sc,
        'country_code',               v_cc,
        'state_code',                 v_sc,
        'state_name',                 v_name,
        'historical_auto_published',  FALSE
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 17. SUPER ADMIN — state-wise catalogue analytics / moderation / imports
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_catalogue_admin_state_stats()
RETURNS TABLE (
    country_code TEXT, state_code TEXT, state_name TEXT,
    catalogue_products BIGINT, contributions BIGINT, stores BIGINT, pending BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Super admin privileges required' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT m.country_code::TEXT, m.state_code::TEXT,
           COALESCE(cs.state_name, m.state_code)::TEXT,
           m.catalogue_products, COALESCE(ct.contributions, 0)::BIGINT,
           COALESCE(ct.stores, 0)::BIGINT, m.pending
    FROM (
        SELECT country_code, state_code,
               COUNT(DISTINCT catalogue_product_id)::BIGINT AS catalogue_products,
               COUNT(DISTINCT CASE WHEN status = 'pending' THEN catalogue_product_id END)::BIGINT AS pending
        FROM public.catalogue_state_products
        GROUP BY country_code, state_code
    ) m
    LEFT JOIN (
        SELECT country_code, state_code,
               COUNT(*)::BIGINT AS contributions,
               COUNT(DISTINCT store_id)::BIGINT AS stores
        FROM public.catalogue_contributions
        GROUP BY country_code, state_code
    ) ct ON ct.country_code = m.country_code AND ct.state_code = m.state_code
    LEFT JOIN public.catalogue_states cs
           ON cs.country_code = m.country_code AND cs.state_code = m.state_code
    ORDER BY m.catalogue_products DESC, m.state_code;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_catalogue_admin_unassigned_products(p_limit INT DEFAULT 100)
RETURNS TABLE (
    catalogue_product_id UUID, product_name TEXT, brand TEXT,
    manufacturer_gtin TEXT, verification_status TEXT, created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Super admin privileges required' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT cp.id, cp.product_name::TEXT, cp.brand::TEXT, cp.manufacturer_gtin::TEXT,
           cp.verification_status::TEXT, cp.created_at
    FROM public.catalogue_products cp
    WHERE NOT EXISTS (
        SELECT 1 FROM public.catalogue_state_products csp
        WHERE csp.catalogue_product_id = cp.id
    )
    ORDER BY cp.created_at DESC
    LIMIT GREATEST(COALESCE(p_limit, 100), 1);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_catalogue_admin_assign_state_product(
    p_catalogue_product_id UUID,
    p_country_code         TEXT,
    p_state_code           TEXT,
    p_status               TEXT DEFAULT 'approved'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cc   TEXT := COALESCE(NULLIF(UPPER(TRIM(p_country_code)), ''), 'IN');
    v_sc   TEXT := UPPER(TRIM(COALESCE(p_state_code, '')));
    v_st   TEXT := CASE WHEN p_status IN ('approved', 'pending', 'rejected') THEN p_status ELSE 'approved' END;
    v_id   UUID;
BEGIN
    IF NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Super admin privileges required' USING ERRCODE = '42501';
    END IF;

    IF v_sc = '' THEN
        RAISE EXCEPTION 'state_code is required' USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.catalogue_states cs WHERE cs.country_code = v_cc AND cs.state_code = v_sc) THEN
        RAISE EXCEPTION 'Unknown state % for country %', v_sc, v_cc USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.catalogue_products cp WHERE cp.id = p_catalogue_product_id) THEN
        RAISE EXCEPTION 'Catalogue product not found' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.catalogue_state_products (
        catalogue_product_id, country_code, state_code, status, source, approved_at, approved_by
    ) VALUES (
        p_catalogue_product_id, v_cc, v_sc, v_st, 'admin_import',
        CASE WHEN v_st = 'approved' THEN NOW() ELSE NULL END, auth.uid()
    )
    ON CONFLICT (country_code, state_code, catalogue_product_id) DO UPDATE
        SET status      = EXCLUDED.status,
            approved_at = COALESCE(EXCLUDED.approved_at, public.catalogue_state_products.approved_at),
            approved_by = auth.uid(),
            updated_at  = NOW()
    RETURNING id INTO v_id;

    RETURN jsonb_build_object(
        'mapping_id', v_id, 'country_code', v_cc, 'state_code', v_sc, 'status', v_st
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_catalogue_admin_import_state_products(
    p_country_code         TEXT,
    p_state_code           TEXT,
    p_catalogue_product_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cc    TEXT := COALESCE(NULLIF(UPPER(TRIM(p_country_code)), ''), 'IN');
    v_sc    TEXT := UPPER(TRIM(COALESCE(p_state_code, '')));
    v_count INT := 0;
BEGIN
    IF NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Super admin privileges required' USING ERRCODE = '42501';
    END IF;

    IF v_sc = '' THEN
        RAISE EXCEPTION 'state_code is required' USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.catalogue_states cs WHERE cs.country_code = v_cc AND cs.state_code = v_sc) THEN
        RAISE EXCEPTION 'Unknown state % for country %', v_sc, v_cc USING ERRCODE = '22023';
    END IF;

    IF p_catalogue_product_ids IS NULL OR array_length(p_catalogue_product_ids, 1) IS NULL THEN
        RETURN jsonb_build_object('imported', 0, 'country_code', v_cc, 'state_code', v_sc);
    END IF;

    INSERT INTO public.catalogue_state_products (
        catalogue_product_id, country_code, state_code, status, source, approved_at, approved_by
    )
    SELECT cp.id, v_cc, v_sc, 'approved', 'admin_bulk_import', NOW(), auth.uid()
    FROM public.catalogue_products cp
    WHERE cp.id = ANY(p_catalogue_product_ids)
    ON CONFLICT (country_code, state_code, catalogue_product_id) DO NOTHING;

    GET DIAGNOSTICS v_count = ROW_COUNT;

    RETURN jsonb_build_object('imported', v_count, 'country_code', v_cc, 'state_code', v_sc);
END;
$$;

-- ----------------------------------------------------------------------------
-- 18. LEGACY STATE MAPPINGS — ONLY from RELIABLE existing records.
--     Products without reliable state attribution stay UNASSIGNED.
-- ----------------------------------------------------------------------------
-- 18a. From historical contributions (regional consent already recorded)
INSERT INTO public.catalogue_state_products (
    catalogue_product_id, country_code, state_code, status, source, approved_at, contribution_count
)
SELECT DISTINCT
       cc.catalogue_product_id,
       COALESCE(NULLIF(UPPER(TRIM(cc.country_code)), ''), 'IN'),
       cc.state_code,
       CASE WHEN cp.verification_status = 'approved' THEN 'approved' ELSE 'pending' END,
       'legacy_contribution',
       CASE WHEN cp.verification_status = 'approved' THEN NOW() ELSE NULL END,
       1
FROM public.catalogue_contributions cc
JOIN public.catalogue_products cp ON cp.id = cc.catalogue_product_id
JOIN public.catalogue_states cs
     ON cs.country_code = COALESCE(NULLIF(UPPER(TRIM(cc.country_code)), ''), 'IN')
    AND cs.state_code   = cc.state_code
WHERE cc.state_code IS NOT NULL
  AND cc.state_code <> ''
ON CONFLICT (country_code, state_code, catalogue_product_id) DO NOTHING;

-- 18b. From inventory already linked to a catalogue product, where the owning
--      store has a RELIABLE canonical state.
INSERT INTO public.catalogue_state_products (
    catalogue_product_id, country_code, state_code, status, source, approved_at, contribution_count
)
SELECT DISTINCT
       p.catalogue_product_id,
       COALESCE(NULLIF(UPPER(TRIM(s.country_code)), ''), 'IN'),
       s.state_code,
       CASE WHEN cp.verification_status = 'approved' THEN 'approved' ELSE 'pending' END,
       'legacy_inventory',
       CASE WHEN cp.verification_status = 'approved' THEN NOW() ELSE NULL END,
       1
FROM public.products p
JOIN public.stores s              ON s.id = p.store_id
JOIN public.catalogue_products cp ON cp.id = p.catalogue_product_id
JOIN public.catalogue_states cs
     ON cs.country_code = COALESCE(NULLIF(UPPER(TRIM(s.country_code)), ''), 'IN')
    AND cs.state_code   = s.state_code
WHERE p.catalogue_product_id IS NOT NULL
  AND s.state_code IS NOT NULL
ON CONFLICT (country_code, state_code, catalogue_product_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 19. CONFIG DEFAULTS (state sharing + admin import switch)
-- ----------------------------------------------------------------------------
INSERT INTO public.catalogue_config (key, value)
VALUES ('state_catalogue_enabled', 'true'::jsonb)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.catalogue_config (key, value)
VALUES ('state_share_requires_consent', 'true'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 20. PERMISSIONS — authenticated ONLY (revoke PUBLIC / anon)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_resolve_state_code(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_caller_country_code() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_caller_state_code() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_store_state_scope(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_is_product_in_caller_state_catalogue(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_publish_product_to_catalogue(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_record_catalogue_contribution(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_search_global_products_v2(TEXT, UUID, INT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_lookup_global_product(TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_search_global_products(TEXT, UUID, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_adopt_catalogue_product_into_store(UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_set_state_share_consent(BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_state_catalogue_summary() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_update_business_state(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_catalogue_admin_state_stats() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_catalogue_admin_unassigned_products(INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_catalogue_admin_assign_state_product(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_catalogue_admin_import_state_products(TEXT, TEXT, UUID[]) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_resolve_state_code(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_caller_country_code() TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_caller_state_code() TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_store_state_scope(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_is_product_in_caller_state_catalogue(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_publish_product_to_catalogue(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_record_catalogue_contribution(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_search_global_products_v2(TEXT, UUID, INT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_lookup_global_product(TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_search_global_products(TEXT, UUID, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_adopt_catalogue_product_into_store(UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_set_state_share_consent(BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_state_catalogue_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_update_business_state(TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_catalogue_admin_state_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_catalogue_admin_unassigned_products(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_catalogue_admin_assign_state_product(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_catalogue_admin_import_state_products(TEXT, TEXT, UUID[]) TO authenticated;

GRANT SELECT ON public.catalogue_states TO anon, authenticated;

COMMIT;

-- ============================================================================
-- POST-EXECUTION VERIFICATION (run manually; do NOT auto-execute)
-- ============================================================================
-- See docs/retail-v1/PHASE_110_STATE_WISE_CATALOGUE_RUNBOOK.md for the full suite.
--
-- 1. New objects:
--    SELECT to_regclass('public.catalogue_states'),
--           to_regclass('public.catalogue_state_products'),
--           to_regclass('public.catalogue_state_audit');
--
-- 2. Canonical state codes resolved for existing stores:
--    SELECT state, state_code, country_code, COUNT(*) FROM public.stores
--     GROUP BY 1,2,3 ORDER BY 4 DESC;
--
-- 3. State-wise catalogue availability:
--    SELECT csp.country_code, csp.state_code, COUNT(DISTINCT csp.catalogue_product_id)
--      FROM public.catalogue_state_products csp GROUP BY 1,2 ORDER BY 3 DESC;
--
-- 4. Products still UNASSIGNED (no state mapping) — must NOT be auto-assigned:
--    SELECT COUNT(*) FROM public.catalogue_products cp
--     WHERE NOT EXISTS (SELECT 1 FROM public.catalogue_state_products csp
--                        WHERE csp.catalogue_product_id = cp.id);
--
-- 5. State isolation (as an authenticated Maharashtra user; Gujarat product
--    contributed only in Gujarat must NOT appear):
--    SELECT * FROM public.fn_lookup_global_product('8901234567890');
--    SELECT * FROM public.fn_search_global_products_v2('milk', NULL, 10, 0);
-- ============================================================================
