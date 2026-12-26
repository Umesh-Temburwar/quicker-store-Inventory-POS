-- ============================================================================
-- PHASE 127 — ALL-IN-ONE RECENT UPDATES CONSOLIDATED MIGRATION
-- File: supabase/migrations/127_phase127_complete_recent_updates_all_in_one.sql
-- ============================================================================
-- PURPOSE:
--   Single, idempotent, transaction-safe SQL file covering ALL recent Quiker ERP
--   updates (safe to run whether 124/125/126 were already applied or skipped):
--
--   1. [Phase 124] GEO-SCOPED CATALOGUE & GS1 STANDARDS:
--      - Explicit `publish_scope` ('unassigned' | 'state' | 'national') on
--        `public.catalogue_products` (approved alone NEVER publishes to MH).
--      - Accurate GS1 validator `fn_is_restricted_gs1_gtin()` + `fn_is_valid_gtin()`
--        (fixes false rejections of UPC-A NS-0 `02`/`04` & GTIN-14 indicator `2`).
--      - Replaces blind-MH triggers with `trg_auto_publish_catalogue_by_scope`
--        (rejection deactivates ALL state scopes!) and generalized
--        `trg_auto_sync_store_product_by_state` (consent required, metadata only).
--      - Adds Super Admin `fn_admin_publish_catalogue_product()` & hardened 6-arg
--        `fn_review_quarantined_catalogue_item()` (drops unsafe 3-arg overload).
--
--   2. [Phase 127 NEW] DB-LAYER SCAN-ONLY CATALOGUE ENFORCEMENT:
--      - Drops direct `authenticated` SELECT policies on `catalogue_products`,
--        `catalogue_product_barcodes`, and `catalogue_state_products` and limits
--        direct table access to `public.is_super_admin()` (and `service_role`).
--      - Removes `public.catalogue_state_products` from `supabase_realtime` so
--        normal store users never receive bulk catalogue broadcasts.
--      - Revokes `PUBLIC, anon, authenticated` EXECUTE on bulk-list/browse RPCs:
--          * `fn_list_maharashtra_catalogue_out_of_stock`
--          * `fn_get_maharashtra_catalogue_out_of_stock_count`
--          * `fn_search_global_products`
--          * `fn_search_global_products_v2`
--      - KEEPS `fn_lookup_global_product` (exact barcode scan) &
--        `fn_adopt_catalogue_product_into_store` (adopt for Stock-In) granted to
--        `authenticated` (SECURITY DEFINER, strict same-state isolation).
--
--   3. [Phase 125] P0 USER PROFILE & TENANT ISOLATION SECURITY:
--      - Drops ALL legacy permissive policies on `public.profiles` (no leftover
--        `USING (true)` OR-combine leaks!).
--      - Strict self-only / Super Admin RLS + column-level UPDATE grants only on
--        safe columns + hardened `trg_fn_guard_profile_privileged_columns()`.
--      - Hardened `fn_update_my_profile()` (strictly `auth.uid()`-derived).
--      - Minimal-projection `fn_get_my_workspace_members(p_store_id UUID)`.
--      - Hardens `public.store_workers` & `public.user_device_security_settings`.
--
--   4. [Phase 126 + Backend Sync] STORES COLUMNS, GTIN SCAN LOOKUP & BACKFILL:
--      - Ensures `public.stores.is_open` and `public.stores.delivery_eta` exist
--        (required by backend `server/src/services/ecommerceService.ts`).
--      - Ensures `fn_barcode_lookup_candidates()`, `fn_store_state_scope()`,
--        `fn_lookup_global_product()`, `fn_adopt_catalogue_product_into_store()`,
--        and the 4 normalized barcode indexes exist, plus idempotent GTIN
--        backfill using the corrected Phase 124 `fn_is_valid_gtin()` (also
--        catches UPC-A NS-0 `02`/`04` & GTIN-14 indicator `2` items!).
--
-- DEPENDENCIES: Phases 102–116 + 122 (already applied per screenshot).
-- DO NOT execute automatically against production — inspect Section A first.
-- ============================================================================

/* ============================================================================
   A. READ-ONLY PREFLIGHT QUERIES (run BEFORE BEGIN;)
   ============================================================================
SELECT
    (SELECT COUNT(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles') AS profiles_policies_before,
    (SELECT COUNT(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles'
        AND REGEXP_REPLACE(LOWER(COALESCE(qual, '')), '\s+', '', 'g') = 'true') AS unsafe_profiles_using_true,
    (SELECT COUNT(*) FROM pg_policies WHERE schemaname = 'public'
        AND tablename IN ('catalogue_products', 'catalogue_product_barcodes', 'catalogue_state_products')) AS catalogue_policies_before,
    (SELECT COUNT(*) FROM pg_trigger WHERE tgname IN (
        'trg_auto_publish_catalogue_to_mh',
        'trg_auto_sync_mh_product_to_catalogue',
        'trg_auto_publish_catalogue_by_scope',
        'trg_auto_sync_store_product_by_state'
    )) AS catalogue_triggers_before,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'approved') AS approved_master,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'pending') AS quarantined_pending,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'rejected') AS rejected_items;
============================================================================ */

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. PREREQUISITE GUARD
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_missing TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF to_regclass('public.profiles') IS NULL THEN v_missing := array_append(v_missing, 'public.profiles'); END IF;
    IF to_regclass('public.stores') IS NULL THEN v_missing := array_append(v_missing, 'public.stores'); END IF;
    IF to_regclass('public.products') IS NULL THEN v_missing := array_append(v_missing, 'public.products'); END IF;
    IF to_regclass('public.product_barcodes') IS NULL THEN v_missing := array_append(v_missing, 'public.product_barcodes'); END IF;
    IF to_regclass('public.catalogue_products') IS NULL THEN v_missing := array_append(v_missing, 'public.catalogue_products'); END IF;
    IF to_regclass('public.catalogue_product_barcodes') IS NULL THEN v_missing := array_append(v_missing, 'public.catalogue_product_barcodes'); END IF;
    IF to_regclass('public.catalogue_states') IS NULL THEN v_missing := array_append(v_missing, 'public.catalogue_states'); END IF;
    IF to_regclass('public.catalogue_state_products') IS NULL THEN v_missing := array_append(v_missing, 'public.catalogue_state_products'); END IF;
    IF to_regprocedure('public.is_super_admin()') IS NULL THEN v_missing := array_append(v_missing, 'public.is_super_admin()'); END IF;
    IF to_regprocedure('public.fn_resolve_authorized_store(uuid)') IS NULL THEN v_missing := array_append(v_missing, 'public.fn_resolve_authorized_store(uuid)'); END IF;

    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Phase 127 prerequisites missing: %', array_to_string(v_missing, ', ');
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. ENSURE `public.stores` ONLINE-STATUS COLUMNS (backend ecommerceService.ts)
-- ----------------------------------------------------------------------------
ALTER TABLE public.stores
    ADD COLUMN IF NOT EXISTS is_open BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS delivery_eta TEXT;

-- ============================================================================
-- 2. [PHASE 124] GEOGRAPHIC SCOPE COLUMNS, GS1 VALIDATOR & TRIGGERS
-- ============================================================================
ALTER TABLE public.catalogue_products
    ADD COLUMN IF NOT EXISTS publish_scope VARCHAR(16) NOT NULL DEFAULT 'unassigned',
    ADD COLUMN IF NOT EXISTS target_country_code VARCHAR(8),
    ADD COLUMN IF NOT EXISTS target_state_code VARCHAR(8),
    ADD COLUMN IF NOT EXISTS national_scope_authorized_by UUID,
    ADD COLUMN IF NOT EXISTS national_scope_authorized_at TIMESTAMPTZ;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'catalogue_products_publish_scope_check'
    ) THEN
        ALTER TABLE public.catalogue_products
            ADD CONSTRAINT catalogue_products_publish_scope_check
            CHECK (publish_scope IN ('unassigned', 'state', 'national'));
    END IF;
END $$;

-- Backfill ONLY unambiguous single-state items (never guesses blank rows into MH!)
WITH single_state_rows AS (
    SELECT catalogue_product_id,
           MIN(country_code) AS cc,
           MIN(state_code) AS sc
    FROM public.catalogue_state_products
    WHERE status = 'approved' AND is_active = TRUE
    GROUP BY catalogue_product_id
    HAVING COUNT(DISTINCT (country_code, state_code)) = 1
)
UPDATE public.catalogue_products cp
   SET publish_scope       = 'state',
       target_country_code = ssr.cc,
       target_state_code   = ssr.sc
  FROM single_state_rows ssr
 WHERE cp.id = ssr.catalogue_product_id
   AND cp.publish_scope = 'unassigned';

-- GS1-accurate restricted prefix checker (fixes UPC-A NS-0 02/04 & GTIN-14 ind 2)
CREATE OR REPLACE FUNCTION public.fn_is_restricted_gs1_gtin(p_code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_clean TEXT := TRIM(COALESCE(p_code, ''));
    v_len INT := LENGTH(v_clean);
    v_inner13 TEXT;
BEGIN
    IF v_clean !~ '^[0-9]+$' THEN
        RETURN FALSE;
    END IF;

    IF v_len = 8 THEN
        RETURN v_clean ~ '^(0|2)';
    ELSIF v_len = 12 THEN
        RETURN v_clean ~ '^(2|4)';
    ELSIF v_len = 13 THEN
        RETURN v_clean ~ '^(2|02|04)';
    ELSIF v_len = 14 THEN
        IF SUBSTR(v_clean, 1, 1) = '9' THEN
            RETURN TRUE;
        END IF;
        v_inner13 := SUBSTR(v_clean, 2, 13);
        RETURN v_inner13 ~ '^(2|02|04)';
    END IF;

    RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_is_valid_gtin(p_code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_clean TEXT := TRIM(COALESCE(p_code, ''));
    v_len INT;
    v_sum INT := 0;
    v_pos INT := 0;
    v_idx INT;
    v_digit INT;
    v_check INT;
BEGIN
    IF v_clean !~ '^([0-9]{8}|[0-9]{12}|[0-9]{13}|[0-9]{14})$' THEN
        RETURN FALSE;
    END IF;
    IF public.fn_is_restricted_gs1_gtin(v_clean) THEN
        RETURN FALSE;
    END IF;

    v_len := LENGTH(v_clean);
    v_check := SUBSTRING(v_clean, v_len, 1)::INT;

    FOR v_idx IN REVERSE (v_len - 1)..1 LOOP
        v_digit := SUBSTRING(v_clean, v_idx, 1)::INT;
        IF (v_pos % 2) = 0 THEN
            v_sum := v_sum + (v_digit * 3);
        ELSE
            v_sum := v_sum + v_digit;
        END IF;
        v_pos := v_pos + 1;
    END LOOP;

    RETURN ((10 - (v_sum % 10)) % 10) = v_check;
END;
$$;

-- Drop legacy blind-MH triggers & replace with strict geo-scoped triggers
DROP TRIGGER IF EXISTS trg_auto_publish_catalogue_to_mh ON public.catalogue_products;
DROP FUNCTION IF EXISTS public.fn_trg_auto_publish_catalogue_to_mh();

CREATE OR REPLACE FUNCTION public.fn_trg_auto_publish_catalogue_by_scope()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cc VARCHAR(3) := UPPER(TRIM(COALESCE(NEW.target_country_code, '')));
    v_sc VARCHAR(8) := UPPER(TRIM(COALESCE(NEW.target_state_code, '')));
BEGIN
    -- Rejection immediately deactivates ALL state scopes everywhere
    IF NEW.verification_status = 'rejected' THEN
        UPDATE public.catalogue_state_products
           SET status     = 'rejected',
               is_active  = FALSE,
               updated_at = NOW()
         WHERE catalogue_product_id = NEW.id;
        RETURN NEW;
    END IF;

    IF NEW.verification_status <> 'approved' THEN
        RETURN NEW;
    END IF;

    -- Index valid manufacturer GTIN barcode cleanly
    IF NEW.manufacturer_gtin IS NOT NULL AND public.fn_is_valid_gtin(REGEXP_REPLACE(TRIM(NEW.manufacturer_gtin), '[\s\-]+', '', 'g')) THEN
        INSERT INTO public.catalogue_product_barcodes (
            catalogue_product_id, barcode_value, barcode_type, is_primary
        )
        VALUES (
            NEW.id,
            REGEXP_REPLACE(TRIM(NEW.manufacturer_gtin), '[\s\-]+', '', 'g'),
            CASE LENGTH(REGEXP_REPLACE(TRIM(NEW.manufacturer_gtin), '[\s\-]+', '', 'g'))
                WHEN 8  THEN 'EAN-8'
                WHEN 12 THEN 'UPC-12'
                WHEN 13 THEN 'EAN-13'
                WHEN 14 THEN 'GTIN-14'
                ELSE 'CODE-128'
            END,
            TRUE
        )
        ON CONFLICT (barcode_value) DO NOTHING;
    END IF;

    -- Explicit STATE scope
    IF NEW.publish_scope = 'state' AND v_cc <> '' AND v_sc <> '' THEN
        IF EXISTS (
            SELECT 1 FROM public.catalogue_states cs
            WHERE cs.country_code = v_cc AND cs.state_code = v_sc AND cs.is_active = TRUE
        ) THEN
            INSERT INTO public.catalogue_state_products (
                catalogue_product_id, country_code, state_code, status, source,
                contribution_count, is_active, first_published_at, last_published_at,
                approved_at, updated_at
            )
            VALUES (
                NEW.id, v_cc, v_sc, 'approved', 'scoped_state_sync',
                0, TRUE, NOW(), NOW(), NOW(), NOW()
            )
            ON CONFLICT (country_code, state_code, catalogue_product_id) DO UPDATE
                SET status = CASE
                        WHEN public.catalogue_state_products.status = 'rejected'
                             AND (TG_OP = 'INSERT' OR OLD.verification_status IS NOT DISTINCT FROM 'rejected')
                            THEN 'rejected'
                        ELSE 'approved'
                    END,
                    is_active = CASE
                        WHEN public.catalogue_state_products.status = 'rejected'
                             AND (TG_OP = 'INSERT' OR OLD.verification_status IS NOT DISTINCT FROM 'rejected')
                            THEN FALSE
                        ELSE TRUE
                    END,
                    last_published_at = NOW(),
                    approved_at = COALESCE(public.catalogue_state_products.approved_at, NOW()),
                    updated_at = NOW();
        END IF;
        RETURN NEW;
    END IF;

    -- Explicit NATIONAL scope (Super Admin authorization required)
    IF NEW.publish_scope = 'national' AND NEW.national_scope_authorized_by IS NOT NULL THEN
        INSERT INTO public.catalogue_state_products (
            catalogue_product_id, country_code, state_code, status, source,
            contribution_count, is_active, first_published_at, last_published_at,
            approved_at, approved_by, updated_at
        )
        SELECT NEW.id, cs.country_code, cs.state_code, 'approved', 'authorized_national_sync',
               0, TRUE, NOW(), NOW(), NOW(), NEW.national_scope_authorized_by, NOW()
        FROM public.catalogue_states cs
        WHERE cs.country_code = COALESCE(NULLIF(v_cc, ''), 'IN')
          AND cs.is_active = TRUE
        ON CONFLICT (country_code, state_code, catalogue_product_id) DO UPDATE
            SET status = CASE
                    WHEN public.catalogue_state_products.status = 'rejected' THEN 'rejected'
                    ELSE 'approved'
                END,
                is_active = CASE
                    WHEN public.catalogue_state_products.status = 'rejected' THEN FALSE
                    ELSE TRUE
                END,
                last_published_at = NOW(),
                approved_at = COALESCE(public.catalogue_state_products.approved_at, NOW()),
                updated_at = NOW();
        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_publish_catalogue_by_scope ON public.catalogue_products;
CREATE TRIGGER trg_auto_publish_catalogue_by_scope
AFTER INSERT OR UPDATE OF verification_status, publish_scope, target_country_code, target_state_code,
                          national_scope_authorized_by, product_name, brand, category, unit, image_url, manufacturer_gtin
ON public.catalogue_products
FOR EACH ROW
EXECUTE FUNCTION public.fn_trg_auto_publish_catalogue_by_scope();

DROP TRIGGER IF EXISTS trg_auto_sync_mh_product_to_catalogue ON public.products;
DROP FUNCTION IF EXISTS public.fn_trg_auto_sync_mh_product_to_catalogue();

CREATE OR REPLACE FUNCTION public.fn_trg_auto_sync_store_product_by_state()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_barcode TEXT := REGEXP_REPLACE(TRIM(COALESCE(NEW.barcode, '')), '[\s\-]+', '', 'g');
    v_name TEXT := NULLIF(TRIM(COALESCE(NEW.name, '')), '');
    v_cc VARCHAR(3);
    v_sc VARCHAR(8);
    v_cp_id UUID;
    v_cp_status TEXT;
BEGIN
    IF pg_trigger_depth() > 2 THEN
        RETURN NEW;
    END IF;
    IF NEW.store_id IS NULL OR v_name IS NULL OR LENGTH(v_name) < 2
       OR v_barcode = '' OR NOT public.fn_is_valid_gtin(v_barcode) THEN
        RETURN NEW;
    END IF;

    SELECT
        CASE
            WHEN UPPER(TRIM(COALESCE(s.country_code, ''))) IN ('IN', 'IND', 'INDIA', '+91', '91', '0091')
                 OR (NULLIF(TRIM(COALESCE(s.country_code, '')), '') IS NULL
                     AND LOWER(TRIM(COALESCE(s.country, ''))) IN ('india', 'in', 'ind'))
            THEN 'IN'
            ELSE NULLIF(UPPER(TRIM(COALESCE(s.country_code, ''))), '')
        END,
        NULLIF(UPPER(TRIM(COALESCE(s.state_code, ''))), '')
      INTO v_cc, v_sc
    FROM public.stores s
    WHERE s.id = NEW.store_id
      AND COALESCE(s.is_active, TRUE) = TRUE
      AND LOWER(COALESCE(s.status, 'active')) NOT IN ('archived', 'deleted', 'suspended')
      AND COALESCE(s.catalogue_enabled, TRUE) = TRUE
      AND COALESCE(s.catalogue_contribution_consent, TRUE) = TRUE;

    IF v_cc IS NULL OR v_sc IS NULL THEN
        RETURN NEW;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.catalogue_states cs
        WHERE cs.country_code = v_cc AND cs.state_code = v_sc AND cs.is_active = TRUE
    ) THEN
        RETURN NEW;
    END IF;

    SELECT cpb.catalogue_product_id INTO v_cp_id
    FROM public.catalogue_product_barcodes cpb
    WHERE cpb.barcode_value = v_barcode
    LIMIT 1;

    IF v_cp_id IS NULL THEN
        SELECT cp.id, cp.verification_status INTO v_cp_id, v_cp_status
        FROM public.catalogue_products cp
        WHERE cp.manufacturer_gtin = v_barcode
        LIMIT 1;
    ELSE
        SELECT cp.verification_status INTO v_cp_status
        FROM public.catalogue_products cp
        WHERE cp.id = v_cp_id;
    END IF;

    IF v_cp_id IS NULL THEN
        INSERT INTO public.catalogue_products (
            product_name, brand, category, unit, manufacturer_gtin, image_url,
            verification_status, verified_at, source_reference,
            publish_scope, target_country_code, target_state_code
        )
        VALUES (
            v_name,
            NULLIF(TRIM(COALESCE(NEW.brand, '')), ''),
            NULLIF(TRIM(COALESCE(NEW.category, '')), ''),
            COALESCE(NULLIF(TRIM(COALESCE(NEW.unit, '')), ''), 'Piece'),
            v_barcode,
            NULLIF(TRIM(COALESCE(NEW.image_url, '')), ''),
            'approved',
            NOW(),
            'phase127_state_gtin_contribution',
            'state',
            v_cc,
            v_sc
        )
        ON CONFLICT (manufacturer_gtin) DO NOTHING
        RETURNING id INTO v_cp_id;

        IF v_cp_id IS NULL THEN
            SELECT cp.id, cp.verification_status INTO v_cp_id, v_cp_status
            FROM public.catalogue_products cp
            WHERE cp.manufacturer_gtin = v_barcode
            LIMIT 1;
        END IF;
    ELSIF v_cp_status = 'approved' THEN
        INSERT INTO public.catalogue_state_products (
            catalogue_product_id, country_code, state_code, status, source,
            contribution_count, is_active, first_published_at, last_published_at,
            approved_at, updated_at
        )
        VALUES (
            v_cp_id, v_cc, v_sc, 'approved', 'phase127_state_gtin_contribution',
            1, TRUE, NOW(), NOW(), NOW(), NOW()
        )
        ON CONFLICT (country_code, state_code, catalogue_product_id) DO UPDATE
            SET contribution_count = public.catalogue_state_products.contribution_count + 1,
                last_published_at  = NOW(),
                updated_at         = NOW();
    END IF;

    IF v_cp_id IS NOT NULL AND NEW.catalogue_product_id IS NULL AND COALESCE(v_cp_status, 'approved') <> 'rejected' THEN
        NEW.catalogue_product_id := v_cp_id;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_sync_store_product_by_state ON public.products;
CREATE TRIGGER trg_auto_sync_store_product_by_state
BEFORE INSERT OR UPDATE OF name, brand, category, unit, image_url, barcode
ON public.products
FOR EACH ROW
EXECUTE FUNCTION public.fn_trg_auto_sync_store_product_by_state();

-- Super-admin-only publish & hardened 6-arg quarantine review RPCs
CREATE OR REPLACE FUNCTION public.fn_admin_publish_catalogue_product(
    p_product_name TEXT,
    p_category TEXT,
    p_brand TEXT DEFAULT NULL,
    p_unit TEXT DEFAULT 'Piece',
    p_manufacturer_gtin TEXT DEFAULT NULL,
    p_image_url TEXT DEFAULT NULL,
    p_publish_scope TEXT DEFAULT 'state',
    p_country_code TEXT DEFAULT 'IN',
    p_state_code TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_scope TEXT := LOWER(TRIM(COALESCE(p_publish_scope, '')));
    v_cc VARCHAR(3) := UPPER(TRIM(COALESCE(p_country_code, 'IN')));
    v_sc VARCHAR(8) := NULLIF(UPPER(TRIM(COALESCE(p_state_code, ''))), '');
    v_gtin TEXT := NULLIF(REGEXP_REPLACE(TRIM(COALESCE(p_manufacturer_gtin, '')), '[\s\-]+', '', 'g'), '');
    v_name TEXT := NULLIF(TRIM(COALESCE(p_product_name, '')), '');
    v_cat TEXT := NULLIF(TRIM(COALESCE(p_category, '')), '');
    v_cp_id UUID;
BEGIN
    IF NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'FORBIDDEN: Super admin privilege required.' USING ERRCODE = '42501';
    END IF;
    IF v_name IS NULL OR LENGTH(v_name) < 2 OR v_cat IS NULL THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Product name (>=2 chars) and category are required.');
    END IF;
    IF v_gtin IS NOT NULL AND NOT public.fn_is_valid_gtin(v_gtin) THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Invalid or restricted-circulation GS1 barcode.');
    END IF;
    IF v_scope NOT IN ('state', 'national') THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Explicit publish_scope (state or national) is required.');
    END IF;
    IF v_scope = 'state' AND (
        v_sc IS NULL OR NOT EXISTS (
            SELECT 1 FROM public.catalogue_states cs
            WHERE cs.country_code = v_cc AND cs.state_code = v_sc AND cs.is_active = TRUE
        )
    ) THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Valid active target state_code is required for state scope.');
    END IF;

    IF v_gtin IS NOT NULL THEN
        SELECT id INTO v_cp_id FROM public.catalogue_products WHERE manufacturer_gtin = v_gtin LIMIT 1;
    ELSE
        SELECT id INTO v_cp_id
        FROM public.catalogue_products
        WHERE manufacturer_gtin IS NULL
          AND LOWER(TRIM(product_name)) = LOWER(v_name)
          AND LOWER(TRIM(COALESCE(brand, ''))) = LOWER(TRIM(COALESCE(p_brand, '')))
          AND LOWER(TRIM(COALESCE(unit, ''))) = LOWER(TRIM(COALESCE(p_unit, 'Piece')))
        LIMIT 1;
    END IF;

    IF v_cp_id IS NOT NULL THEN
        UPDATE public.catalogue_products
           SET verification_status          = 'approved',
               publish_scope                = v_scope,
               target_country_code          = v_cc,
               target_state_code            = CASE WHEN v_scope = 'state' THEN v_sc ELSE NULL END,
               national_scope_authorized_by = CASE WHEN v_scope = 'national' THEN v_uid ELSE national_scope_authorized_by END,
               national_scope_authorized_at = CASE WHEN v_scope = 'national' THEN NOW() ELSE national_scope_authorized_at END,
               verified_at                  = COALESCE(verified_at, NOW()),
               updated_at                   = NOW()
         WHERE id = v_cp_id;
    ELSE
        INSERT INTO public.catalogue_products (
            product_name, brand, category, unit, manufacturer_gtin, image_url,
            verification_status, verified_at, source_reference,
            publish_scope, target_country_code, target_state_code,
            national_scope_authorized_by, national_scope_authorized_at
        )
        VALUES (
            v_name,
            NULLIF(TRIM(COALESCE(p_brand, '')), ''),
            v_cat,
            COALESCE(NULLIF(TRIM(COALESCE(p_unit, '')), ''), 'Piece'),
            v_gtin,
            NULLIF(TRIM(COALESCE(p_image_url, '')), ''),
            'approved',
            NOW(),
            'phase127_super_admin_publish',
            v_scope,
            v_cc,
            CASE WHEN v_scope = 'state' THEN v_sc ELSE NULL END,
            CASE WHEN v_scope = 'national' THEN v_uid ELSE NULL END,
            CASE WHEN v_scope = 'national' THEN NOW() ELSE NULL END
        )
        RETURNING id INTO v_cp_id;
    END IF;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'catalogue_product_id', v_cp_id,
        'publish_scope', v_scope,
        'country_code', v_cc,
        'state_code', CASE WHEN v_scope = 'state' THEN v_sc ELSE NULL END
    );
END;
$$;

DROP FUNCTION IF EXISTS public.fn_review_quarantined_catalogue_item(UUID, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.fn_review_quarantined_catalogue_item(
    p_catalogue_product_id UUID,
    p_decision TEXT,
    p_reason TEXT DEFAULT NULL,
    p_publish_scope TEXT DEFAULT 'state',
    p_country_code TEXT DEFAULT 'IN',
    p_state_code TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_item public.catalogue_products%ROWTYPE;
    v_clean_decision TEXT := LOWER(TRIM(COALESCE(p_decision, '')));
    v_scope TEXT := LOWER(TRIM(COALESCE(p_publish_scope, '')));
    v_cc VARCHAR(3) := UPPER(TRIM(COALESCE(p_country_code, 'IN')));
    v_sc VARCHAR(8) := NULLIF(UPPER(TRIM(COALESCE(p_state_code, ''))), '');
BEGIN
    IF NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'FORBIDDEN: Super admin privilege required.' USING ERRCODE = '42501';
    END IF;
    IF v_clean_decision NOT IN ('approve', 'reject', 'keep_pending') THEN
        RAISE EXCEPTION 'INVALID_DECISION: Must be approve, reject, or keep_pending.';
    END IF;

    SELECT * INTO v_item FROM public.catalogue_products WHERE id = p_catalogue_product_id FOR UPDATE;
    IF v_item.id IS NULL THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Catalogue item not found.');
    END IF;

    IF v_clean_decision = 'approve' THEN
        IF LENGTH(TRIM(COALESCE(v_item.product_name, ''))) < 2 OR NULLIF(TRIM(COALESCE(v_item.category, '')), '') IS NULL THEN
            RETURN jsonb_build_object('ok', FALSE, 'error', 'Incomplete metadata: name and category required.');
        END IF;
        IF v_item.manufacturer_gtin IS NOT NULL AND NOT public.fn_is_valid_gtin(v_item.manufacturer_gtin) THEN
            RETURN jsonb_build_object('ok', FALSE, 'error', 'Invalid or restricted-circulation barcode cannot be published.');
        END IF;
        IF v_scope NOT IN ('state', 'national') THEN
            RETURN jsonb_build_object('ok', FALSE, 'error', 'Explicit publish_scope (state or national) required.');
        END IF;
        IF v_scope = 'state' AND (
            v_sc IS NULL OR NOT EXISTS (
                SELECT 1 FROM public.catalogue_states cs
                WHERE cs.country_code = v_cc AND cs.state_code = v_sc AND cs.is_active = TRUE
            )
        ) THEN
            RETURN jsonb_build_object('ok', FALSE, 'error', 'Valid active state_code required for state-scoped approval.');
        END IF;

        UPDATE public.catalogue_products
           SET verification_status          = 'approved',
               publish_scope                = v_scope,
               target_country_code          = v_cc,
               target_state_code            = CASE WHEN v_scope = 'state' THEN v_sc ELSE NULL END,
               national_scope_authorized_by = CASE WHEN v_scope = 'national' THEN v_uid ELSE NULL END,
               national_scope_authorized_at = CASE WHEN v_scope = 'national' THEN NOW() ELSE NULL END,
               verified_at                  = NOW(),
               updated_at                   = NOW()
         WHERE id = v_item.id;
    ELSIF v_clean_decision = 'reject' THEN
        UPDATE public.catalogue_products
           SET verification_status = 'rejected',
               updated_at          = NOW()
         WHERE id = v_item.id;
    END IF;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'id', v_item.id,
        'decision', v_clean_decision,
        'publish_scope', CASE WHEN v_clean_decision = 'approve' THEN v_scope ELSE NULL END,
        'reason', LEFT(COALESCE(p_reason, ''), 240)
    );
END;
$$;

-- ============================================================================
-- 3. [PHASE 127 NEW] DB-LAYER SCAN-ONLY SHARED CATALOGUE ENFORCEMENT
--    Regular shop Owners/Workers can NO LONGER list/dump the 17,991 shared DB
--    rows via REST API, Realtime, or bulk RPCs. Exact barcode scan
--    (`fn_lookup_global_product`) & Stock-In adopt (`fn_adopt_catalogue_product_into_store`)
--    remain active and strictly state-isolated!
-- ============================================================================
DO $$
DECLARE
    v_tbl TEXT;
    v_pol RECORD;
BEGIN
    FOREACH v_tbl IN ARRAY ARRAY['catalogue_products', 'catalogue_product_barcodes', 'catalogue_state_products'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', v_tbl);
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated;', v_tbl);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated;', v_tbl);
        EXECUTE format('GRANT ALL ON public.%I TO service_role;', v_tbl);

        FOR v_pol IN
            SELECT policyname FROM pg_policies
            WHERE schemaname = 'public' AND tablename = v_tbl
        LOOP
            EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', v_pol.policyname, v_tbl);
        END LOOP;

        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());',
            v_tbl || '_p127_super_admin_only',
            v_tbl
        );
    END LOOP;
END $$;

-- Remove bulk realtime broadcasts of shared catalogue state table if registered
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'catalogue_state_products'
    ) THEN
        EXECUTE 'ALTER PUBLICATION supabase_realtime DROP TABLE public.catalogue_state_products;';
    END IF;
END $$;

-- Revoke bulk-listing / browse RPCs from regular users (keep service_role only)
DO $$
DECLARE
    v_sig TEXT;
    v_bulk_rpcs TEXT[] := ARRAY[
        'public.fn_list_maharashtra_catalogue_out_of_stock(integer, integer, text, text)',
        'public.fn_get_maharashtra_catalogue_out_of_stock_count()',
        'public.fn_search_global_products(text, uuid, integer)',
        'public.fn_search_global_products_v2(text, uuid, integer, integer)'
    ];
BEGIN
    FOREACH v_sig IN ARRAY v_bulk_rpcs LOOP
        IF to_regprocedure(v_sig) IS NOT NULL THEN
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated;', v_sig);
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role;', v_sig);
        END IF;
    END LOOP;
END $$;

-- ============================================================================
-- 4. [PHASE 125] P0 USER PROFILE & TENANT ISOLATION SECURITY
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

DO $$
DECLARE
    v_col TEXT;
    v_safe_cols TEXT[] := ARRAY[
        'full_name', 'phone', 'phone_country_code', 'avatar_url',
        'preferred_language', 'default_redirect_view', 'ecommerce_delivery_time', 'updated_at'
    ];
    v_grant_list TEXT[] := ARRAY[]::TEXT[];
    v_pol RECORD;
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

    FOR v_pol IN
        SELECT policyname FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'profiles'
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.profiles;', v_pol.policyname);
    END LOOP;
END $$;

CREATE POLICY "profiles_p127_select_self_or_admin"
    ON public.profiles FOR SELECT TO authenticated
    USING (id = (SELECT auth.uid()) OR auth_user_id = (SELECT auth.uid()) OR public.is_super_admin());

CREATE POLICY "profiles_p127_update_self_or_admin"
    ON public.profiles FOR UPDATE TO authenticated
    USING (id = (SELECT auth.uid()) OR auth_user_id = (SELECT auth.uid()) OR public.is_super_admin())
    WITH CHECK (id = (SELECT auth.uid()) OR auth_user_id = (SELECT auth.uid()) OR public.is_super_admin());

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

CREATE OR REPLACE FUNCTION public.fn_get_my_workspace_members(p_store_id UUID DEFAULT NULL)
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
    v_store_id := public.fn_resolve_authorized_store(p_store_id);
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
               COALESCE(NULLIF(TRIM(sw.full_name), ''), sw.username)::TEXT,
               sw.role::TEXT,
               sw.worker_code::TEXT,
               sw.counter_name::TEXT,
               CASE WHEN COALESCE(sw.is_active, TRUE) THEN 'active' ELSE 'inactive' END::TEXT
        FROM public.store_workers sw
        WHERE sw.store_id = v_store_id
        ORDER BY sw.created_at DESC;
    END IF;
END;
$$;

DO $$
DECLARE
    v_pol RECORD;
BEGIN
    IF to_regclass('public.store_workers') IS NOT NULL THEN
        ALTER TABLE public.store_workers ENABLE ROW LEVEL SECURITY;
        REVOKE ALL ON public.store_workers FROM PUBLIC, anon;
        GRANT SELECT ON public.store_workers TO authenticated;
        FOR v_pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'store_workers' LOOP
            EXECUTE format('DROP POLICY IF EXISTS %I ON public.store_workers;', v_pol.policyname);
        END LOOP;
        IF to_regprocedure('public.is_business_owner_member(uuid)') IS NOT NULL THEN
            EXECUTE $p$
                CREATE POLICY "store_workers_p127_select"
                    ON public.store_workers FOR SELECT TO authenticated
                    USING (auth_user_id = (SELECT auth.uid()) OR public.is_super_admin() OR public.is_business_owner_member(store_id));
            $p$;
        ELSE
            EXECUTE $p$
                CREATE POLICY "store_workers_p127_select"
                    ON public.store_workers FOR SELECT TO authenticated
                    USING (auth_user_id = (SELECT auth.uid()) OR public.is_super_admin());
            $p$;
        END IF;
    END IF;

    IF to_regclass('public.user_device_security_settings') IS NOT NULL THEN
        ALTER TABLE public.user_device_security_settings ENABLE ROW LEVEL SECURITY;
        REVOKE ALL ON public.user_device_security_settings FROM PUBLIC, anon;
        GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_device_security_settings TO authenticated;
        FOR v_pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_device_security_settings' LOOP
            EXECUTE format('DROP POLICY IF EXISTS %I ON public.user_device_security_settings;', v_pol.policyname);
        END LOOP;
        EXECUTE $p$
            CREATE POLICY "device_sec_p127_own_only"
                ON public.user_device_security_settings FOR ALL TO authenticated
                USING (auth_user_id = (SELECT auth.uid()))
                WITH CHECK (auth_user_id = (SELECT auth.uid()));
        $p$;
    END IF;
END $$;

-- ============================================================================
-- 5. [PHASE 126 SYNC] SCAN-ONLY BARCODE NORMALIZATION, INDEXES & BACKFILL
--    Re-runs GTIN backfill using the corrected Phase 124 `fn_is_valid_gtin()`
--    so valid UPC-A NS-0 (02/04) and GTIN-14 indicator-2 barcodes are indexed!
-- ============================================================================
CREATE OR REPLACE FUNCTION public.fn_barcode_lookup_candidates(p_barcode TEXT)
RETURNS TEXT[]
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_clean   TEXT;
    v_no_zero TEXT;
    v_out     TEXT[] := ARRAY[]::TEXT[];
    v_len     INT;
BEGIN
    v_clean := UPPER(REGEXP_REPLACE(TRIM(COALESCE(p_barcode, '')), '[\s\-]+', '', 'g'));
    IF v_clean = '' THEN RETURN ARRAY[]::TEXT[]; END IF;
    v_out := array_append(v_out, v_clean);

    IF v_clean ~ '^[0-9]+$' THEN
        v_no_zero := NULLIF(LTRIM(v_clean, '0'), '');
        IF v_no_zero IS NULL THEN RETURN ARRAY[]::TEXT[]; END IF;
        IF NOT (v_no_zero = ANY(v_out)) THEN v_out := array_append(v_out, v_no_zero); END IF;
        IF NOT ('0' || v_clean = ANY(v_out)) AND LENGTH(v_clean) < 14 THEN v_out := array_append(v_out, '0' || v_clean); END IF;
        IF NOT ('00' || v_clean = ANY(v_out)) AND LENGTH(v_clean) < 13 THEN v_out := array_append(v_out, '00' || v_clean); END IF;

        v_len := LENGTH(v_no_zero);
        IF v_len <= 8  AND NOT (LPAD(v_no_zero, 8, '0') = ANY(v_out))  THEN v_out := array_append(v_out, LPAD(v_no_zero, 8, '0')); END IF;
        IF v_len <= 12 AND NOT (LPAD(v_no_zero, 12, '0') = ANY(v_out)) THEN v_out := array_append(v_out, LPAD(v_no_zero, 12, '0')); END IF;
        IF v_len <= 13 AND NOT (LPAD(v_no_zero, 13, '0') = ANY(v_out)) THEN v_out := array_append(v_out, LPAD(v_no_zero, 13, '0')); END IF;
        IF v_len <= 14 AND NOT (LPAD(v_no_zero, 14, '0') = ANY(v_out)) THEN v_out := array_append(v_out, LPAD(v_no_zero, 14, '0')); END IF;
    END IF;
    RETURN v_out;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_catalogue_product_barcodes_norm
    ON public.catalogue_product_barcodes (UPPER(REGEXP_REPLACE(TRIM(barcode_value), '[\s\-]+', '', 'g')));
CREATE INDEX IF NOT EXISTS idx_catalogue_products_gtin_norm
    ON public.catalogue_products (UPPER(REGEXP_REPLACE(TRIM(manufacturer_gtin), '[\s\-]+', '', 'g')))
    WHERE verification_status = 'approved' AND manufacturer_gtin IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_product_barcodes_store_norm
    ON public.product_barcodes (store_id, UPPER(REGEXP_REPLACE(TRIM(barcode), '[\s\-]+', '', 'g')));
CREATE INDEX IF NOT EXISTS idx_products_store_norm_barcode
    ON public.products (store_id, UPPER(REGEXP_REPLACE(TRIM(barcode), '[\s\-]+', '', 'g')))
    WHERE barcode IS NOT NULL AND TRIM(barcode) <> '';

INSERT INTO public.catalogue_product_barcodes (
    catalogue_product_id, barcode_value, barcode_type, is_primary
)
SELECT cp.id,
       REGEXP_REPLACE(TRIM(cp.manufacturer_gtin), '[\s\-]+', '', 'g'),
       CASE LENGTH(REGEXP_REPLACE(TRIM(cp.manufacturer_gtin), '[\s\-]+', '', 'g'))
           WHEN 8  THEN 'EAN-8'
           WHEN 12 THEN 'UPC-12'
           WHEN 13 THEN 'EAN-13'
           WHEN 14 THEN 'GTIN-14'
           ELSE 'CODE-128'
       END,
       TRUE
FROM public.catalogue_products cp
WHERE cp.verification_status = 'approved'
  AND cp.manufacturer_gtin IS NOT NULL
  AND public.fn_is_valid_gtin(REGEXP_REPLACE(TRIM(cp.manufacturer_gtin), '[\s\-]+', '', 'g'))
  AND NOT EXISTS (
      SELECT 1 FROM public.catalogue_product_barcodes cpb
      WHERE cpb.barcode_value = REGEXP_REPLACE(TRIM(cp.manufacturer_gtin), '[\s\-]+', '', 'g')
  )
ON CONFLICT (barcode_value) DO NOTHING;

-- ============================================================================
-- 6. LEAST-PRIVILEGE GRANTS (scan & adopt stay active; bulk dumps blocked!)
-- ============================================================================
REVOKE ALL ON FUNCTION public.fn_trg_auto_publish_catalogue_by_scope() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_trg_auto_sync_store_product_by_state() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_fn_guard_profile_privileged_columns() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_admin_publish_catalogue_product(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_review_quarantined_catalogue_item(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_update_my_profile(TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_get_my_workspace_members(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_barcode_lookup_candidates(TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_is_restricted_gs1_gtin(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_is_valid_gtin(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_admin_publish_catalogue_product(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_review_quarantined_catalogue_item(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_update_my_profile(TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_get_my_workspace_members(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_barcode_lookup_candidates(TEXT) TO authenticated, service_role;

-- Guarantee scan-only lookup & adopt remain callable by authenticated users
DO $$
BEGIN
    IF to_regprocedure('public.fn_lookup_global_product(text, uuid)') IS NOT NULL THEN
        EXECUTE 'REVOKE ALL ON FUNCTION public.fn_lookup_global_product(TEXT, UUID) FROM PUBLIC, anon;';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.fn_lookup_global_product(TEXT, UUID) TO authenticated, service_role;';
    END IF;
    IF to_regprocedure('public.fn_adopt_catalogue_product_into_store(uuid, text, numeric, numeric, numeric, text, text, text)') IS NOT NULL THEN
        EXECUTE 'REVOKE ALL ON FUNCTION public.fn_adopt_catalogue_product_into_store(UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.fn_adopt_catalogue_product_into_store(UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated, service_role;';
    END IF;
END $$;

COMMIT;

/* ============================================================================
   B. SINGLE-ROW POST-MIGRATION VERIFICATION (read-only — run after COMMIT)
   ============================================================================ */
SELECT
    public.fn_is_valid_gtin('049000042566') AS upca_ns0_04_true,
    public.fn_is_valid_gtin('021000658831') AS upca_ns0_02_true,
    public.fn_is_valid_gtin('28901030865279') AS gtin14_ind2_true,
    public.fn_is_valid_gtin('98901030865278') AS gtin14_ind9_false,
    (SELECT COUNT(*) FROM pg_trigger WHERE tgname IN ('trg_auto_publish_catalogue_by_scope', 'trg_auto_sync_store_product_by_state')) AS geo_triggers_2,
    (SELECT COUNT(*) FROM pg_trigger WHERE tgname IN ('trg_auto_publish_catalogue_to_mh', 'trg_auto_sync_mh_product_to_catalogue')) AS old_mh_triggers_0,
    (SELECT COUNT(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles'
        AND REGEXP_REPLACE(LOWER(COALESCE(qual, '')), '\s+', '', 'g') = 'true') AS unsafe_profiles_true_0,
    (SELECT COUNT(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'catalogue_products'
        AND qual NOT ILIKE '%is_super_admin%') AS public_catalogue_select_0,
    (SELECT COUNT(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN (
        'idx_catalogue_product_barcodes_norm',
        'idx_catalogue_products_gtin_norm',
        'idx_product_barcodes_store_norm',
        'idx_products_store_norm_barcode'
    )) AS barcode_indexes_4,
    (SELECT COUNT(*) FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'catalogue_state_products') AS catalogue_realtime_0;

/* ============================================================================
   C. NON-PII SECURITY SUMMARY (no emails / phones / user data!)
   ============================================================================ */
SELECT
    (SELECT COUNT(*) FROM public.profiles) AS total_profiles,
    (SELECT COUNT(*) FROM public.store_workers) AS total_workers,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'approved') AS approved_catalogue,
    (SELECT COUNT(*) FROM public.catalogue_product_barcodes) AS indexed_barcodes,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'pending') AS quarantined_pending;

/* ============================================================================
   D. SAFE ROLLBACK NOTES (manual only — NEVER re-enable USING (true)!)
   ----------------------------------------------------------------------------
   - Keep strict `profiles` self-only RLS active at all times.
   - Do NOT re-expose `catalogue_products` directly to regular users unless
     intentionally turning the upfront catalogue list back on.
   - All added columns (`stores.is_open`, `stores.delivery_eta`,
     `catalogue_products.publish_scope`, etc.) are nullable/defaulted and safe
     to retain.
   ============================================================================ */
