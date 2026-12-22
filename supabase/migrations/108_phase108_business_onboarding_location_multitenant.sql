-- ============================================================================
-- PHASE 108 — BUSINESS ONBOARDING & LOCATION-BASED MULTI-TENANT ARCHITECTURE
-- File: supabase/migrations/108_phase108_business_onboarding_location_multitenant.sql
-- ============================================================================
-- PREREQUISITE:
--   Phase 98  (multi-business onboarding: business_settings, business_categories,
--              business_branches, onboarding_drafts, fn_create_business_workspace,
--              fn_save_onboarding_draft) is applied.
--   Phase 106 (fn_publish_product_to_catalogue + catalogue_config) is applied.
--   Phase 107 (catalogue_contributions, fn_record_catalogue_contribution,
--              fn_search_global_products_v2, stores.country_code) is applied.
--
-- GOAL (additive — no existing data is dropped or reset):
--   1. Persist the new 9-step onboarding payload captured by the wizard:
--        * Step 1 Owner Information  -> profiles.full_name / phone / email /
--                                       phone_country_code / preferred_language
--        * Step 2/3 Subcategory      -> business_categories.subcategory
--        * Step 4 Location expansion -> stores.country_code / taluka /
--                                       latitude / longitude
--        * Step 5 Activation         -> stores.catalogue_enabled,
--                                       catalogue_contribution_consent,
--                                       catalogue_regional_consent,
--                                       terms_accepted_at / terms_version /
--                                       privacy_accepted_at
--      (Currency / timezone / UPI already ride inside the business_settings JSONB
--       via billing_preferences + regional_settings — no schema change needed.)
--   2. Fix the wizard hard limit: onboarding_drafts.current_step CHECK 1..7 is
--      widened to 1..9 and fn_save_onboarding_draft clamp LEAST(7,..) -> LEAST(9,..).
--   3. Consent-gate the global catalogue publishing path:
--        * product  contribution consent -> fn_publish_product_to_catalogue
--        * regional contribution consent -> fn_record_catalogue_contribution
--   4. Align location-aware search ranking to the exact product priority:
--        own store(1) > same city(2) > same district(3) > same state(4)
--        > same country(5) > global(6)
--
-- MULTI-TENANT SAFETY (unchanged guarantees):
--   * Every business keeps a UNIQUE tenant/store id. All authorization is
--     server-side (auth.uid() + business_memberships) — never client-supplied.
--   * Location + consent are read SERVER-SIDE from public.stores; the client is
--     never trusted for identity, location or consent.
--   * No private pricing / stock / owner identity / exact address is published.
--
-- SAFE / IDEMPOTENT / NON-DESTRUCTIVE:
--   ADD COLUMN IF NOT EXISTS · CREATE OR REPLACE FUNCTION · guarded DROP
--   CONSTRAINT. Only an ALTER COLUMN TYPE (widening country_code) — no data loss.
--   Existing rows keep working via NOT NULL DEFAULTs. No rows deleted.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. GUARDS — required Phase 98 / 106 / 107 objects must exist
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regclass('public.stores') IS NULL
       OR to_regclass('public.profiles') IS NULL
       OR to_regclass('public.business_settings') IS NULL
       OR to_regclass('public.business_categories') IS NULL
       OR to_regclass('public.onboarding_drafts') IS NULL THEN
        RAISE EXCEPTION
            'Phase 108 requires Phase 98 objects. Run 98_phase98_multi_business_onboarding.sql first.';
    END IF;

    IF to_regprocedure('public.fn_create_business_workspace(jsonb, text, uuid)') IS NULL
       OR to_regprocedure('public.fn_save_onboarding_draft(integer, integer[], jsonb, uuid, text)') IS NULL THEN
        RAISE EXCEPTION
            'Phase 108 requires Phase 98 RPCs fn_create_business_workspace / fn_save_onboarding_draft.';
    END IF;

    IF to_regprocedure('public.fn_publish_product_to_catalogue(text, text, text, text, text, text, text)') IS NULL THEN
        RAISE EXCEPTION
            'Phase 108 requires Phase 106 RPC fn_publish_product_to_catalogue.';
    END IF;

    IF to_regprocedure('public.fn_record_catalogue_contribution(uuid, text, text, text, text, text)') IS NULL
       OR to_regprocedure('public.fn_search_global_products_v2(text, uuid, integer, integer)') IS NULL THEN
        RAISE EXCEPTION
            'Phase 108 requires Phase 107 RPCs fn_record_catalogue_contribution / fn_search_global_products_v2.';
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. ADDITIVE COLUMNS ON public.stores (location expansion + activation consent)
-- ----------------------------------------------------------------------------
ALTER TABLE public.stores
    ADD COLUMN IF NOT EXISTS taluka VARCHAR(100),
    ADD COLUMN IF NOT EXISTS catalogue_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS catalogue_contribution_consent BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS catalogue_regional_consent BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS terms_version VARCHAR(24),
    ADD COLUMN IF NOT EXISTS privacy_accepted_at TIMESTAMPTZ;

-- The wizard captures a country DIAL code (e.g. '+91', '+971'). Phase 107 sized
-- country_code as VARCHAR(3) (ISO 'IN'). Widen both to VARCHAR(8) so dial codes
-- fit — widening only, no data loss, existing 'IN' rows stay valid.
ALTER TABLE public.stores
    ALTER COLUMN country_code TYPE VARCHAR(8);

DO $$
BEGIN
    IF to_regclass('public.catalogue_contributions') IS NOT NULL THEN
        ALTER TABLE public.catalogue_contributions
            ALTER COLUMN country_code TYPE VARCHAR(8);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_stores_catalogue_consent
    ON public.stores (catalogue_contribution_consent, catalogue_regional_consent);

-- ----------------------------------------------------------------------------
-- 2. ADDITIVE COLUMN ON public.profiles (owner preferred language)
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(8) NOT NULL DEFAULT 'en';

-- ----------------------------------------------------------------------------
-- 3. ADDITIVE COLUMNS ON public.business_categories / business_branches
-- ----------------------------------------------------------------------------
ALTER TABLE public.business_categories
    ADD COLUMN IF NOT EXISTS subcategory VARCHAR(120);

ALTER TABLE public.business_branches
    ADD COLUMN IF NOT EXISTS taluka VARCHAR(100);

-- ----------------------------------------------------------------------------
-- 4. WIDEN onboarding_drafts.current_step CHECK FROM 1..7 TO 1..9
--    (the inline column CHECK is auto-named onboarding_drafts_current_step_check)
-- ----------------------------------------------------------------------------
ALTER TABLE public.onboarding_drafts
    DROP CONSTRAINT IF EXISTS onboarding_drafts_current_step_check;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'onboarding_drafts_current_step_check'
          AND conrelid = 'public.onboarding_drafts'::regclass
    ) THEN
        ALTER TABLE public.onboarding_drafts
            ADD CONSTRAINT onboarding_drafts_current_step_check
            CHECK (current_step BETWEEN 1 AND 9);
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 5. fn_save_onboarding_draft — raise the step clamp 7 -> 9 (Phase 108)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_save_onboarding_draft(
    p_current_step INTEGER,
    p_completed_steps INTEGER[],
    p_payload JSONB,
    p_draft_id UUID DEFAULT NULL,
    p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_step INTEGER := LEAST(9, GREATEST(1, COALESCE(p_current_step, 1)));
    v_clean_key TEXT := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
    v_row public.onboarding_drafts%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.';
    END IF;

    IF p_draft_id IS NOT NULL THEN
        UPDATE public.onboarding_drafts
        SET current_step = v_step,
            completed_steps = COALESCE(p_completed_steps, '{}'::integer[]),
            payload = COALESCE(p_payload, '{}'::jsonb),
            idempotency_key = COALESCE(v_clean_key, idempotency_key),
            last_saved_at = NOW(),
            updated_at = NOW()
        WHERE id = p_draft_id AND auth_user_id = v_uid AND status = 'draft'
        RETURNING * INTO v_row;
    END IF;

    IF v_row.id IS NULL THEN
        SELECT * INTO v_row
        FROM public.onboarding_drafts
        WHERE auth_user_id = v_uid AND status = 'draft'
        ORDER BY last_saved_at DESC
        LIMIT 1;

        IF v_row.id IS NOT NULL THEN
            UPDATE public.onboarding_drafts
            SET current_step = v_step,
                completed_steps = COALESCE(p_completed_steps, '{}'::integer[]),
                payload = COALESCE(p_payload, '{}'::jsonb),
                idempotency_key = COALESCE(v_clean_key, idempotency_key),
                last_saved_at = NOW(),
                updated_at = NOW()
            WHERE id = v_row.id
            RETURNING * INTO v_row;
        ELSE
            INSERT INTO public.onboarding_drafts (
                auth_user_id, current_step, completed_steps, payload, idempotency_key, status, last_saved_at
            ) VALUES (
                v_uid, v_step, COALESCE(p_completed_steps, '{}'::integer[]), COALESCE(p_payload, '{}'::jsonb), v_clean_key, 'draft', NOW()
            )
            RETURNING * INTO v_row;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'id', v_row.id,
        'current_step', v_row.current_step,
        'completed_steps', v_row.completed_steps,
        'payload', v_row.payload,
        'idempotency_key', v_row.idempotency_key,
        'status', v_row.status,
        'last_saved_at', v_row.last_saved_at
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. fn_create_business_workspace — persist the Phase 108 payload additions
--    (owner info, location expansion, subcategory, activation consent)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_create_business_workspace(
    p_payload JSONB,
    p_idempotency_key TEXT,
    p_draft_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_catalog
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_clean_key TEXT := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
    v_existing_store public.stores%ROWTYPE;
    v_profile RECORD;
    v_name TEXT;
    v_store_code TEXT;
    v_store_id UUID;
    v_branch_id UUID;
    v_structure TEXT;
    v_plan_id TEXT;
    v_cat JSONB;
    v_counter_name TEXT;
    v_idx INTEGER := 0;
    v_gst_registered BOOLEAN;
    v_gstin TEXT;
    -- Phase 108
    v_activation JSONB;
    v_cat_enabled BOOLEAN;
    v_prod_consent BOOLEAN;
    v_regional_consent BOOLEAN;
    v_terms_accepted BOOLEAN;
    v_privacy_accepted BOOLEAN;
    v_country_code TEXT;
    v_taluka TEXT;
    v_lat NUMERIC;
    v_lon NUMERIC;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.';
    END IF;

    IF v_clean_key IS NULL THEN
        v_clean_key := 'biz_' || v_uid::text || '_' || MD5(COALESCE(p_payload->>'businessName', 'store'));
    END IF;

    -- Idempotency check: return existing business on double-click or retry
    SELECT * INTO v_existing_store
    FROM public.stores
    WHERE owner_auth_user_id = v_uid AND idempotency_key = v_clean_key
    LIMIT 1;

    IF v_existing_store.id IS NOT NULL THEN
        SELECT id INTO v_branch_id
        FROM public.business_branches
        WHERE store_id = v_existing_store.id
        ORDER BY is_default DESC, created_at ASC
        LIMIT 1;

        RETURN jsonb_build_object(
            'already_created', TRUE,
            'store_id', v_existing_store.id,
            'store_code', v_existing_store.code,
            'store_name', v_existing_store.name,
            'branch_id', v_branch_id
        );
    END IF;

    SELECT id, email, full_name, phone INTO v_profile
    FROM public.profiles
    WHERE id = v_uid OR auth_user_id = v_uid
    ORDER BY (id = v_uid) DESC
    LIMIT 1;

    IF v_profile.id IS NULL THEN
        RAISE EXCEPTION 'PROFILE_NOT_FOUND: Authenticated profile could not be resolved.';
    END IF;

    v_name := NULLIF(TRIM(COALESCE(p_payload->>'businessName', p_payload->>'name', '')), '');
    IF v_name IS NULL OR LENGTH(v_name) < 2 THEN
        RAISE EXCEPTION 'INVALID_BUSINESS_NAME: Business name must be at least 2 characters.';
    END IF;

    v_structure := COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'structureType', '')), ''), 'single_shop');
    IF v_structure NOT IN ('single_shop', 'multiple_branches', 'multiple_warehouses') THEN
        v_structure := 'single_shop';
    END IF;

    v_gst_registered := COALESCE((p_payload->'tax'->>'gstRegistered')::boolean, FALSE);
    v_gstin := CASE WHEN v_gst_registered THEN NULLIF(UPPER(TRIM(COALESCE(p_payload->'tax'->>'gstin', ''))), '') ELSE NULL END;

    -- Phase 108 — activation consent + location expansion (all validated, then
    -- stored SERVER-SIDE; the client cannot bypass these).
    v_activation := COALESCE(p_payload->'activation', '{}'::jsonb);
    v_cat_enabled := COALESCE((v_activation->>'catalogueEnabled')::boolean, TRUE);
    v_prod_consent := COALESCE((v_activation->>'productContributionConsent')::boolean, TRUE);
    v_regional_consent := COALESCE((v_activation->>'regionalContributionConsent')::boolean, TRUE);
    v_terms_accepted := COALESCE((v_activation->>'termsAccepted')::boolean, FALSE);
    v_privacy_accepted := COALESCE((v_activation->>'privacyAccepted')::boolean, FALSE);

    v_country_code := NULLIF(UPPER(TRIM(COALESCE(p_payload->'location'->>'countryCode', ''))), '');
    v_taluka := NULLIF(TRIM(COALESCE(p_payload->'location'->>'taluka', '')), '');
    v_lat := CASE
        WHEN TRIM(COALESCE(p_payload->'location'->>'latitude', '')) ~ '^-?[0-9]{1,3}(\.[0-9]{1,7})?$'
        THEN TRIM(p_payload->'location'->>'latitude')::numeric ELSE NULL END;
    v_lon := CASE
        WHEN TRIM(COALESCE(p_payload->'location'->>'longitude', '')) ~ '^-?[0-9]{1,3}(\.[0-9]{1,7})?$'
        THEN TRIM(p_payload->'location'->>'longitude')::numeric ELSE NULL END;

    v_store_code := COALESCE(
        NULLIF(UPPER(REGEXP_REPLACE(TRIM(COALESCE(p_payload->>'businessCode', '')), '[^A-Z0-9-]', '', 'g')), ''),
        'QKR-' || UPPER(SUBSTR(REPLACE(gen_random_uuid()::text, '-', ''), 1, 8))
    );

    -- Guarantee uniqueness if caller-previewed code collides
    IF EXISTS (SELECT 1 FROM public.stores WHERE UPPER(TRIM(code)) = v_store_code) THEN
        v_store_code := 'QKR-' || UPPER(SUBSTR(REPLACE(gen_random_uuid()::text, '-', ''), 1, 8));
    END IF;

    -- 1. Create store record
    INSERT INTO public.stores (
        code, name, legal_name, phone, email, logo_url,
        owner_id, owner_auth_user_id,
        business_type_code, custom_business_type, ownership_type, operating_model,
        country, country_code, taluka, state, district, city, pincode, address, address_line_2, landmark,
        latitude, longitude,
        gst_number, tax_registered, registered_business_name, tax_pricing_mode,
        business_category, currency, timezone, invoice_prefix,
        structure_type, status, onboarding_completed, idempotency_key,
        is_open, delivery_eta, is_active, tagline, bill_footer_note,
        catalogue_enabled, catalogue_contribution_consent, catalogue_regional_consent,
        terms_accepted_at, terms_version, privacy_accepted_at
    ) VALUES (
        v_store_code,
        LEFT(v_name, 200),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->>'legalBusinessName', '')), ''), 220),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->>'businessPhone', v_profile.phone, '')), ''), 30),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->>'businessEmail', v_profile.email, '')), ''), 255),
        NULLIF(TRIM(COALESCE(p_payload->>'logoUrl', '')), ''),
        v_profile.id,
        v_uid,
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'primaryBusinessType', '')), ''), 'mixed_retail'), 80),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->>'customBusinessType', '')), ''), 120),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'ownershipType', '')), ''), 'individual'), 60),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'operatingModel', '')), ''), 'retail'), 60),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->'location'->>'country', '')), ''), 'India'), 80),
        LEFT(COALESCE(v_country_code, 'IN'), 8),
        LEFT(v_taluka, 100),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'state', '')), ''), 100),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'district', '')), ''), 100),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'city', '')), ''), 100),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'pincode', '')), ''), 20),
        NULLIF(TRIM(COALESCE(p_payload->'location'->>'address', '')), ''),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'addressLine2', '')), ''), 240),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'landmark', '')), ''), 180),
        v_lat,
        v_lon,
        LEFT(v_gstin, 30),
        v_gst_registered,
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'tax'->>'registeredBusinessName', '')), ''), 220),
        CASE WHEN p_payload->'tax'->>'pricingMode' = 'exclusive' THEN 'exclusive' ELSE 'inclusive' END,
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'primaryBusinessTypeLabel', p_payload->>'primaryBusinessType', '')), ''), 'Mixed Retail'), 80),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->'regionalSettings'->>'currency', '')), ''), 'INR'), 10),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->'regionalSettings'->>'timezone', '')), ''), 'Asia/Kolkata'), 60),
        LEFT(UPPER(REGEXP_REPLACE(COALESCE(p_payload->'billingPreferences'->>'invoicePrefix', 'INV'), '[^A-Z0-9]', '', 'g')), 20),
        v_structure,
        'active',
        TRUE,
        v_clean_key,
        TRUE,
        '15-25 mins',
        TRUE,
        'Quality Products & Fast Billing',
        'Thank you! Visit again',
        v_cat_enabled,
        v_prod_consent,
        v_regional_consent,
        CASE WHEN v_terms_accepted THEN NOW() ELSE NULL END,
        CASE WHEN v_terms_accepted THEN 'v1' ELSE NULL END,
        CASE WHEN v_privacy_accepted THEN NOW() ELSE NULL END
    )
    RETURNING id INTO v_store_id;

    -- 2. Create default branch
    INSERT INTO public.business_branches (
        store_id, branch_code, name, branch_type, phone, email,
        address, address_line_2, landmark, city, district, taluka, state, pincode, country,
        is_default, is_active
    ) VALUES (
        v_store_id,
        'MAIN',
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'defaultBranchName', '')), ''), v_name || ' — Main'), 150),
        CASE WHEN v_structure = 'multiple_warehouses' THEN 'warehouse' ELSE 'main' END,
        LEFT(NULLIF(TRIM(COALESCE(p_payload->>'businessPhone', v_profile.phone, '')), ''), 30),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->>'businessEmail', v_profile.email, '')), ''), 255),
        NULLIF(TRIM(COALESCE(p_payload->'location'->>'address', '')), ''),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'addressLine2', '')), ''), 240),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'landmark', '')), ''), 180),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'city', '')), ''), 100),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'district', '')), ''), 100),
        LEFT(v_taluka, 100),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'state', '')), ''), 100),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->'location'->>'pincode', '')), ''), 20),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->'location'->>'country', '')), ''), 'India'), 80),
        TRUE,
        TRUE
    )
    RETURNING id INTO v_branch_id;

    -- 3. Optional billing counters
    IF jsonb_typeof(p_payload->'counters') = 'array' THEN
        v_idx := 0;
        FOR v_counter_name IN SELECT jsonb_array_elements_text(p_payload->'counters')
        LOOP
            v_idx := v_idx + 1;
            IF NULLIF(TRIM(v_counter_name), '') IS NOT NULL THEN
                INSERT INTO public.business_counters (store_id, branch_id, counter_code, name, is_active)
                VALUES (v_store_id, v_branch_id, 'POS-' || LPAD(v_idx::text, 2, '0'), LEFT(TRIM(v_counter_name), 100), TRUE)
                ON CONFLICT (branch_id, UPPER(TRIM(counter_code))) DO NOTHING;
            END IF;
        END LOOP;
    END IF;

    -- 4. Create Owner Membership
    INSERT INTO public.business_memberships (
        auth_user_id, profile_id, store_id, default_branch_id, role,
        is_primary_owner, status, last_accessed_at
    ) VALUES (
        v_uid, v_profile.id, v_store_id, v_branch_id, 'Owner',
        TRUE, 'active', NOW()
    )
    ON CONFLICT (auth_user_id, store_id) DO NOTHING;

    -- 5. Create selected business categories (separate from global catalogue!)
    --    Phase 108 — persist the optional subcategory per category.
    IF jsonb_typeof(p_payload->'selectedCategories') = 'array' THEN
        v_idx := 0;
        FOR v_cat IN SELECT jsonb_array_elements(p_payload->'selectedCategories')
        LOOP
            v_idx := v_idx + 1;
            IF COALESCE(TRIM(v_cat->>'key'), '') <> '' AND COALESCE(TRIM(v_cat->>'name'), '') <> '' THEN
                INSERT INTO public.business_categories (
                    store_id, category_key, name, parent_key, subcategory, is_custom, is_archived, sort_order
                ) VALUES (
                    v_store_id,
                    LEFT(LOWER(TRIM(v_cat->>'key')), 80),
                    LEFT(TRIM(v_cat->>'name'), 120),
                    LEFT(NULLIF(TRIM(COALESCE(v_cat->>'parentKey', '')), ''), 80),
                    LEFT(NULLIF(TRIM(COALESCE(v_cat->>'subcategory', '')), ''), 120),
                    COALESCE((v_cat->>'isCustom')::boolean, FALSE),
                    FALSE,
                    v_idx
                )
                ON CONFLICT (store_id, LOWER(TRIM(category_key))) DO UPDATE
                    SET subcategory = COALESCE(public.business_categories.subcategory, EXCLUDED.subcategory);
            END IF;
        END LOOP;
    END IF;

    -- 6. Create business_settings (modules, billing, regional, tax)
    --    Currency / timezone / UPI ride inside the JSONB (no schema change).
    INSERT INTO public.business_settings (
        store_id, primary_business_type, custom_business_type, ownership_type, operating_model,
        inventory_modules, business_modules, billing_preferences, regional_settings, tax_settings, updated_by
    ) VALUES (
        v_store_id,
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'primaryBusinessType', '')), ''), 'mixed_retail'), 80),
        LEFT(NULLIF(TRIM(COALESCE(p_payload->>'customBusinessType', '')), ''), 120),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'ownershipType', '')), ''), 'individual'), 60),
        LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'operatingModel', '')), ''), 'retail'), 60),
        COALESCE(p_payload->'inventoryModules', '{}'::jsonb),
        COALESCE(p_payload->'businessModules', '{}'::jsonb),
        COALESCE(p_payload->'billingPreferences', '{}'::jsonb),
        COALESCE(p_payload->'regionalSettings', '{}'::jsonb),
        jsonb_build_object(
            'gst_registered', v_gst_registered,
            'gstin', v_gstin,
            'registered_business_name', NULLIF(TRIM(COALESCE(p_payload->'tax'->>'registeredBusinessName', '')), ''),
            'pricing_mode', CASE WHEN p_payload->'tax'->>'pricingMode' = 'exclusive' THEN 'exclusive' ELSE 'inclusive' END
        ),
        v_uid
    )
    ON CONFLICT (store_id) DO NOTHING;

    -- 7. Provision Free Plan subscription safely (never auto-charges or blocks onboarding)
    v_plan_id := COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'planId', '')), ''), 'free');
    IF to_regclass('public.plans') IS NOT NULL AND to_regclass('public.subscriptions') IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = v_plan_id AND is_active = TRUE) THEN
            v_plan_id := 'free';
        END IF;
        INSERT INTO public.subscriptions (
            store_id, owner_profile_id, plan_id, billing_cycle, status,
            amount_inr, currency, current_period_start
        ) VALUES (
            v_store_id,
            v_profile.id,
            'free',
            'monthly',
            'active',
            0,
            'INR',
            NOW()
        )
        ON CONFLICT DO NOTHING;
    END IF;

    -- 8. Mark draft completed
    IF p_draft_id IS NOT NULL THEN
        UPDATE public.onboarding_drafts
        SET status = 'completed', created_store_id = v_store_id, updated_at = NOW()
        WHERE id = p_draft_id AND auth_user_id = v_uid;
    ELSE
        UPDATE public.onboarding_drafts
        SET status = 'completed', created_store_id = v_store_id, updated_at = NOW()
        WHERE auth_user_id = v_uid AND status = 'draft';
    END IF;

    -- 9. Switch active workspace on caller profile safely
    --    Phase 108 — also persist the owner information captured in Step 1.
    PERFORM set_config('app.trusted_workspace_switch', 'on', true);
    UPDATE public.profiles
    SET store_id = v_store_id,
        active_store_id = v_store_id,
        active_branch_id = v_branch_id,
        is_store_owner = TRUE,
        role = CASE WHEN public.is_super_admin() THEN role ELSE 'Owner' END,
        default_redirect_view = 'dashboard',
        full_name = COALESCE(NULLIF(TRIM(COALESCE(p_payload->'owner'->>'fullName', '')), ''), full_name),
        phone = COALESCE(NULLIF(TRIM(COALESCE(p_payload->'owner'->>'mobile', '')), ''), phone),
        phone_country_code = COALESCE(NULLIF(TRIM(COALESCE(p_payload->'owner'->>'mobileCountryCode', '')), ''), phone_country_code),
        email = COALESCE(NULLIF(TRIM(COALESCE(p_payload->'owner'->>'email', '')), ''), email),
        preferred_language = COALESCE(NULLIF(TRIM(COALESCE(p_payload->'owner'->>'preferredLanguage', '')), ''), preferred_language),
        last_workspace_switched_at = NOW(),
        updated_at = NOW()
    WHERE id = v_profile.id;

    -- 10. Write audit log entry (non-blocking)
    IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
        BEGIN
            INSERT INTO public.admin_audit_logs (
                store_id, admin_name, admin_email, admin_role,
                counter_name, action_type, title, details
            ) VALUES (
                v_store_id,
                COALESCE(NULLIF(TRIM(v_profile.full_name), ''), 'Owner'),
                COALESCE(v_profile.email, ''),
                'Owner',
                'Onboarding',
                'PRODUCT_ADDED',
                'Business Workspace Created',
                'Created workspace ' || v_name || ' (' || v_store_code || ') via onboarding wizard.'
            );
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
    END IF;

    RETURN jsonb_build_object(
        'already_created', FALSE,
        'store_id', v_store_id,
        'store_code', v_store_code,
        'store_name', v_name,
        'branch_id', v_branch_id,
        'plan_id', 'free',
        'requested_plan_id', v_plan_id
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. fn_publish_product_to_catalogue — consent-gate global publishing (Phase 108)
--    If the caller's business has NOT consented to product contribution, the
--    product is NOT published to the shared catalogue. Nothing else changes.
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
    v_store           UUID;
    v_barcode         TEXT;
    v_gtin            TEXT;
    v_name            TEXT;
    v_cp_id           UUID;
    v_auto            BOOLEAN := TRUE;
    v_status          TEXT;
    v_existing_status TEXT;
    v_type            TEXT;
    v_consent         BOOLEAN := TRUE;
BEGIN
    -- 4.1 Authorized caller store (rejects missing / cross-tenant context)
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

    -- 4.1b PHASE 108 — CONTRIBUTION CONSENT GATE (server-side, never client-trusted)
    SELECT COALESCE(s.catalogue_contribution_consent, TRUE) INTO v_consent
    FROM public.stores s
    WHERE s.id = v_store;

    IF v_consent IS NOT TRUE THEN
        RETURN jsonb_build_object(
            'catalogue_product_id', NULL,
            'barcode',              v_barcode,
            'verification_status',  'not_published',
            'visible_to_all_users', FALSE,
            'published',            FALSE,
            'reason',               'no_contribution_consent'
        );
    END IF;

    -- 4.2 Auto-publish switch (default TRUE => visible to ALL users immediately)
    SELECT COALESCE((value #>> '{}')::boolean, TRUE) INTO v_auto
    FROM public.catalogue_config
    WHERE key = 'contributions_auto_publish';
    IF v_auto IS NULL THEN
        v_auto := TRUE;
    END IF;

    -- 4.3 Already known catalogue product? (by barcode first, then GTIN)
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
        -- 4.4a NEW shared catalogue entry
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
        -- 4.4b Existing entry: reflect its status; auto-promote pending -> approved
        SELECT verification_status INTO v_existing_status
        FROM public.catalogue_products
        WHERE id = v_cp_id;

        IF v_auto AND v_existing_status = 'pending' THEN
            UPDATE public.catalogue_products
               SET verification_status = 'approved',
                   verified_at = NOW(),
                   updated_at  = NOW()
             WHERE id = v_cp_id;
            v_existing_status := 'approved';
        END IF;

        v_status := COALESCE(v_existing_status, 'pending');
    END IF;

    -- 4.5 Ensure the barcode is linked (idempotent)
    v_type := CASE
        WHEN LENGTH(v_barcode) = 8  THEN 'EAN-8'
        WHEN LENGTH(v_barcode) = 12 THEN 'UPC-12'
        WHEN LENGTH(v_barcode) = 13 THEN 'EAN-13'
        ELSE 'CODE-128'
    END;

    INSERT INTO public.catalogue_product_barcodes (
        catalogue_product_id, barcode_value, barcode_type, is_primary
    ) VALUES (
        v_cp_id, v_barcode, v_type, TRUE
    )
    ON CONFLICT (barcode_value) DO NOTHING;

    -- 4.6 Audit trail (moderation queue keeps a record of every contribution)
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

    -- 4.7 Link the caller's own product row (if any) to this catalogue entry
    UPDATE public.products p
       SET catalogue_product_id = v_cp_id
     WHERE p.store_id = v_store
       AND p.barcode = v_barcode
       AND (p.catalogue_product_id IS NULL OR p.catalogue_product_id <> v_cp_id);

    RETURN jsonb_build_object(
        'catalogue_product_id', v_cp_id,
        'barcode',              v_barcode,
        'verification_status',  v_status,
        'published',            TRUE,
        'visible_to_all_users', (v_status = 'approved')
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. fn_record_catalogue_contribution — regional consent gate (Phase 108)
--    The contribution is still counted, but when the business has NOT consented
--    to regional sharing, NO geographic metadata is written (stays NULL).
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
    v_district         TEXT;
    v_city             TEXT;
    v_pincode          TEXT;
    v_limit            INT;
    v_recent           INT;
    v_count            INT;
    v_regional_consent BOOLEAN := TRUE;
BEGIN
    -- 10.1 Authorized caller store (rejects missing / cross-tenant context)
    v_store := public.fn_resolve_authorized_store(NULL);

    -- 10.2 Resolve the catalogue product (by id first, then by barcode)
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

    -- 10.3 Resolve the barcode value for this catalogue product
    IF v_barcode IS NULL THEN
        SELECT cpb.barcode_value INTO v_barcode
        FROM public.catalogue_product_barcodes cpb
        WHERE cpb.catalogue_product_id = v_cp_id
        ORDER BY cpb.is_primary DESC, cpb.created_at
        LIMIT 1;
    END IF;

    -- 10.4 Never record contributions for internal / invalid barcodes
    IF v_barcode IS NOT NULL AND NOT public.fn_is_publishable_barcode(v_barcode) THEN
        RETURN jsonb_build_object('recorded', FALSE, 'reason', 'internal_or_invalid_barcode');
    END IF;

    -- 10.5 Rate limiting / spam guard (per store, per hour)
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

    -- 10.6 PHASE 108 — regional contribution consent gate + SERVER-SIDE location.
    --      When consent is withheld, geo metadata is intentionally left NULL so
    --      no regional information about the business is recorded or shared.
    SELECT COALESCE(s.catalogue_regional_consent, TRUE) INTO v_regional_consent
    FROM public.stores s
    WHERE s.id = v_store;

    IF v_regional_consent IS TRUE THEN
        SELECT s.country, s.country_code, s.state, s.district, s.city, s.pincode
          INTO v_country, v_country_code, v_state, v_district, v_city, v_pincode
        FROM public.stores s
        WHERE s.id = v_store;
    END IF;

    -- 10.7 Insert / refresh the contribution (reuse product id, never duplicate)
    INSERT INTO public.catalogue_contributions (
        catalogue_product_id, store_id, country, country_code, state, district, city, pincode,
        contribution_count, first_seen_at, last_seen_at
    ) VALUES (
        v_cp_id, v_store, v_country, v_country_code, v_state, v_district, v_city, v_pincode,
        1, NOW(), NOW()
    )
    ON CONFLICT (catalogue_product_id, store_id) DO UPDATE
        SET contribution_count = public.catalogue_contributions.contribution_count + 1,
            country      = COALESCE(EXCLUDED.country,      public.catalogue_contributions.country),
            country_code = COALESCE(EXCLUDED.country_code, public.catalogue_contributions.country_code),
            state        = COALESCE(EXCLUDED.state,        public.catalogue_contributions.state),
            district     = COALESCE(EXCLUDED.district,     public.catalogue_contributions.district),
            city         = COALESCE(EXCLUDED.city,         public.catalogue_contributions.city),
            pincode      = COALESCE(EXCLUDED.pincode,      public.catalogue_contributions.pincode),
            last_seen_at = NOW();

    -- 10.8 Enrich missing shared metadata (NEVER overwrite approved values)
    UPDATE public.catalogue_products cp
       SET unit         = COALESCE(cp.unit,         NULLIF(TRIM(p_unit), '')),
           pack_size    = COALESCE(cp.pack_size,    NULLIF(TRIM(p_pack_size), '')),
           subcategory  = COALESCE(cp.subcategory,  NULLIF(TRIM(p_subcategory), '')),
           barcode_type = COALESCE(cp.barcode_type, NULLIF(TRIM(p_barcode_type), '')),
           updated_at   = NOW()
     WHERE cp.id = v_cp_id
       AND (cp.unit IS NULL OR cp.pack_size IS NULL OR cp.subcategory IS NULL OR cp.barcode_type IS NULL);

    -- 10.9 Conflict detection: caller's local product name vs approved catalogue name
    IF v_barcode IS NOT NULL THEN
        SELECT p.name INTO v_local_name
        FROM public.products p
        WHERE p.store_id = v_store
          AND p.barcode = v_barcode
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

    -- 10.10 Totals (non-identifying: distinct store count only)
    SELECT COUNT(DISTINCT store_id) INTO v_count
    FROM public.catalogue_contributions WHERE catalogue_product_id = v_cp_id;

    RETURN jsonb_build_object(
        'recorded',            TRUE,
        'catalogue_product_id', v_cp_id,
        'barcode',             v_barcode,
        'region_scope',        CASE WHEN v_regional_consent IS TRUE THEN 'own_region' ELSE 'consent_withheld' END,
        'regional_shared',     (v_regional_consent IS TRUE),
        'contribution_count',  COALESCE(v_count, 1),
        'country',             v_country,
        'state',               v_state,
        'district',            v_district,
        'city',                v_city,
        'verification_status', v_status
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. fn_search_global_products_v2 — exact priority alignment (Phase 108)
--    own store(1) > same city(2) > same district(3) > same state(4)
--    > same country(5) > global(6).  Exact barcode lookup is unaffected.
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
    v_state        TEXT;
    v_country_code TEXT;
    v_limit        INT := GREATEST(COALESCE(p_limit, 30), 1);
    v_offset       INT := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
    -- Authorized store is mandatory & validated
    v_store := public.fn_resolve_authorized_store(p_store_id);

    v_q := TRIM(p_query);
    IF v_q IS NULL OR LENGTH(v_q) < 2 THEN
        RETURN;
    END IF;
    v_like := '%' || v_q || '%';

    -- Caller store location (used for region ranking; never client-supplied)
    SELECT s.city, s.district, s.state, s.country_code
      INTO v_city, v_district, v_state, v_country_code
    FROM public.stores s
    WHERE s.id = v_store;

    -- PRIORITY 1: own store products — full pricing & stock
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

    -- PRIORITY 2..6: global shared catalogue with exact location-aware ranking
    RETURN QUERY
    SELECT cp.id, cp.product_name::TEXT, cp.manufacturer_gtin::TEXT, cp.brand::TEXT, cp.category::TEXT,
           COALESCE(cp.unit, 'Piece')::TEXT, NULL::NUMERIC, NULL::NUMERIC, 0::NUMERIC, 5::NUMERIC, 7::INTEGER,
           cp.image_url::TEXT, TRUE, cp.created_at, 'catalogue'::TEXT,
           (CASE
                WHEN v_city IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(cc.city) = lower(v_city)
                          AND lower(COALESCE(cc.state, '')) = lower(COALESCE(v_state, '')))
                     THEN 'same_city'
                WHEN v_district IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(cc.district) = lower(v_district)
                          AND lower(COALESCE(cc.state, '')) = lower(COALESCE(v_state, '')))
                     THEN 'same_district'
                WHEN v_state IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(cc.state) = lower(v_state))
                     THEN 'same_state'
                WHEN v_country_code IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(COALESCE(cc.country_code, '')) = lower(v_country_code))
                     THEN 'same_country'
                ELSE 'global'
            END)::TEXT,
           (CASE
                WHEN v_city IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(cc.city) = lower(v_city)
                          AND lower(COALESCE(cc.state, '')) = lower(COALESCE(v_state, '')))
                     THEN 2
                WHEN v_district IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(cc.district) = lower(v_district)
                          AND lower(COALESCE(cc.state, '')) = lower(COALESCE(v_state, '')))
                     THEN 3
                WHEN v_state IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(cc.state) = lower(v_state))
                     THEN 4
                WHEN v_country_code IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.catalogue_contributions cc
                        WHERE cc.catalogue_product_id = cp.id
                          AND lower(COALESCE(cc.country_code, '')) = lower(v_country_code))
                     THEN 5
                ELSE 6
            END)::INTEGER,
           (SELECT COUNT(DISTINCT cc.store_id)::INTEGER
              FROM public.catalogue_contributions cc
             WHERE cc.catalogue_product_id = cp.id),
           rep.country::TEXT, rep.state::TEXT, rep.city::TEXT
    FROM public.catalogue_products cp
    LEFT JOIN LATERAL (
        SELECT cc.country, cc.state, cc.city
        FROM public.catalogue_contributions cc
        WHERE cc.catalogue_product_id = cp.id
        ORDER BY
            (CASE WHEN v_city IS NOT NULL AND lower(cc.city) = lower(v_city) THEN 0
                  WHEN v_state IS NOT NULL AND lower(cc.state) = lower(v_state) THEN 1
                  ELSE 2 END),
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
                      AND lower(cc.city) = lower(v_city)
                      AND lower(COALESCE(cc.state, '')) = lower(COALESCE(v_state, '')))
                 THEN 2
            WHEN v_district IS NOT NULL AND EXISTS (
                    SELECT 1 FROM public.catalogue_contributions cc
                    WHERE cc.catalogue_product_id = cp.id
                      AND lower(cc.district) = lower(v_district)
                      AND lower(COALESCE(cc.state, '')) = lower(COALESCE(v_state, '')))
                 THEN 3
            WHEN v_state IS NOT NULL AND EXISTS (
                    SELECT 1 FROM public.catalogue_contributions cc
                    WHERE cc.catalogue_product_id = cp.id
                      AND lower(cc.state) = lower(v_state))
                 THEN 4
            WHEN v_country_code IS NOT NULL AND EXISTS (
                    SELECT 1 FROM public.catalogue_contributions cc
                    WHERE cc.catalogue_product_id = cp.id
                      AND lower(COALESCE(cc.country_code, '')) = lower(v_country_code))
                 THEN 5
            ELSE 6
        END),
        cp.product_name
    LIMIT v_limit OFFSET v_offset;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 10. PERMISSIONS — keep authenticated-only grants for the replaced RPCs
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_save_onboarding_draft(INTEGER, INTEGER[], JSONB, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_create_business_workspace(JSONB, TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_publish_product_to_catalogue(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_record_catalogue_contribution(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_search_global_products_v2(TEXT, UUID, INT, INT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_save_onboarding_draft(INTEGER, INTEGER[], JSONB, UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_create_business_workspace(JSONB, TEXT, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_publish_product_to_catalogue(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_record_catalogue_contribution(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_search_global_products_v2(TEXT, UUID, INT, INT) TO authenticated;

COMMIT;

-- ============================================================================
-- POST-EXECUTION VERIFICATION (run manually; do NOT auto-execute)
-- ============================================================================
-- 1. New columns exist:
--    SELECT column_name, data_type FROM information_schema.columns
--     WHERE table_schema='public' AND table_name='stores'
--       AND column_name IN ('taluka','catalogue_enabled','catalogue_contribution_consent',
--                           'catalogue_regional_consent','terms_accepted_at','terms_version',
--                           'privacy_accepted_at','country_code');
--    SELECT character_maximum_length FROM information_schema.columns
--     WHERE table_schema='public' AND table_name='stores' AND column_name='country_code'; -- expect 8
--    SELECT column_name FROM information_schema.columns
--     WHERE table_schema='public' AND table_name='profiles' AND column_name='preferred_language';
--    SELECT column_name FROM information_schema.columns
--     WHERE table_schema='public' AND table_name='business_categories' AND column_name='subcategory';
--
-- 2. Draft step limit widened:
--    SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='onboarding_drafts_current_step_check';
--    -- expect: CHECK ((current_step >= 1) AND (current_step <= 9))
--
-- 3. Consent gate (rollback a temp consent + retry after restoring):
--    -- UPDATE public.stores SET catalogue_contribution_consent = FALSE WHERE id = '<store>';
--    -- SELECT public.fn_publish_product_to_catalogue('8901234567890','Test'); -- expect published=false, reason=no_contribution_consent
--    -- UPDATE public.stores SET catalogue_contribution_consent = TRUE WHERE id = '<store>';
--
-- 4. Search ranking helper:
--    SELECT public.fn_search_global_products_v2('milk', NULL, 5, 0);
-- ============================================================================
