# Quiker Retail V1 — Database Migration Runbook (Phase 98 & 99)

> **Purpose:** Safe, free-tier-compatible backup, execution, verification and
> rollback procedure for `98_phase98_multi_business_onboarding.sql` and
> `99_phase99_retail_v1_scope_catalogue_and_routing.sql` (Quiker Retail V1).
>
> **Audience:** whoever runs the migration on the target Supabase project.
>
> **Status of this document:** read-only analysis of the repository files. **No
> production SQL has been executed, no production data modified, nothing
> deployed and no paid service activated.** Every SQL block below is read-only
> unless explicitly marked "MUTATING".

---

## 0. Current Known State

| Item | State |
|------|-------|
| Phase 98 (`..._multi_business_onboarding.sql`) | Applied (Phase 99 prerequisite check passed on the live project) |
| Phase 99 first attempt | **FAILED** with PostgreSQL error `22001` (`value too long for type character varying(255)`) during the catalogue backfill |
| Phase 99 file | **Patched** — all capped-column writes now use `LEFT()` (see §3) |
| Wrapper | Both files are wrapped in a single `BEGIN; … COMMIT;` transaction |

**Consequence of the wrapper:** the failed Phase 99 run rolled back **in its
entirety**. No partial Phase 99 objects should exist. §4 provides the SQL to
confirm this before re-running.

---

## 1. Preconditions

Before starting, confirm all of the following:

1. You have the Supabase project's database connection string (`SUPABASE_DB_URL`).
2. Base phases are already applied: `… → 55 → 61 → 87 → 88 → 89 → 90 → 98`.
   Phase 99's prerequisite guard raises a clear exception if `public.business_types`
   (Phase 98) or `public.products` (base catalogue) are missing.
3. You have a maintenance window; **stop writes** (POS billing, stock-in, online
   orders) for the duration of the migration to keep the BEFORE/AFTER snapshots
   exact.

---

## 2. Backup — Supabase Free Tier Compatible

> **Important:** The Supabase Dashboard's *Database → Backups* page (daily
> backups, on-demand backups and PITR) is a **Pro/paid feature**. On the **Free
> tier there are no managed backups**, so you **must** take a logical dump
> yourself. The dump below is the primary, free-tier-compatible backup method.

### 2.1 Record the connection string

Dashboard → **Project Settings → Database → Connection string**. Use the
**direct connection (port 5432)** or the **Session pooler (port 5432)**.

> Do **not** use the **Transaction pooler (port 6543)** — it does not support the
> session semantics `pg_dump`/`pg_restore` require.

PowerShell (Windows):

```powershell
$env:SUPABASE_DB_URL = "postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres"
```

### 2.2 Take the backup (choose ONE)

**Option A — Supabase CLI (recommended, schema + data):**

```bash
# Install once: npm i -g supabase
set STAMP=%DATE:~-4%%DATE:~4,2%%DATE:~7,2%   # cmd.exe; or use Get-Date in PowerShell

supabase db dump --db-url "$SUPABASE_DB_URL" \
  --schema public \
  -f "backup_quiker_pre_phase99_public.sql"
```

**Option B — pg_dump (custom format; fastest to restore):**

```bash
pg_dump "$SUPABASE_DB_URL" \
  --schema=public \
  --no-owner --no-privileges \
  --format=custom \
  -f "backup_quiker_pre_phase99.dump"
```

**Option C — pg_dump (plain SQL, human-readable):**

```bash
pg_dump "$SUPABASE_DB_URL" \
  --schema=public \
  --no-owner --no-privileges \
  -f "backup_quiker_pre_phase99.sql"
```

Keep the backup **off** the project machine (download / external drive). Record
its size and checksum:

```powershell
Get-FileHash .\backup_quiker_pre_phase99*.dump -Algorithm SHA256
```

### 2.3 Fallback backup (manual CSV, partial only)

If `pg_dump`/CLI is unavailable, export the critical tables from
**Dashboard → Table Editor → Export as CSV**:

`stores`, `profiles`, `products`, `product_barcodes`, `batches`, `sales`,
`sale_items`, `udhar_customers`, `udhar_transactions`, `purchases`, `expenses`,
`business_types`, `business_settings`, `business_memberships`.

> This is a **partial** backup (no constraints, triggers, RLS, or RPCs). Use it
> only as a data safety net, never as the sole backup.

### 2.4 Restore instructions (only in an emergency)

> **MUTATING — this overwrites the `public` schema. Use only for disaster
> recovery and only after explicit approval.**

**From custom-format dump (Option B):**

```bash
pg_restore --dbname "$SUPABASE_DB_URL" \
  --schema=public --no-owner --no-privileges \
  --clean --if-exists \
  "backup_quiker_pre_phase99.dump"
```

**From plain SQL dump (Option A / Option C):**

```bash
psql "$SUPABASE_DB_URL" -f "backup_quiker_pre_phase99.sql"
```

**Restore notes:**

- `--clean --if-exists` drops existing objects before recreating them.
- After a restore, run `NOTIFY pgrst, 'reload schema';` so PostgREST picks up the
  schema again.
- Storage objects (product images in the `product_images` bucket) are **not**
  included in a logical DB dump; back those up separately if needed.

---

## 3. The `22001` Fix — Truncation Points (already patched)

The previous failure came from backfilling source strings longer than the new
columns' `VARCHAR` limits. Every such write is now capped with `LEFT()`. Original
source values are **never modified** (the migration only reads them).

| Destination column | Limit | Source column | Guard in file |
|---|---|---|---|
| `catalogue_products.product_name` | 255 | `products.name` | `LEFT(p.name, 255)` |
| `catalogue_products.product_name_en` | 255 | `products.name` | `LEFT(p.name, 255)` |
| `catalogue_products.brand` | 150 | `products.brand` | `LEFT(p.brand, 150)` |
| `business_database_assignments.registered_state` | 100 | `stores.state` | `LEFT(s.state, 100)` |
| `business_database_assignments.city` | 120 | `stores.city` | `LEFT(s.city, 120)` |
| `fn_get_business_database_assignment` local vars | 100/120 | `stores.state/city` | `LEFT(...)` in the `SELECT` |

`barcode`, `gtin`, `image_url`, `source_url`, `product_description` are `TEXT`
(no length limit) and are not truncated.

### 3.1 Truncation impact report (read-only, run BEFORE the migration)

```sql
-- How many source rows would be truncated by LEFT()?
SELECT 'products.name  (>255)' AS source_column, COUNT(*) AS rows_affected
FROM public.products WHERE length(name) > 255
UNION ALL SELECT 'products.brand (>150)', COUNT(*) FROM public.products WHERE length(brand) > 150
UNION ALL SELECT 'stores.state   (>100)', COUNT(*) FROM public.stores   WHERE length(state) > 100
UNION ALL SELECT 'stores.city    (>120)', COUNT(*) FROM public.stores   WHERE length(city) > 120;

-- Inspect the offending rows (originals are preserved in the source tables)
SELECT id, LEFT(name, 80) AS name_head, length(name) AS full_len
FROM public.products WHERE length(name) > 255
ORDER BY length(name) DESC LIMIT 50;

SELECT id, LEFT(brand, 60) AS brand_head, length(brand) AS full_len
FROM public.products WHERE length(brand) > 150
ORDER BY length(brand) DESC LIMIT 50;
```

### 3.2 Original-value preservation (assertion, run AFTER)

```sql
-- Originals must be untouched: compare against the BEFORE snapshot (§5).
SELECT MAX(length(name)) AS max_name_len, MAX(length(brand)) AS max_brand_len
FROM public.products;
SELECT MAX(length(state)) AS max_state_len, MAX(length(city)) AS max_city_len
FROM public.stores;
```

Phase 99 performs **no** `UPDATE` of `products.name`, `products.brand`,
`stores.state` or `stores.city`, so these maxima must be **identical** before and
after.

### 3.3 Truncation-related duplicate / metadata conflict check

```sql
-- The backfill is one catalogue row per DISTINCT barcode, so a truncated
-- product_name can collide across rows WITHOUT violating any constraint —
-- catalogue_products has NO unique constraint on product_name.
SELECT COUNT(*) AS distinct_barcodes FROM (
  SELECT DISTINCT TRIM(barcode) AS b FROM public.products
  WHERE barcode IS NOT NULL AND TRIM(barcode) <> ''
) x;

-- barcode is TEXT and is NOT truncated, so the UNIQUE(barcode) on
-- catalogue_product_barcodes cannot be broken by truncation. Assertion after run:
SELECT COUNT(*) AS catalogue_products,
       COUNT(DISTINCT barcode) AS distinct_barcodes_in_catalogue
FROM public.catalogue_products;   -- expect the two numbers to be EQUAL
```

**Conclusion (analysis):** truncation cannot create a duplicate-key or metadata
conflict in Phase 99 — the only unique key involved (`barcode`) is `TEXT` and is
never truncated, and no unique constraint uses the truncated text columns.

---

## 4. Verify the Previous Failed Run Fully Rolled Back (read-only)

Run this **before** re-running. Because Phase 99 is inside a single transaction,
a failed run leaves nothing behind — the objects below must all be absent.

```sql
SELECT
  to_regclass('public.indian_states')                   AS t_indian_states,        -- expect NULL
  to_regclass('public.catalogue_categories')            AS t_catalogue_categories, -- expect NULL
  to_regclass('public.catalogue_products')              AS t_catalogue_products,   -- expect NULL
  to_regclass('public.catalogue_product_barcodes')      AS t_catalogue_barcodes,   -- expect NULL
  to_regclass('public.catalogue_moderation_queue')      AS t_moderation_queue,     -- expect NULL
  to_regclass('public.business_database_assignments')   AS t_routing;              -- expect NULL

-- The additive link column must NOT exist yet
SELECT COUNT(*) AS link_column_present                  -- expect 0
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'products'
  AND column_name = 'catalogue_product_id';

-- The Phase 99 helper RPCs must NOT exist yet
SELECT proname FROM pg_proc
WHERE proname IN (
  'fn_validate_gtin','fn_normalize_barcode','fn_lookup_product_by_barcode',
  'fn_submit_catalogue_product','fn_get_business_database_assignment'
);   -- expect 0 rows
```

If any object is present, the failed run did **not** roll back cleanly — stop and
investigate before proceeding.

---

## 5. BEFORE Snapshot (read-only)

Record every number. Keep the output for the AFTER comparison.

```sql
-- 5.1 Row counts — all existing tables
SELECT 'stores'                AS entity, COUNT(*) FROM public.stores
UNION ALL SELECT 'profiles',              COUNT(*) FROM public.profiles
UNION ALL SELECT 'products',              COUNT(*) FROM public.products
UNION ALL SELECT 'product_barcodes',      COUNT(*) FROM public.product_barcodes
UNION ALL SELECT 'batches',               COUNT(*) FROM public.batches
UNION ALL SELECT 'suppliers',             COUNT(*) FROM public.suppliers
UNION ALL SELECT 'purchases',             COUNT(*) FROM public.purchases
UNION ALL SELECT 'sales',                 COUNT(*) FROM public.sales
UNION ALL SELECT 'sale_items',            COUNT(*) FROM public.sale_items
UNION ALL SELECT 'udhar_customers',       COUNT(*) FROM public.udhar_customers
UNION ALL SELECT 'udhar_transactions',    COUNT(*) FROM public.udhar_transactions
UNION ALL SELECT 'expenses',              COUNT(*) FROM public.expenses
ORDER BY entity;

-- 5.2 Stock quantities (must be untouched by Phase 99)
SELECT COUNT(*) AS products_with_stock,
       COALESCE(SUM(stock_quantity), 0) AS total_stock_quantity
FROM public.products;

SELECT COUNT(*) AS active_batches,
       COALESCE(SUM(qty_remaining), 0) AS total_batch_qty_remaining
FROM public.batches WHERE status = 'ACTIVE';

-- 5.3 Sales totals / invoices (invoices == sales rows; there is no separate table)
SELECT COUNT(*)                         AS invoice_count,
       COALESCE(SUM(net_amount), 0)     AS total_net_amount,
       COALESCE(SUM(total_amount), 0)   AS total_gross_amount,
       COALESCE(SUM(discount), 0)       AS total_discount
FROM public.sales;

SELECT payment_mode, COUNT(*), COALESCE(SUM(net_amount), 0) AS net
FROM public.sales GROUP BY payment_mode ORDER BY payment_mode;

SELECT COUNT(*) AS sale_item_count, COALESCE(SUM(total_price), 0) AS total_line_value
FROM public.sale_items;

-- 5.4 Customer credit balances (Udhar Khata)
SELECT COUNT(*)                            AS customer_count,
       COALESCE(SUM(total_credit), 0)      AS total_credit,
       COALESCE(SUM(total_paid), 0)        AS total_paid,
       COALESCE(SUM(current_balance), 0)   AS total_outstanding
FROM public.udhar_customers;

SELECT COUNT(*) AS tx_count, COALESCE(SUM(amount), 0) AS tx_amount
FROM public.udhar_transactions;

-- 5.5 Products / barcodes structural snapshot
SELECT COUNT(*)                        AS product_count,
       COUNT(*) FILTER (WHERE barcode IS NOT NULL AND TRIM(barcode) <> '') AS barcoded_products,
       COUNT(DISTINCT TRIM(barcode)) FILTER (WHERE barcode IS NOT NULL AND TRIM(barcode) <> '')
                                       AS distinct_barcodes,
       MAX(length(name))               AS max_name_len,
       MAX(length(brand))              AS max_brand_len
FROM public.products;

SELECT COUNT(*) AS product_barcode_rows,
       COUNT(DISTINCT barcode) AS distinct_barcodes
FROM public.product_barcodes;
```

---

## 6. Execute the Migration (MUTATING — requires approval)

> Do not run until §4 passes and §5 is recorded.

```text
STEP 6.1  (only if Phase 98 is NOT already applied)
          supabase/98_phase98_multi_business_onboarding.sql

STEP 6.2  supabase/99_phase99_retail_v1_scope_catalogue_and_routing.sql
          -> expect final row: "✅ Migration Phase 99 successful"
```

If STEP 6.2 still errors, capture the exact message + line number and stop.

---

## 7. AFTER Verification (read-only)

```sql
-- 7.1 Core tables unchanged (compare 1:1 against §5.1)
SELECT 'stores'                AS entity, COUNT(*) FROM public.stores
UNION ALL SELECT 'profiles',              COUNT(*) FROM public.profiles
UNION ALL SELECT 'products',              COUNT(*) FROM public.products
UNION ALL SELECT 'product_barcodes',      COUNT(*) FROM public.product_barcodes
UNION ALL SELECT 'batches',               COUNT(*) FROM public.batches
UNION ALL SELECT 'suppliers',             COUNT(*) FROM public.suppliers
UNION ALL SELECT 'purchases',             COUNT(*) FROM public.purchases
UNION ALL SELECT 'sales',                 COUNT(*) FROM public.sales
UNION ALL SELECT 'sale_items',            COUNT(*) FROM public.sale_items
UNION ALL SELECT 'udhar_customers',       COUNT(*) FROM public.udhar_customers
UNION ALL SELECT 'udhar_transactions',    COUNT(*) FROM public.udhar_transactions
UNION ALL SELECT 'expenses',              COUNT(*) FROM public.expenses
ORDER BY entity;

-- 7.2 Stock & sales & balances unchanged (compare against §5.2 / §5.3 / §5.4)
SELECT COALESCE(SUM(stock_quantity), 0) AS total_stock_quantity FROM public.products;
SELECT COALESCE(SUM(qty_remaining), 0)  AS total_batch_qty_remaining
FROM public.batches WHERE status = 'ACTIVE';
SELECT COUNT(*) AS invoice_count, COALESCE(SUM(net_amount), 0) AS total_net_amount
FROM public.sales;
SELECT COALESCE(SUM(current_balance), 0) AS total_outstanding FROM public.udhar_customers;

-- 7.3 New Retail V1 objects seeded correctly
SELECT
  (SELECT COUNT(*) FROM public.business_types WHERE is_active = TRUE) AS active_business_types, -- expect 25
  (SELECT COUNT(*) FROM public.catalogue_categories WHERE level = 1)  AS primary_categories,    -- expect 12
  (SELECT COUNT(*) FROM public.catalogue_categories WHERE level = 2)  AS subcategories,         -- expect 90+
  (SELECT COUNT(*) FROM public.indian_states)                         AS states_and_uts,        -- expect 36
  (SELECT COUNT(*) FROM public.catalogue_products)                    AS global_catalogue_products,
  (SELECT COUNT(*) FROM public.catalogue_product_barcodes)            AS catalogue_barcode_rows,
  (SELECT COUNT(*) FROM public.business_database_assignments)         AS business_routing_rows;

-- 7.4 Backfill correctness
SELECT COUNT(*) AS products_without_stock_change
FROM public.products WHERE stock_quantity IS NULL;              -- expect 0

SELECT COUNT(*) AS linked_products
FROM public.products WHERE catalogue_product_id IS NOT NULL;    -- > 0

-- No product may link to a catalogue row with a DIFFERENT barcode
SELECT COUNT(*) AS mismatched_links
FROM public.products p
JOIN public.catalogue_products cp ON cp.id = p.catalogue_product_id
WHERE TRIM(p.barcode) <> cp.barcode;                            -- expect 0

-- Truncation did not break the UNIQUE barcode key
SELECT COUNT(*) AS catalogue_products,
       COUNT(DISTINCT barcode) AS distinct_barcodes
FROM public.catalogue_products;   -- expect the two numbers to be EQUAL

-- Originals preserved (must equal §5.5 maxima)
SELECT MAX(length(name)) AS max_name_len, MAX(length(brand)) AS max_brand_len FROM public.products;

-- 7.5 GTIN helpers sanity
SELECT public.fn_validate_gtin('4006381333931') AS should_be_true,
       public.fn_normalize_barcode(' 4006381333931 ') AS normalized;
```

**Pass criteria:** every §7.1 count equals §5.1; §7.2 totals equal §5.2–5.4;
§7.3 matches the expected seeds; §7.4 returns `0` where noted.

---

## 8. Idempotency, Re-run & Config-preservation Analysis

### 8.1 Phase 99 idempotency — PASS

- `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`.
- Seeds use `INSERT … ON CONFLICT (key/code) DO UPDATE`.
- Policies use `DROP POLICY IF EXISTS` then `CREATE POLICY`.
- Functions use `CREATE OR REPLACE FUNCTION`.
- Backfill uses `WHERE NOT EXISTS` / `ON CONFLICT DO NOTHING`.
- The business-type soft-deactivate `UPDATE` is idempotent.

### 8.2 Phase 98 idempotency — PASS

- `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`,
  `ADD COLUMN IF NOT EXISTS`.
- `business_types` seed: `ON CONFLICT (code) DO NOTHING`.
- `business_branches` backfill: `WHERE NOT EXISTS (… for this store)`.
- `business_memberships` backfill: `ON CONFLICT (auth_user_id, store_id) DO NOTHING`.
- `business_settings` seed: `ON CONFLICT (store_id) DO NOTHING`.
- `profiles.active_store_id` backfill: `UPDATE … WHERE active_store_id IS NULL`
  (fills only empty values).

### 8.3 Will re-running 98/99 overwrite existing business configuration?

| Data | Effect of re-run | Verdict |
|------|------------------|---------|
| `stores.business_type_code`, `stores.custom_business_type` | Not written by 98/99 at all | **Preserved** |
| `business_settings` (owner tax/billing prefs) | `ON CONFLICT (store_id) DO NOTHING` | **Preserved** |
| `business_categories` (owner's selected categories) | Only inserted inside `fn_create_business_workspace` on new stores; re-run does not touch existing rows | **Preserved** |
| `business_memberships`, `business_branches`, `business_counters` | `ON CONFLICT DO NOTHING` / `WHERE NOT EXISTS` | **Preserved** |
| `business_types` **reference** seed rows | Phase 99 `ON CONFLICT (code) DO UPDATE` **does** refresh `name`, `group_key`, `group_label`, `suggested_*`, and soft-deactivates non-V1 presets (`is_active = FALSE`) | **Intended refresh** (reference data only, not per-business config) |

**Important nuance:** `business_types.is_active = FALSE` for non-V1 presets is
**reference-visibility only**. It never changes `stores.business_type_code` of an
already-onboarded business, so an existing shop on a non-V1 type keeps working;
it only disappears from the onboarding picker.

---

## 9. Security Verification — RLS, Grants, RPC Authorization, Cross-Tenant

### 9.1 RLS enabled

```sql
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN ('indian_states','catalogue_categories','catalogue_products',
                    'catalogue_product_barcodes','catalogue_moderation_queue',
                    'business_database_assignments')
ORDER BY tablename;   -- rowsecurity must be TRUE for all
```

### 9.2 Policies present

```sql
SELECT tablename, policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('indian_states','catalogue_categories','catalogue_products',
                    'catalogue_product_barcodes','catalogue_moderation_queue',
                    'business_database_assignments')
ORDER BY tablename, policyname;
```

### 9.3 Grants

```sql
SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('indian_states','catalogue_categories','catalogue_products',
                     'catalogue_product_barcodes','catalogue_moderation_queue',
                     'business_database_assignments')
ORDER BY table_name, grantee, privilege_type;
-- Expect: reference tables SELECT for anon+authenticated;
-- catalogue/moderation SELECT, INSERT, UPDATE for authenticated (no DELETE);
-- routing SELECT for authenticated.
```

### 9.4 RPC authorization (SECURITY DEFINER hardening)

```sql
SELECT proname, prosecdef, proconfig, proacl
FROM pg_proc
WHERE proname IN ('fn_lookup_product_by_barcode','fn_submit_catalogue_product',
                  'fn_get_business_database_assignment')
ORDER BY proname;
-- Expect: prosecdef = t, proconfig contains 'search_path=public, pg_temp',
--         and proacl NOT contain '=X/' for PUBLIC (PUBLIC revoked).
```

### 9.5 Cross-tenant isolation tests (scratch transaction — never on live data)

```sql
-- Replace <userA_uid>, <storeB_id>, <bB_barcode> with real test values.
BEGIN;
SET LOCAL role authenticated;
SET LOCAL request.jwt.claims = '{"sub":"<userA_uid>"}';

-- T4  A must NOT see B's products
SELECT COUNT(*) FROM public.products WHERE store_id = '<storeB_id>';            -- expect 0
-- T5  Barcode lookup must not leak B's inventory
SELECT public.fn_lookup_product_by_barcode('<bB_barcode>', '<storeB_id>');      -- found=false OR match_scope='global'
-- T6  Routing resolver must reject a non-member
SELECT public.fn_get_business_database_assignment('<storeB_id>');               -- expect FORBIDDEN
-- T8  Routing rows are member-scoped
SELECT COUNT(*) FROM public.business_database_assignments WHERE store_id = '<storeB_id>'; -- expect 0
ROLLBACK;
```

---

## 10. Rollback Procedure & Data-Loss Analysis

### 10.1 Phase 99 rollback

```text
supabase/99_phase99_retail_v1_scope_catalogue_and_routing_rollback.sql
```

It drops the 5 RPCs, the `products.catalogue_product_id` column + index, the 6 new
tables, and reactivates all business-type presets. It never touches `products`,
`product_barcodes`, `batches`, `sales`, `sale_items`, `udhar_*`, `purchases` or
`expenses` rows.

### 10.2 Phase 98 rollback (emergency only)

```text
supabase/98_phase98_multi_business_onboarding_rollback.sql
```

Drops onboarding tables and the `stores`/`profiles` workspace columns. The file
itself warns to review before running on an environment with live onboarding data.

### 10.3 Does rollback remove legitimate newly-created data? — **YES (warning)**

| Rollback target | Data lost? | Notes |
|---|---|---|
| `products.catalogue_product_id` (Phase 99) | **Metadata only** | Derived from `barcode`; fully reproducible by re-running Phase 99 |
| `catalogue_products`, `catalogue_product_barcodes`, `catalogue_moderation_queue`, `business_database_assignments`, `business_categories`… | **YES** | Any catalogue rows, submitted barcodes, pending moderation items and routing rows created **after** the migration are permanently deleted (`DROP TABLE … CASCADE`) |
| `indian_states`, `catalogue_categories` | **YES** | Reference data (re-seeded on the next Phase 99 run) |
| `business_types` | No rows deleted | Presets are re-activated (`is_active = TRUE`), not removed |
| Phase 98 rollback: `business_memberships`, `business_settings`, `business_categories`, `business_branches`, `business_counters`, `business_invitations`, `onboarding_drafts` | **YES** | Destroys live onboarding/workspace configuration |

**Rule:** a rollback is safe *only* while the new catalogue domain is still
unpopulated (i.e., before users submit catalogue/moderated data). Afterwards,
prefer a forward fix over a rollback, or export the new tables first.

---

## 11. Final Migration Readiness Checklist

| # | Criterion | Status | Notes |
|---|-----------|--------|-------|
| 1 | `22001` overflow fix applied to all capped columns | **PASS** | §3, all `LEFT()` guards present |
| 2 | Free-tier backup method documented & available | **PASS** | §2 (logical dump; no paid backup needed) |
| 3 | Restore instructions available | **PASS** | §2.4 |
| 4 | BEFORE/AFTER verification for all core tables, stock, sales, invoices, balances, products, barcodes | **PASS** | §5 / §7 |
| 5 | Truncation impact reportable; originals preserved | **PASS** | §3.1–3.2 |
| 6 | Truncation duplicate / metadata conflict | **PASS** | §3.3 — none possible (`barcode` is TEXT, not truncated) |
| 7 | Previous failed run fully rolled back (verifiable) | **PENDING (verify at runtime)** | §4 must return all-NULL before re-run |
| 8 | Re-run 98/99 does not overwrite business configs | **PASS** | §8.3 (`business_types` reference refresh is intended) |
| 9 | Migration idempotency | **PASS** | §8.1, §8.2 |
| 10 | Rollback is idempotent | **PASS** | `DROP … IF EXISTS` throughout |
| 11 | Rollback does not remove newly-created legitimate data | **FAIL (by design)** | §10.3 — drops the new catalogue domain; do not roll back after real usage |
| 12 | RLS enabled on all 6 new tables | **PASS (verify at runtime)** | §9.1 |
| 13 | Grants minimal (no `DELETE`, no `PUBLIC`) | **PASS (verify at runtime)** | §9.3 |
| 14 | RPC `SECURITY DEFINER` + `search_path` pinned + `PUBLIC` revoked | **PASS (verify at runtime)** | §9.4 |
| 15 | Cross-tenant isolation | **PASS (verify at runtime)** | §9.5 |
| 16 | Apply Phase 99 to live project + run §7/§9 checks | **PENDING** | blocked on your approval |
| 17 | F1 — tighten catalogue write policies when moderation UI lands | **PENDING** | not started (awaiting approval) |
| 18 | F2 — wire `fn_validate_gtin` into a CHECK/trigger | **PENDING** | not started (awaiting approval) |

**No migration-correctness FAIL items.** The single **FAIL** (§11.11) is a
rollback-design caveat, not a forward-migration defect.

---

## 12. One-line Order of Operations

```text
§2 backup  ->  §4 confirm rollback  ->  §5 BEFORE  ->  §6 run 98 (if needed) then 99
           ->  §7 AFTER  ->  §9 security checks  ->  keep the §5/§7 output as evidence
```
