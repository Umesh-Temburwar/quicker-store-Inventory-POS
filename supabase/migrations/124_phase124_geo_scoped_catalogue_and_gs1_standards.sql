-- ============================================================================
-- PHASE 124 — GEOGRAPHIC-SCOPE CATALOGUE PUBLISHING & GS1 STANDARDS HARDENING
-- File: supabase/migrations/124_phase124_geo_scoped_catalogue_and_gs1_standards.sql
-- ============================================================================
-- CORRECTIVE SECURITY MIGRATION FOR PHASE 123 (preserves migration history):
--   Fixes two verified defects discovered in the final SQL 123 audit:
--     1. GEOGRAPHIC SCOPE BYPASS: SQL 123's `trg_auto_publish_catalogue_to_mh`
--        published EVERY approved `catalogue_products` row straight into
--        Maharashtra (`'IN', 'MH'`) regardless of geographic origin, and on
--        rejection only deactivated `'IN', 'MH'` instead of ALL state scopes.
--        `trg_auto_sync_mh_product_to_catalogue` was also hardcoded to MH.
--     2. GS1 PREFIX FALSE REJECTIONS: SQL 123's `fn_is_valid_gtin()` rejected
--        `^(2|02|04)` uniformly across all lengths, wrongly rejecting valid
--        UPC-A Number System 0 codes (`021000...`, `049000...`) AND valid
--        GTIN-14 packaging indicator `2` case packs (`2890...`).
--
-- GUARANTEES ENFORCED BY PHASE 124:
--   * `verification_status = 'approved'` ALONE never authorizes Maharashtra
--     (or any other state) publishing.
--   * `publish_scope = 'state'` publishes ONLY to the explicit, validated
--     `(target_country_code, target_state_code)` — MH->MH, GJ->GJ, KA->KA.
--   * `publish_scope = 'national'` requires explicit Super Admin authorization
--     (`national_scope_authorized_by IS NOT NULL` via Super Admin RPC).
--   * `publish_scope = 'unassigned'` (unknown location) publishes NOWHERE.
--   * `verification_status = 'rejected'` immediately deactivates the product
--     across ALL state scopes in `public.catalogue_state_products`.
--   * Store contribution trigger resolves `(country_code, state_code)`
--     SERVER-SIDE from `public.stores`, enforces `catalogue_contribution_consent`
--     & `catalogue_enabled`, copies METADATA ONLY (zero prices/stock/supplier/
--     customer info), and supports ALL active Indian states (not just MH).
--   * Official GS1 General Specifications prefix rules implemented accurately
--     for GTIN-8, GTIN-12 (UPC-A), GTIN-13 (EAN-13), and GTIN-14.
--
-- DO NOT run automatically against production. Review Section A first.
-- ============================================================================

/* ============================================================================
   A. READ-ONLY PREFLIGHT QUERIES (run BEFORE BEGIN;)
   ============================================================================
SELECT
    (SELECT COUNT(*) FROM pg_trigger WHERE tgname IN (
        'trg_auto_publish_catalogue_to_mh',
        'trg_auto_sync_mh_product_to_catalogue',
        'trg_auto_publish_catalogue_by_scope',
        'trg_auto_sync_store_product_by_state'
    )) AS existing_catalogue_triggers,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'approved') AS approved_master,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'pending') AS pending_quarantined,
    (SELECT COUNT(*) FROM public.catalogue_products WHERE verification_status = 'rejected') AS rejected_items,
    (SELECT COUNT(*) FROM public.catalogue_state_products WHERE status = 'approved' AND is_active = TRUE) AS total_active_state_mappings;

SELECT country_code, state_code, status, is_active, COUNT(*) AS rows
FROM public.catalogue_state_products
GROUP BY 1, 2, 3, 4
ORDER BY 1, 2, 3;
============================================================================ */

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. PREREQUISITE GUARD
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_missing TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF to_regclass('public.stores') IS NULL THEN
        v_missing := array_append(v_missing, 'public.stores');
    END IF;
    IF to_regclass('public.products') IS NULL THEN
        v_missing := array_append(v_missing, 'public.products');
    END IF;
    IF to_regclass('public.catalogue_products') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_products');
    END IF;
    IF to_regclass('public.catalogue_product_barcodes') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_product_barcodes');
    END IF;
    IF to_regclass('public.catalogue_states') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_states');
    END IF;
    IF to_regclass('public.catalogue_state_products') IS NULL THEN
        v_missing := array_append(v_missing, 'public.catalogue_state_products');
    END IF;
    IF to_regprocedure('public.is_super_admin()') IS NULL THEN
        v_missing := array_append(v_missing, 'public.is_super_admin()');
    END IF;

    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Phase 124 prerequisites missing: %', array_to_string(v_missing, ', ');
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. ADDITIVE EXPLICIT GEOGRAPHIC SCOPE COLUMNS ON `public.catalogue_products`
--    Existing rows stay 'unassigned' so nothing is retroactively widened.
--    `catalogue_state_products` remains the authoritative state-access table.
-- ----------------------------------------------------------------------------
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

-- Backfill explicit scope ONLY when a product maps unambiguously to 1 state
-- in `catalogue_state_products` (never guesses or assigns unknown rows to MH!).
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

-- ----------------------------------------------------------------------------
-- 2. GS1-ACCURATE MOD-10 GTIN & RESTRICTED-CIRCULATION VALIDATOR
--    Fixes false rejections of valid UPC-A NS-0 (02.../04...) and GTIN-14
--    packaging indicator digits 1-8 (e.g. indicator 2 outer case packs).
-- ----------------------------------------------------------------------------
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
        -- GS1 EAN-8 RCNs start with 0 or 2
        RETURN v_clean ~ '^(0|2)';
    ELSIF v_len = 12 THEN
        -- UPC-A restricted Number Systems are 2 and 4 (NOT 02/04 under NS 0!)
        RETURN v_clean ~ '^(2|4)';
    ELSIF v_len = 13 THEN
        -- EAN-13 restricted circulation: 200-299, 020-029, 040-049
        RETURN v_clean ~ '^(2|02|04)';
    ELSIF v_len = 14 THEN
        -- GTIN-14 indicator 9 = variable-measure; indicators 0-8 check inner 13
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

-- ----------------------------------------------------------------------------
-- 3. REPLACE SQL 123 BLIND-MH TRIGGER WITH STRICT GEO-SCOPED TRIGGER
--    * Approved alone NEVER publishes to Maharashtra!
--    * 'state' publishes ONLY to validated (target_country_code, target_state_code).
--    * 'national' requires Super Admin authorization column.
--    * 'unassigned' publishes NOWHERE.
--    * 'rejected' immediately deactivates ALL state mappings!
-- ----------------------------------------------------------------------------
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
    -- Rule 1: Rejection IMMEDIATELY deactivates ALL state scopes everywhere.
    IF NEW.verification_status = 'rejected' THEN
        UPDATE public.catalogue_state_products
           SET status     = 'rejected',
               is_active  = FALSE,
               updated_at = NOW()
         WHERE catalogue_product_id = NEW.id;
        RETURN NEW;
    END IF;

    -- Rule 2: Only 'approved' rows may be considered for publishing.
    IF NEW.verification_status <> 'approved' THEN
        RETURN NEW;
    END IF;

    -- Index valid manufacturer GTIN barcode once approved (global identity).
    IF NEW.manufacturer_gtin IS NOT NULL AND public.fn_is_valid_gtin(NEW.manufacturer_gtin) THEN
        INSERT INTO public.catalogue_product_barcodes (
            catalogue_product_id, barcode_value, barcode_type, is_primary
        )
        VALUES (
            NEW.id,
            TRIM(NEW.manufacturer_gtin),
            CASE LENGTH(TRIM(NEW.manufacturer_gtin))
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

    -- Rule 3: Explicit STATE scope -> publish ONLY to that exact authorized state.
    IF NEW.publish_scope = 'state' AND v_cc <> '' AND v_sc <> '' THEN
        IF EXISTS (
            SELECT 1 FROM public.catalogue_states cs
            WHERE cs.country_code = v_cc
              AND cs.state_code = v_sc
              AND cs.is_active = TRUE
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
                SET status            = CASE
                                            WHEN public.catalogue_state_products.status = 'rejected'
                                                 AND (TG_OP = 'INSERT' OR OLD.verification_status IS NOT DISTINCT FROM 'rejected')
                                                THEN 'rejected'
                                            ELSE 'approved'
                                        END,
                    is_active         = CASE
                                            WHEN public.catalogue_state_products.status = 'rejected'
                                                 AND (TG_OP = 'INSERT' OR OLD.verification_status IS NOT DISTINCT FROM 'rejected')
                                                THEN FALSE
                                            ELSE TRUE
                                        END,
                    last_published_at = NOW(),
                    approved_at       = COALESCE(public.catalogue_state_products.approved_at, NOW()),
                    updated_at        = NOW();
        END IF;
        RETURN NEW;
    END IF;

    -- Rule 4: Explicit NATIONAL scope -> ONLY when Super Admin authorized it.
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
            SET status            = CASE
                                        WHEN public.catalogue_state_products.status = 'rejected' THEN 'rejected'
                                        ELSE 'approved'
                                    END,
                is_active         = CASE
                                        WHEN public.catalogue_state_products.status = 'rejected' THEN FALSE
                                        ELSE TRUE
                                    END,
                last_published_at = NOW(),
                approved_at       = COALESCE(public.catalogue_state_products.approved_at, NOW()),
                updated_at        = NOW();
        RETURN NEW;
    END IF;

    -- Rule 5: 'unassigned' (unknown location) or unauthorized national -> DO NOT publish!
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

-- ----------------------------------------------------------------------------
-- 4. REPLACE MH-ONLY STORE TRIGGER WITH GENERALIZED STATE-ISOLATED TRIGGER
--    * Works for MH, GJ, KA, and every active Indian state independently.
--    * Reads country_code & state_code SERVER-SIDE from public.stores.
--    * Respects store `catalogue_contribution_consent` & `catalogue_enabled`.
--    * Metadata ONLY — never copies prices, stock, supplier, or customer info.
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_auto_sync_mh_product_to_catalogue ON public.products;
DROP FUNCTION IF EXISTS public.fn_trg_auto_sync_mh_product_to_catalogue();

CREATE OR REPLACE FUNCTION public.fn_trg_auto_sync_store_product_by_state()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_barcode TEXT := TRIM(COALESCE(NEW.barcode, ''));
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

    -- Resolve store's AUTHORITATIVE geographic scope & consent server-side.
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

    -- Unknown location, inactive store, or no consent -> keep strictly private!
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
            'phase124_state_gtin_contribution',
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
        -- Map existing approved GTIN ONLY into THIS consenting store's own state.
        INSERT INTO public.catalogue_state_products (
            catalogue_product_id, country_code, state_code, status, source,
            contribution_count, is_active, first_published_at, last_published_at,
            approved_at, updated_at
        )
        VALUES (
            v_cp_id, v_cc, v_sc, 'approved', 'phase124_state_gtin_contribution',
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

-- ----------------------------------------------------------------------------
-- 5. SUPER-ADMIN AUTHORIZED PRODUCT PUBLISH RPC (EXPLICIT GEO SCOPE REQUIRED)
-- ----------------------------------------------------------------------------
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
    v_gtin TEXT := NULLIF(TRIM(COALESCE(p_manufacturer_gtin, '')), '');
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

    IF v_scope = 'state' THEN
        IF v_sc IS NULL OR NOT EXISTS (
            SELECT 1 FROM public.catalogue_states cs
            WHERE cs.country_code = v_cc AND cs.state_code = v_sc AND cs.is_active = TRUE
        ) THEN
            RETURN jsonb_build_object('ok', FALSE, 'error', 'Valid active target state_code is required for state scope.');
        END IF;
    END IF;

    -- Duplicate check by GTIN or normalized barcode-less identity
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
            'phase124_super_admin_publish',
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

-- ----------------------------------------------------------------------------
-- 6. HARDEN QUARANTINE REVIEW RPC — REQUIRE EXPLICIT GEO SCOPE ON APPROVAL
-- ----------------------------------------------------------------------------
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

    SELECT * INTO v_item
    FROM public.catalogue_products
    WHERE id = p_catalogue_product_id
    FOR UPDATE;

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
        -- Trigger immediately deactivates ALL state scopes in catalogue_state_products!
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

-- ----------------------------------------------------------------------------
-- 7. LEAST-PRIVILEGE GRANTS
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_trg_auto_publish_catalogue_by_scope() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_trg_auto_sync_store_product_by_state() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_admin_publish_catalogue_product(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_review_quarantined_catalogue_item(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_is_restricted_gs1_gtin(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_is_valid_gtin(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_admin_publish_catalogue_product(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_review_quarantined_catalogue_item(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

COMMIT;

/* ============================================================================
   B. POST-MIGRATION VERIFICATION QUERIES (read-only)
   ============================================================================ */
SELECT
    public.fn_is_valid_gtin('8901030865275') AS ean13_valid_true,
    public.fn_is_valid_gtin('8901030865279') AS ean13_bad_check_false,
    public.fn_is_valid_gtin('049000042566')  AS upca_cocacola_valid_true,
    public.fn_is_valid_gtin('021000658831')  AS upca_kraft_valid_true,
    public.fn_is_valid_gtin('28901030865279') AS gtin14_ind2_valid_true,
    public.fn_is_valid_gtin('98901030865278') AS gtin14_ind9_var_false,
    public.fn_is_valid_gtin('201234567899')  AS upca_ns2_rcn_false,
    public.fn_is_valid_gtin('401234567893')  AS upca_ns4_rcn_false,
    public.fn_is_valid_gtin('2012345678903') AS ean13_rcn20_false,
    (SELECT COUNT(*) FROM pg_trigger WHERE tgname IN ('trg_auto_publish_catalogue_by_scope', 'trg_auto_sync_store_product_by_state')) AS active_geo_triggers,
    (SELECT COUNT(*) FROM pg_trigger WHERE tgname IN ('trg_auto_publish_catalogue_to_mh', 'trg_auto_sync_mh_product_to_catalogue')) AS legacy_mh_triggers_removed;

/* ============================================================================
   C. SAFE ROLLBACK (manual only if reverting Phase 124)
   ----------------------------------------------------------------------------
   BEGIN;
   DROP TRIGGER IF EXISTS trg_auto_publish_catalogue_by_scope ON public.catalogue_products;
   DROP TRIGGER IF EXISTS trg_auto_sync_store_product_by_state ON public.products;
   DROP FUNCTION IF EXISTS public.fn_trg_auto_publish_catalogue_by_scope();
   DROP FUNCTION IF EXISTS public.fn_trg_auto_sync_store_product_by_state();
   DROP FUNCTION IF EXISTS public.fn_admin_publish_catalogue_product(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);
   DROP FUNCTION IF EXISTS public.fn_review_quarantined_catalogue_item(UUID, TEXT, TEXT, TEXT, TEXT, TEXT);
   DROP FUNCTION IF EXISTS public.fn_is_restricted_gs1_gtin(TEXT);
   -- Added columns on catalogue_products are nullable/defaulted and safe to retain.
   COMMIT;
   ============================================================================ */
