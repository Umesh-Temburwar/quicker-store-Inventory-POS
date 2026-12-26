-- ============================================================================
-- PHASE 121 — CONSOLIDATED COMPLETE ERP UPGRADE:
--   * Immutable GST/Tax Invoice Snapshots (`sales` & `sale_items`)
--   * Concurrency-safe Invoice Number Sequences (`invoice_sequences` + RPC)
--   * Account Language Preference (`profiles.preferred_language` + RPC)
--   * Device Management (`user_device_security_settings` metadata + RPCs)
--   * Optimistic Settings Versioning (`business_settings.settings_version` + RPC)
--   * Sanitized Settings Audit Event Logger (`fn_record_settings_audit_event`)
--   * Official GS1 Mod-10 GTIN Check-Digit Helper (`fn_is_valid_gtin`)
--
-- File: supabase/migrations/121_phase121_complete_erp_tax_i18n_sync_audit_and_catalogue.sql
-- ============================================================================
-- SAFETY & BACKWARD COMPATIBILITY:
--   * Strictly additive & idempotent (`IF NOT EXISTS`, `CREATE OR REPLACE`).
--   * Does NOT modify or drop existing migrations (115–120 stay untouched).
--   * Historical sales & sale_items keep existing values unchanged.
--   * Never executes automatically against production. Run preflight first!
-- ============================================================================

/* ============================================================================
   A. READ-ONLY PREFLIGHT QUERIES (run BEFORE BEGIN;)
   ============================================================================
SELECT COUNT(*) AS total_sales FROM public.sales;
SELECT COUNT(*) AS total_sale_items FROM public.sale_items;
SELECT COUNT(*) AS total_business_settings FROM public.business_settings;
SELECT COUNT(*) AS total_device_security_rows FROM public.user_device_security_settings;
SELECT to_regclass('public.invoice_sequences') AS existing_invoice_sequences;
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
    IF to_regclass('public.profiles') IS NULL THEN
        v_missing := array_append(v_missing, 'public.profiles');
    END IF;
    IF to_regclass('public.sales') IS NULL THEN
        v_missing := array_append(v_missing, 'public.sales');
    END IF;
    IF to_regclass('public.sale_items') IS NULL THEN
        v_missing := array_append(v_missing, 'public.sale_items');
    END IF;
    IF to_regclass('public.business_settings') IS NULL THEN
        v_missing := array_append(v_missing, 'public.business_settings');
    END IF;
    IF to_regclass('public.user_device_security_settings') IS NULL THEN
        v_missing := array_append(v_missing, 'public.user_device_security_settings (run Phase 115/116 first)');
    END IF;
    IF to_regprocedure('public.fn_resolve_authorized_store(uuid)') IS NULL THEN
        v_missing := array_append(v_missing, 'public.fn_resolve_authorized_store(UUID)');
    END IF;

    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Phase 121 prerequisites are missing: %', array_to_string(v_missing, ', ');
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. IMMUTABLE FINANCIAL & GST TAX SNAPSHOTS ON `sales` AND `sale_items`
--    All columns are nullable so legacy bills remain valid and unchanged.
-- ----------------------------------------------------------------------------
ALTER TABLE public.sales
    ADD COLUMN IF NOT EXISTS taxable_value NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS cgst_amount NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS sgst_amount NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS igst_amount NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS total_tax_amount NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS round_off_amount NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS pricing_mode VARCHAR(20),
    ADD COLUMN IF NOT EXISTS business_gstin_snapshot VARCHAR(20),
    ADD COLUMN IF NOT EXISTS business_state_code_snapshot VARCHAR(8),
    ADD COLUMN IF NOT EXISTS place_of_supply_state_code VARCHAR(8),
    ADD COLUMN IF NOT EXISTS is_gst_invoice_snapshot BOOLEAN,
    ADD COLUMN IF NOT EXISTS tax_snapshot_locked_at TIMESTAMPTZ;

ALTER TABLE public.sale_items
    ADD COLUMN IF NOT EXISTS hsn_sac VARCHAR(16),
    ADD COLUMN IF NOT EXISTS gst_rate NUMERIC(5, 2),
    ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS taxable_value NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS cgst_amount NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS sgst_amount NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS igst_amount NUMERIC(12, 2);

-- Record an immutable snapshot ONCE per sale (refuses to overwrite issued snapshots).
CREATE OR REPLACE FUNCTION public.fn_record_sale_tax_snapshot(
    p_sale_id UUID,
    p_taxable_value NUMERIC,
    p_cgst_amount NUMERIC,
    p_sgst_amount NUMERIC,
    p_igst_amount NUMERIC,
    p_round_off_amount NUMERIC,
    p_pricing_mode TEXT,
    p_business_gstin TEXT DEFAULT NULL,
    p_business_state_code TEXT DEFAULT NULL,
    p_place_of_supply_code TEXT DEFAULT NULL,
    p_is_gst_invoice BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store_id UUID;
    v_sale public.sales%ROWTYPE;
    v_total_tax NUMERIC(12, 2);
BEGIN
    v_store_id := public.fn_resolve_authorized_store(NULL);
    IF v_store_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authorized store required.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_sale FROM public.sales WHERE id = p_sale_id FOR UPDATE;
    IF v_sale.id IS NULL THEN
        RAISE EXCEPTION 'SALE_NOT_FOUND: Sale record does not exist.';
    END IF;

    IF v_sale.store_id IS NOT NULL AND v_sale.store_id <> v_store_id THEN
        RAISE EXCEPTION 'FORBIDDEN: Cross-tenant sale snapshot denied.' USING ERRCODE = '42501';
    END IF;

    IF v_sale.tax_snapshot_locked_at IS NOT NULL THEN
        RAISE EXCEPTION 'SNAPSHOT_IMMUTABLE: Financial tax snapshot is already locked for this invoice.';
    END IF;

    v_total_tax := ROUND(COALESCE(p_cgst_amount, 0) + COALESCE(p_sgst_amount, 0) + COALESCE(p_igst_amount, 0), 2);

    IF ABS(
        (ROUND(COALESCE(p_taxable_value, 0), 2) + v_total_tax + ROUND(COALESCE(p_round_off_amount, 0), 2))
        - ROUND(COALESCE(v_sale.net_amount, 0), 2)
    ) > 1.00 THEN
        RAISE EXCEPTION 'TAX_TOTAL_MISMATCH: Snapshot amounts do not reconcile with persisted sale net_amount.';
    END IF;

    UPDATE public.sales
       SET taxable_value = ROUND(COALESCE(p_taxable_value, 0), 2),
           cgst_amount = ROUND(COALESCE(p_cgst_amount, 0), 2),
           sgst_amount = ROUND(COALESCE(p_sgst_amount, 0), 2),
           igst_amount = ROUND(COALESCE(p_igst_amount, 0), 2),
           total_tax_amount = v_total_tax,
           round_off_amount = ROUND(COALESCE(p_round_off_amount, 0), 2),
           pricing_mode = CASE WHEN p_pricing_mode IN ('inclusive', 'exclusive') THEN p_pricing_mode ELSE 'inclusive' END,
           business_gstin_snapshot = NULLIF(UPPER(TRIM(COALESCE(p_business_gstin, ''))), ''),
           business_state_code_snapshot = NULLIF(TRIM(COALESCE(p_business_state_code, '')), ''),
           place_of_supply_state_code = NULLIF(TRIM(COALESCE(p_place_of_supply_code, '')), ''),
           is_gst_invoice_snapshot = COALESCE(p_is_gst_invoice, FALSE),
           tax_snapshot_locked_at = NOW()
     WHERE id = p_sale_id;

    RETURN jsonb_build_object('ok', TRUE, 'sale_id', p_sale_id, 'total_tax', v_total_tax, 'locked', TRUE);
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. CONCURRENCY-SAFE INVOICE NUMBER SEQUENCES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invoice_sequences (
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    series_key VARCHAR(40) NOT NULL,
    last_value BIGINT NOT NULL DEFAULT 0 CHECK (last_value >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (store_id, series_key)
);

ALTER TABLE public.invoice_sequences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS invoice_sequences_owner_read ON public.invoice_sequences;
CREATE POLICY invoice_sequences_owner_read
ON public.invoice_sequences FOR SELECT
TO authenticated
USING (store_id = public.current_user_store_id() OR public.is_super_admin());

-- No direct client INSERT/UPDATE/DELETE — only through the atomic RPC below.
CREATE OR REPLACE FUNCTION public.fn_allocate_next_invoice_number(
    p_store_id UUID DEFAULT NULL,
    p_prefix TEXT DEFAULT 'INV',
    p_financial_year TEXT DEFAULT 'april_march',
    p_format TEXT DEFAULT 'prefix_fy_seq'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store_id UUID;
    v_clean_prefix TEXT;
    v_fy_label TEXT;
    v_series_key TEXT;
    v_next_seq BIGINT;
    v_year INT := EXTRACT(YEAR FROM CURRENT_DATE)::INT;
    v_month INT := EXTRACT(MONTH FROM CURRENT_DATE)::INT;
    v_start_yr INT;
    v_invoice_no TEXT;
BEGIN
    v_store_id := public.fn_resolve_authorized_store(p_store_id);
    IF v_store_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authorized store required.' USING ERRCODE = '42501';
    END IF;

    v_clean_prefix := COALESCE(NULLIF(REGEXP_REPLACE(UPPER(TRIM(COALESCE(p_prefix, 'INV'))), '[^A-Z0-9-]', '', 'g'), ''), 'INV');
    v_clean_prefix := LEFT(v_clean_prefix, 10);

    IF p_format = 'prefix_yyyymm_seq' THEN
        v_fy_label := LPAD(v_year::TEXT, 4, '0') || LPAD(v_month::TEXT, 2, '0');
        v_series_key := LEFT(v_clean_prefix || ':' || v_fy_label, 40);
    ELSIF p_format = 'prefix_fy_seq' THEN
        IF COALESCE(p_financial_year, 'april_march') = 'april_march' THEN
            v_start_yr := CASE WHEN v_month < 4 THEN v_year - 1 ELSE v_year END;
            v_fy_label := LPAD((v_start_yr % 100)::TEXT, 2, '0') || '-' || LPAD(((v_start_yr + 1) % 100)::TEXT, 2, '0');
        ELSE
            v_fy_label := v_year::TEXT;
        END IF;
        v_series_key := LEFT(v_clean_prefix || ':' || v_fy_label, 40);
    ELSE
        v_fy_label := '';
        v_series_key := LEFT(v_clean_prefix || ':DEFAULT', 40);
    END IF;

    INSERT INTO public.invoice_sequences (store_id, series_key, last_value, updated_at)
    VALUES (v_store_id, v_series_key, 1, NOW())
    ON CONFLICT (store_id, series_key) DO UPDATE
        SET last_value = public.invoice_sequences.last_value + 1,
            updated_at = NOW()
    RETURNING last_value INTO v_next_seq;

    IF p_format = 'prefix_yyyymm_seq' THEN
        v_invoice_no := v_clean_prefix || '-' || v_fy_label || '-' || LPAD(v_next_seq::TEXT, 4, '0');
    ELSIF p_format = 'prefix_fy_seq' THEN
        v_invoice_no := v_clean_prefix || '/' || v_fy_label || '/' || LPAD(v_next_seq::TEXT, 4, '0');
    ELSE
        v_invoice_no := v_clean_prefix || '-' || LPAD(v_next_seq::TEXT, 4, '0');
    END IF;

    RETURN jsonb_build_object(
        'invoice_no', v_invoice_no,
        'sequence', v_next_seq,
        'series_key', v_series_key
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. ACCOUNT-LEVEL PREFERRED LANGUAGE (OPTION C — 10 SUPPORTED LOCALES)
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(8) NOT NULL DEFAULT 'en';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'profiles_preferred_language_check'
    ) THEN
        ALTER TABLE public.profiles
            ADD CONSTRAINT profiles_preferred_language_check
            CHECK (preferred_language IN ('en', 'hi', 'mr', 'gu', 'ta', 'te', 'kn', 'bn', 'pa', 'ml'));
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.fn_set_my_language(p_locale TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_clean TEXT := LOWER(TRIM(COALESCE(p_locale, 'en')));
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
    END IF;

    IF v_clean NOT IN ('en', 'hi', 'mr', 'gu', 'ta', 'te', 'kn', 'bn', 'pa', 'ml') THEN
        RAISE EXCEPTION 'INVALID_LOCALE: Unsupported language code.';
    END IF;

    UPDATE public.profiles
       SET preferred_language = v_clean,
           updated_at = NOW()
     WHERE id = v_uid OR auth_user_id = v_uid;

    RETURN jsonb_build_object('ok', TRUE, 'preferred_language', v_clean);
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. MULTI-DEVICE MANAGEMENT (NO CREDENTIALS, TOKENS, OR HASHES EXPOSED)
-- ----------------------------------------------------------------------------
ALTER TABLE public.user_device_security_settings
    ADD COLUMN IF NOT EXISTS device_type VARCHAR(32) DEFAULT 'browser',
    ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ DEFAULT NOW();

CREATE OR REPLACE FUNCTION public.fn_list_my_devices()
RETURNS TABLE (
    device_id TEXT,
    device_label TEXT,
    device_type TEXT,
    master_lock_enabled BOOLEAN,
    master_unlock_method TEXT,
    last_active_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT d.device_id::TEXT,
           COALESCE(d.device_label, 'Device')::TEXT,
           COALESCE(d.device_type, 'browser')::TEXT,
           COALESCE(d.master_lock_enabled, FALSE),
           COALESCE(d.master_unlock_method, 'both')::TEXT,
           COALESCE(d.last_active_at, d.updated_at, d.created_at)
      FROM public.user_device_security_settings d
     WHERE d.auth_user_id = v_uid
     ORDER BY COALESCE(d.last_active_at, d.updated_at, d.created_at) DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_revoke_my_device(p_device_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_deleted INT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
    END IF;

    DELETE FROM public.user_device_security_settings
     WHERE auth_user_id = v_uid
       AND device_id = TRIM(COALESCE(p_device_id, ''));
    GET DIAGNOSTICS v_deleted = ROW_COUNT;

    RETURN jsonb_build_object('ok', v_deleted > 0, 'deleted', v_deleted);
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. OPTIMISTIC CONCURRENCY VERSIONING FOR `business_settings`
-- ----------------------------------------------------------------------------
ALTER TABLE public.business_settings
    ADD COLUMN IF NOT EXISTS settings_version INTEGER NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION public.fn_update_business_settings_versioned(
    p_store_id UUID,
    p_expected_version INTEGER DEFAULT NULL,
    p_tax_settings JSONB DEFAULT NULL,
    p_billing_preferences JSONB DEFAULT NULL,
    p_regional_settings JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_current public.business_settings%ROWTYPE;
    v_new_version INT;
BEGIN
    IF (SELECT auth.uid()) IS NULL OR NOT public.is_business_owner_member(p_store_id) THEN
        RAISE EXCEPTION 'FORBIDDEN: Only workspace owners can update business settings.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_current FROM public.business_settings WHERE store_id = p_store_id FOR UPDATE;
    IF v_current.store_id IS NOT NULL
       AND p_expected_version IS NOT NULL
       AND v_current.settings_version <> p_expected_version THEN
        RETURN jsonb_build_object(
            'ok', FALSE,
            'conflict', TRUE,
            'current_version', v_current.settings_version,
            'error', 'Settings were updated on another device. Refresh before saving.'
        );
    END IF;

    INSERT INTO public.business_settings (
        store_id, tax_settings, billing_preferences, regional_settings, settings_version, updated_at
    ) VALUES (
        p_store_id,
        COALESCE(p_tax_settings, '{}'::JSONB),
        COALESCE(p_billing_preferences, '{}'::JSONB),
        COALESCE(p_regional_settings, '{}'::JSONB),
        1,
        NOW()
    )
    ON CONFLICT (store_id) DO UPDATE
        SET tax_settings = COALESCE(p_tax_settings, public.business_settings.tax_settings),
            billing_preferences = COALESCE(p_billing_preferences, public.business_settings.billing_preferences),
            regional_settings = COALESCE(p_regional_settings, public.business_settings.regional_settings),
            settings_version = public.business_settings.settings_version + 1,
            updated_at = NOW()
    RETURNING settings_version INTO v_new_version;

    RETURN jsonb_build_object('ok', TRUE, 'conflict', FALSE, 'settings_version', v_new_version);
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. SANITIZED SETTINGS AUDIT EVENT LOGGER (APPEND-ONLY, NEVER LOGS SECRETS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_record_settings_audit_event(
    p_store_id UUID,
    p_action TEXT,
    p_entity_type TEXT DEFAULT 'settings',
    p_entity_id TEXT DEFAULT NULL,
    p_metadata JSONB DEFAULT '{}'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_store_id UUID;
    v_safe_meta JSONB := '{}'::JSONB;
    v_k TEXT;
    v_v JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
    END IF;

    v_store_id := public.fn_resolve_authorized_store(p_store_id);

    -- Strip any sensitive keys server-side before storing audit metadata.
    FOR v_k, v_v IN SELECT key, value FROM jsonb_each(COALESCE(p_metadata, '{}'::JSONB)) LOOP
        IF LOWER(v_k) ~ '(password|passcode|token|secret|api_?key|service_?role|hash)' THEN
            CONTINUE;
        END IF;
        v_safe_meta := v_safe_meta || jsonb_build_object(LEFT(v_k, 60), v_v);
    END LOOP;

    IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
        INSERT INTO public.admin_audit_logs (
            store_id, action, entity_type, entity_id, details, created_by, created_at
        ) VALUES (
            v_store_id,
            LEFT(REGEXP_REPLACE(TRIM(COALESCE(p_action, 'settings.updated')), '[[:cntrl:]]', '', 'g'), 100),
            LEFT(TRIM(COALESCE(p_entity_type, 'settings')), 60),
            LEFT(TRIM(COALESCE(p_entity_id, '')), 120),
            v_safe_meta::TEXT,
            v_uid,
            NOW()
        );
    END IF;

    RETURN jsonb_build_object('ok', TRUE);
EXCEPTION
    WHEN undefined_column THEN
        -- Graceful compatibility if legacy admin_audit_logs columns differ.
        RETURN jsonb_build_object('ok', FALSE, 'reason', 'audit_schema_mismatch');
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. OFFICIAL GS1 MOD-10 GTIN CHECK-DIGIT VALIDATOR (PHASE 12)
-- ----------------------------------------------------------------------------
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

    -- Reject GS1 restricted internal / variable-weight prefixes.
    IF v_clean ~ '^(2|02|04)' THEN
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
-- 8. LEAST-PRIVILEGE GRANTS
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_record_sale_tax_snapshot(UUID, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_allocate_next_invoice_number(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_set_my_language(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_list_my_devices() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_revoke_my_device(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_update_business_settings_versioned(UUID, INTEGER, JSONB, JSONB, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_record_settings_audit_event(UUID, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fn_record_sale_tax_snapshot(UUID, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_allocate_next_invoice_number(UUID, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_set_my_language(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_list_my_devices() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_revoke_my_device(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_update_business_settings_versioned(UUID, INTEGER, JSONB, JSONB, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_record_settings_audit_event(UUID, TEXT, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_is_valid_gtin(TEXT) TO authenticated, service_role;

COMMIT;

/* ============================================================================
   B. POST-MIGRATION VERIFICATION QUERIES (read-only)
   ============================================================================ */
SELECT
    public.fn_is_valid_gtin('8901030865275') AS valid_ean13_example,
    public.fn_is_valid_gtin('8901030865279') AS invalid_ean13_rejected,
    public.fn_is_valid_gtin('2012345678901') AS variable_weight_rejected,
    (SELECT to_regclass('public.invoice_sequences') IS NOT NULL) AS has_invoice_sequences,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='sales' AND column_name='tax_snapshot_locked_at') AS has_sales_tax_snapshot,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles' AND column_name='preferred_language') AS has_profile_language,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='business_settings' AND column_name='settings_version') AS has_settings_version;

/* ============================================================================
   C. ROLLBACK STRATEGY (run manually ONLY if reverting Phase 121)
   ----------------------------------------------------------------------------
   BEGIN;
   DROP FUNCTION IF EXISTS public.fn_record_sale_tax_snapshot(UUID, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, TEXT, BOOLEAN);
   DROP FUNCTION IF EXISTS public.fn_allocate_next_invoice_number(UUID, TEXT, TEXT, TEXT);
   DROP FUNCTION IF EXISTS public.fn_set_my_language(TEXT);
   DROP FUNCTION IF EXISTS public.fn_list_my_devices();
   DROP FUNCTION IF EXISTS public.fn_revoke_my_device(TEXT);
   DROP FUNCTION IF EXISTS public.fn_update_business_settings_versioned(UUID, INTEGER, JSONB, JSONB, JSONB);
   DROP FUNCTION IF EXISTS public.fn_record_settings_audit_event(UUID, TEXT, TEXT, TEXT, JSONB);
   DROP FUNCTION IF EXISTS public.fn_is_valid_gtin(TEXT);
   DROP TABLE IF EXISTS public.invoice_sequences;
   -- Columns added to sales/sale_items/profiles/business_settings/user_device_security_settings
   -- are nullable/defaulted and safe to retain for zero-data-loss rollback.
   COMMIT;
   ============================================================================ */
