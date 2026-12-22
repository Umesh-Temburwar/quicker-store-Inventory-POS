# Quiker Retail — Global Barcode Catalogue Migration Runbook (Phase 102 → 107)

> **Purpose:** Safe, free-tier-compatible backup, execution, verification and
> rollback procedure for the global shared barcode catalogue phases:
>
> | Phase | File | Purpose |
> |---|---|---|
> | 102 | `102_phase102_global_barcode_catalogue.sql` | **FRESH-INSTALL** — creates the global catalogue tables + `products.catalogue_product_id` |
> | 103 | `103_backfill_catalogue_from_products.sql` | Backfills the global catalogue from existing store products |
> | 104 | `104_phase104_global_product_search_and_inventory_visibility.sql` | Global product search + inventory visibility (security-hardened) |
> | 105 | `105_phase105_adopt_catalogue_product_into_inventory.sql` | Adopt a catalogue product into a store's own inventory |
> | 106 | `106_phase106_publish_unknown_barcode_to_shared_catalogue.sql` | Publish an unknown barcode to the shared catalogue (auto-publish switch) |
> | 107 | `107_phase107_location_aware_global_barcode_catalogue.sql` | Location-aware catalogue, contributions, moderation, GS1 validation |
>
> **Audience:** whoever runs the migration on the target Supabase project.
>
> **Status of this document:** read-only analysis of the repository files.
> **No production SQL has been executed, no production data modified, nothing
> deployed and no paid service activated.** Every SQL block below is read-only
> unless explicitly marked **MUTATING**.

---

## 0. Execution Status — Confirmed vs Unconfirmed

> **Important:** the local SQL files existing is **not** proof that the migration
> was applied to any Supabase project. Nothing in this runbook has been executed
> by the documentation author.

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Migration files 102–107 exist locally | **CONFIRMED** | `supabase/migrations/` listing |
| 2 | Rollback files 104–107 exist locally | **CONFIRMED** | `supabase/rollbacks/` listing |
| 3 | Rollback files for **102 / 103** exist locally | **CONFIRMED ABSENT** | No `102_*` / `103_*` rollback file exists (see §12) |
| 4 | Phase 102 applied on the live project | **UNCONFIRMED** | Not verifiable from files; verify with §6.0 |
| 5 | Phases 104–107 applied on the live project | **UNCONFIRMED** | Not verifiable from files; verify with §8 |
| 6 | Frontend RPC calls match migration definitions | **CONFIRMED** | `src/lib/barcodeService.ts`, `src/context/StoreContext.tsx` vs migrations |
| 7 | TypeScript build of the frontend | **PASS** | `npm run typecheck` / `npm run build` (0 errors) |

> **Interpretation:** treat phases 102–107 as **implemented in source** and
> **not confirmed as executed**. Confirm each with the verification queries below
> before assuming the catalogue works end-to-end.

---

## 1. File Inventory

### 1.1 Migrations (`supabase/migrations/`)

| File | Notes |
|---|---|
| `102_phase102_global_barcode_catalogue.sql` | **DESTRUCTIVE**: `DROP TABLE ... CASCADE` on the 4 catalogue tables + drops `products.catalogue_product_id`. Run **only once** on a fresh catalogue. |
| `103_backfill_catalogue_from_products.sql` | Data backfill (`INSERT`/`UPDATE`), idempotent by `NOT IN` / `NOT EXISTS` guards. |
| `104_phase104_global_product_search_and_inventory_visibility.sql` | RPCs + RLS + grants. Re-runnable. |
| `105_phase105_adopt_catalogue_product_into_inventory.sql` | Single RPC. Re-runnable. |
| `106_phase106_publish_unknown_barcode_to_shared_catalogue.sql` | `catalogue_config` table + publish RPC. Re-runnable. |
| `107_phase107_location_aware_global_barcode_catalogue.sql` | Adds store geo columns, contribution/conflict/report tables, location-aware search, admin RPCs. Re-runnable. |

### 1.2 Rollbacks (`supabase/rollbacks/` — never auto-run)

| File | Removes | Data-loss caveat |
|---|---|---|
| `104_..._rollback.sql` | `fn_search_global_products`, `fn_resolve_authorized_store`, 2 trgm indexes; restores Phase 102 `fn_lookup_global_product` + policies | No product/inventory data lost |
| `105_..._rollback.sql` | `fn_adopt_catalogue_product_into_store` | Adopted products already in a store remain |
| `106_..._rollback.sql` | `fn_publish_product_to_catalogue`, `catalogue_config` table | Published catalogue rows remain |
| `107_..._rollback.sql` | Phase 107 RPCs, `catalogue_contributions`/`conflicts`/`reports` tables, extra `catalogue_products`/`stores` columns, rate-limit key | **Contribution/location rows are dropped** |
| **102 / 103** | — | **No rollback file exists** (see §12.4) |

---

## 2. Dependency & Execution Order

```
Presupposed base: … → 87 → 88 → 89 → 90 → (85 for stores.city/state/pincode) → 98 → 99/100 → 101
Then the catalogue chain:

  102 ──► 103 ──► 104 ──► 105 ──► 106 ──► 107
   │                     │      │      │
   │                     │      │      └─ needs catalogue_config (106) + catalogue tables (102)
   │                     │      └──────── needs catalogue_config (102 tables)
   │                     └─────────────── re-uses fn_resolve_authorized_store (self-defined too)
   └───────────────────────────────────── creates the catalogue tables everything depends on
```

**Hard prerequisites enforced by guards / code:**

| Phase | Requires |
|---|---|
| 103 | 102 (`catalogue_products`, `catalogue_product_barcodes`) |
| 104 | 102 (reuses `current_user_store_id()`, `is_super_admin()`) |
| 105 | 102 + approved catalogue rows; self-defines `fn_resolve_authorized_store` |
| 106 | 102 (self-defines `fn_resolve_authorized_store`; creates `catalogue_config`) |
| 107 | **102 and 106** — raises a clear exception if `catalogue_config` (106) is missing |

> **Note:** Phases 104, 105, 106 and 107 each re-create
> `public.fn_resolve_authorized_store` identically, so they are individually
> self-sufficient for authorization. 107 is **not** self-sufficient for
> `catalogue_config` (it deliberately depends on 106).

---

## 3. Backup — Supabase Free Tier Compatible

> The Supabase Dashboard **Backups / PITR** features are **Pro/paid**. On the
> **Free tier you must take a logical dump yourself** — this is the primary backup.

### 3.1 Connection string

Dashboard → **Project Settings → Database → Connection string**. Use the **direct
connection (5432)** or **Session pooler (5432)** — **not** the Transaction pooler (6543).

```powershell
$env:SUPABASE_DB_URL = "postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres"
```

### 3.2 Take the backup (choose ONE)

```bash
# Option A — Supabase CLI (schema + data):
supabase db dump --db-url "$SUPABASE_DB_URL" --schema public -f "backup_quiker_pre_catalogue.sql"

# Option B — pg_dump custom format (fastest restore):
pg_dump "$SUPABASE_DB_URL" --schema=public --no-owner --no-privileges --format=custom -f "backup_quiker_pre_catalogue.dump"

# Option C — pg_dump plain SQL:
pg_dump "$SUPABASE_DB_URL" --schema=public --no-owner --no-privileges -f "backup_quiker_pre_catalogue.sql"
```

Keep it off the project machine; record size + checksum:

```powershell
Get-FileHash .\backup_quiker_pre_catalogue.dump -Algorithm SHA256
```

### 3.3 Critical tables for a partial CSV fallback

`stores`, `products`, `product_barcodes`, `batches`, `sales`, `sale_items`,
`catalogue_products`, `catalogue_product_barcodes`, `catalogue_moderation_queue`,
`catalogue_contributions`, `catalogue_conflicts`, `catalogue_reports`.

> Partial only (no constraints/RLS/RPC). Never the sole backup.

---

## 4. BEFORE Snapshot (read-only)

Record every number; keep the output as evidence.

```sql
-- 4.1 Core integrity baselines (must be unchanged AFTER)
SELECT 'stores'            AS entity, COUNT(*) FROM public.stores
UNION ALL SELECT 'products',          COUNT(*) FROM public.products
UNION ALL SELECT 'product_barcodes',  COUNT(*) FROM public.product_barcodes
UNION ALL SELECT 'batches',           COUNT(*) FROM public.batches
UNION ALL SELECT 'sales',             COUNT(*) FROM public.sales
UNION ALL SELECT 'sale_items',        COUNT(*) FROM public.sale_items
ORDER BY entity;

SELECT COUNT(*) AS products_with_stock,
       COALESCE(SUM(stock_quantity), 0) AS total_stock_quantity
FROM public.products;

-- 4.2 Catalogue state BEFORE
SELECT to_regclass('public.catalogue_products')          AS catalogue_products,
       to_regclass('public.catalogue_product_barcodes')  AS catalogue_barcodes,
       to_regclass('public.catalogue_moderation_queue')  AS moderation_queue,
       to_regclass('public.catalogue_config')            AS catalogue_config,
       to_regclass('public.catalogue_contributions')     AS contributions;

SELECT COUNT(*) AS catalogue_products, COUNT(DISTINCT manufacturer_gtin) AS distinct_gtin
FROM public.catalogue_products;               -- duplicate gtins (Phase 102 UNIQUE) must be 0

-- 4.3 Store location columns used by Phase 107
SELECT column_name FROM information_schema.columns
WHERE table_schema='public' AND table_name='stores'
  AND column_name IN ('city','state','pincode','country','country_code','district')
ORDER BY column_name;
```

---

## 5. Truncation / Duplicate Safety Note (Phase 103)

Phase 103 inserts `products.name/brand/category` into `catalogue_products`. Phase 102
declares these as **`TEXT`** (no length cap), and the only UNIQUE key involved
(`manufacturer_gtin`) is `TEXT` and never truncated. **No truncation or
duplicate-key risk is introduced by Phase 103.**

---

## 6. Execution

> **MUTATING — requires approval. Do not run until §3 backup and §4 snapshot are done.**

### 6.0 First confirm whether Phase 102 was already applied

```sql
SELECT to_regclass('public.catalogue_products') AS t_catalogue_products;  -- NULL => 102 NOT applied
```

- If **NULL** → run **102** (fresh install), then **103**.
- If **present** → **DO NOT re-run 102** — it is destructive (`DROP TABLE … CASCADE`)
  and would delete catalogue rows, moderation items **and all Phase 107
  contributions**. Skip straight to 104.

> To re-apply 102 safely when it is already present, apply `102_..._rollback`
> first **only if** the catalogue holds no real data (see §12).

### 6.1 Order of operations

```text
STEP 6.1  supabase/migrations/102_phase102_global_barcode_catalogue.sql   (ONLY if §6.0 = NULL)
STEP 6.2  supabase/migrations/103_backfill_catalogue_from_products.sql
STEP 6.3  supabase/migrations/104_phase104_global_product_search_and_inventory_visibility.sql
STEP 6.4  supabase/migrations/105_phase105_adopt_catalogue_product_into_inventory.sql
STEP 6.5  supabase/migrations/106_phase106_publish_unknown_barcode_to_shared_catalogue.sql
STEP 6.6  supabase/migrations/107_phase107_location_aware_global_barcode_catalogue.sql
```

Each file is wrapped in its own `BEGIN; … COMMIT;` — a failure rolls that file
back **in full**; capture the exact error and stop.

---

## 7. AFTER Verification — Data Integrity (read-only)

```sql
-- 7.1 Compare 1:1 with §4.1 — counts and totals must be IDENTICAL
SELECT 'stores' AS entity, COUNT(*) FROM public.stores
UNION ALL SELECT 'products', COUNT(*) FROM public.products
UNION ALL SELECT 'product_barcodes', COUNT(*) FROM public.product_barcodes
UNION ALL SELECT 'batches', COUNT(*) FROM public.batches
UNION ALL SELECT 'sales', COUNT(*) FROM public.sales
UNION ALL SELECT 'sale_items', COUNT(*) FROM public.sale_items;

SELECT COALESCE(SUM(stock_quantity),0) AS total_stock_quantity FROM public.products;

-- 7.2 New objects exist
SELECT to_regclass('public.catalogue_config')        AS cfg,        -- 106 (Phase 107 needs it)
       to_regclass('public.catalogue_contributions') AS contribs,   -- 107
       to_regclass('public.catalogue_conflicts')     AS conflicts,  -- 107
       to_regclass('public.catalogue_reports')       AS reports;    -- 107

SELECT proname FROM pg_proc WHERE proname IN (
  'fn_search_global_products','fn_search_global_products_v2',
  'fn_adopt_catalogue_product_into_store','fn_publish_product_to_catalogue',
  'fn_record_catalogue_contribution','fn_report_incorrect_product',
  'fn_is_publishable_barcode','fn_resolve_authorized_store'
) ORDER BY proname;   -- expect all 8

-- 7.3 Link integrity (Phase 103)
SELECT COUNT(*) AS mismatched_links
FROM public.products p
JOIN public.catalogue_products cp ON cp.id = p.catalogue_product_id
WHERE TRIM(COALESCE(p.barcode,'')) <> TRIM(COALESCE(cp.manufacturer_gtin,''));  -- expect 0
```

---

## 8. Security Verification — RLS, Grants, RPC Hardening

```sql
-- 8.1 RLS enabled on every catalogue/contribution table
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname='public' AND tablename IN (
  'catalogue_products','catalogue_product_barcodes','catalogue_categories',
  'catalogue_moderation_queue','catalogue_contributions','catalogue_conflicts',
  'catalogue_reports','catalogue_config'
) ORDER BY tablename;                          -- rowsecurity TRUE for all

-- 8.2 SECURITY DEFINER functions must pin search_path and revoke PUBLIC
SELECT proname, prosecdef, proconfig, proacl
FROM pg_proc
WHERE proname IN (
  'fn_resolve_authorized_store','fn_lookup_global_product','fn_search_global_products',
  'fn_search_global_products_v2','fn_adopt_catalogue_product_into_store',
  'fn_publish_product_to_catalogue','fn_record_catalogue_contribution',
  'fn_report_incorrect_product','fn_catalogue_region_summary',
  'fn_catalogue_admin_region_stats','fn_catalogue_detect_duplicate_barcodes',
  'fn_catalogue_pending_conflicts','fn_catalogue_pending_reports','fn_is_publishable_barcode'
) ORDER BY proname;
-- Expect: prosecdef = t
--         proconfig includes 'search_path=public, pg_temp'  (see §14.2 caveat for Phase 102 legacy fns)
--         proacl has NO '=X/' entry for PUBLIC (PUBLIC/anon revoked)
```

---

## 9. Cross-Tenant Isolation Tests (scratch transaction — never on live data)

```sql
-- Replace <userA_uid>, <storeB_id>, <storeB_barcode> with real test values.
BEGIN;
SET LOCAL role authenticated;
SET LOCAL request.jwt.claims = '{"sub":"<userA_uid>"}';

-- T1  Caller cannot read another store's products
SELECT COUNT(*) FROM public.products WHERE store_id = '<storeB_id>';                  -- expect 0

-- T2  Cross-tenant store id must be REJECTED (ERRCODE 42501)
SELECT public.fn_resolve_authorized_store('<storeB_id>');                             -- expect EXCEPTION

-- T3  Barcode lookup must never leak another store's price/stock
SELECT purchase_price, selling_price, stock_quantity, source
FROM public.fn_lookup_global_product('<storeB_barcode>', NULL);                       -- catalogue rows => NULL price, 0 stock

-- T4  Contribution tables are super-admin-only (regular user sees nothing)
SELECT COUNT(*) FROM public.catalogue_contributions;                                  -- expect 0
SELECT COUNT(*) FROM public.catalogue_reports;                                        -- expect 0

-- T5  Super-admin-only RPCs reject non-admins
SELECT * FROM public.fn_catalogue_admin_region_stats('state');                        -- expect EXCEPTION
ROLLBACK;
```

**Pass criteria:** T1/T4 return 0, T2/T5 raise `42501`, T3 reveals no private pricing/stock.

---

## 10. Global Barcode Lookup & GS1 Validation Tests

```sql
-- 10.1 GS1 Modulo-10 validation (Phase 107)
SELECT public.fn_is_publishable_barcode('4006381333931') AS valid_ean13,  -- true
       public.fn_is_publishable_barcode('2000000000017') AS prefix_2,     -- false (restricted/internal)
       public.fn_is_publishable_barcode('123')          AS bad_length,    -- false
       public.fn_is_publishable_barcode('INT-000123')    AS internal_sku;  -- false

-- 10.2 Barcode lookup prioritises own store, then global catalogue
SELECT product_name, source
FROM public.fn_lookup_global_product('<barcode_of_own_product>', NULL);   -- source = 'product_barcodes' or 'products'
SELECT product_name, source
FROM public.fn_lookup_global_product('<approved_catalogue_barcode>', NULL); -- source = 'catalogue_barcode'

-- 10.3 Publish an unknown barcode (Phase 106) then confirm global visibility
SELECT public.fn_publish_product_to_catalogue(
  p_barcode => '4006381333931', p_product_name => 'Runbook Test Product', p_brand => 'TestBrand'
);
SELECT cp.product_name, cp.verification_status, cpb.barcode_value
FROM public.catalogue_products cp
JOIN public.catalogue_product_barcodes cpb ON cpb.catalogue_product_id = cp.id
WHERE cpb.barcode_value = '4006381333931';     -- verification_status = 'approved'
```

---

## 11. Location-Aware Contribution Tests

```sql
-- 11.1 Store geo columns / values (Phase 107)
SELECT id, country, country_code, state, district, city, pincode
FROM public.stores WHERE id = '<your_store_id>';

-- 11.2 Record a contribution — location resolved SERVER-SIDE, never from client
SELECT public.fn_record_catalogue_contribution(
  p_barcode => '4006381333931'
);
-- Expect: {"recorded":true,"region_scope":"own_region","contribution_count":N,
--          "country":...,"state":...,"district":...,"city":...}
-- Re-running must REUSE the same catalogue_product_id (UNIQUE(product,store)) — no duplicates.

-- 11.3 Location-aware ranking (Phase 107)
SELECT product_name, source, region_scope, match_rank, contribution_count
FROM public.fn_search_global_products_v2(p_query => 'milk', p_limit => 20, p_offset => 0);
-- match_rank: 1 own_store, 2 same_city/same_district, 3 same_state, 4 same_country, 5 global

-- 11.4 Region summary is aggregated & non-identifying (no store ids / PIN / owner)
SELECT country, state, district, city, store_count, is_your_region
FROM public.fn_catalogue_region_summary('<catalogue_product_uuid>');

-- 11.5 Exact barcode scan ignores geography (must still find the product)
SELECT product_name, source FROM public.fn_lookup_global_product('4006381333931', NULL);
```

**Privacy pass criteria:** no query above returns owner name/phone/email, exact
business address, contributor PIN, GPS, price, stock or batches of OTHER stores.

---

## 12. Rollback

### 12.1 Order (reverse of §2, run only with approval)

```text
107_..._rollback.sql  →  106_..._rollback.sql  →  105_..._rollback.sql  →  104_..._rollback.sql
```

Phases 104–107 rollbacks are **idempotent** (`DROP … IF EXISTS`) and do **not**
touch tenant `products` / `product_barcodes` / `batches` / `sales`.

### 12.2 Data-loss caveats

| Rollback | Data lost |
|---|---|
| 107 | `catalogue_contributions` / `conflicts` / `reports` rows, added product+store columns |
| 106 | `catalogue_config` row(s); published catalogue rows remain |
| 105 | nothing (adopted tenant products remain) |
| 104 | nothing (restores Phase 102 lookup + policies) |

### 12.3 After any rollback

Run `NOTIFY pgrst, 'reload schema';` so PostgREST reloads.

### 12.4 ⚠️ Missing rollbacks — Phase 102 / 103

There is **no** rollback file for **102** or **103**. To reverse them you would
manually `DROP TABLE catalogue_products CASCADE` (which also drops
`catalogue_product_barcodes`, `catalogue_product_barcodes` FKs,
`catalogue_contributions`, `catalogue_conflicts`, `catalogue_reports`) and
`ALTER TABLE products DROP COLUMN catalogue_product_id`. **This deletes real
data — export first.** Recommend creating these rollback files if reversibility
is required.

---

## 13. Known Limitations

1. **102 is destructive and non-idempotent** — re-running it deletes the whole
   catalogue domain, including Phase 107 contributions. Guard with §6.0.
2. **No rollback files for 102 / 103** (§12.4).
3. **Phase 107 depends on Phase 106** for `catalogue_config` (by design).
4. **Location matching is exact-text, case-insensitive** (`lower(city)=lower(city)`).
   Inconsistent spellings ("Mumbai" vs "Bombay") reduce ranking accuracy.
5. **`stores.country/country_code/district` are new in Phase 107**; if unset, a
   store contributes with NULL region and its rows rank as `global`.
6. **Rate limit** defaults to 60 contributions/store/hour
   (`catalogue_config.contribution_rate_limit_per_hour`).
7. **Auto-publish** defaults to `true` (`catalogue_config.contributions_auto_publish`);
   set to `false` to route new contributions to moderation instead.
8. **Backfill (103) auto-approves** discovered products (`verification_status='approved'`).
9. **`supabase/` is git-ignored** in this repo (`.gitignore` line 103) — migrations
   are **not** version-controlled. See §14.1.

---

## 14. Findings & Recommendations

### 14.1 `.gitignore` excludes all SQL / `supabase/`

`.gitignore` contains `*.sql` and `supabase/` under
"Local SQL Migrations, Dumps & Heavy Datasets (Kept locally — never push to
GitHub)". Consequence: **no migration is version-controlled**, so schema history
lives only on the local machine. This is intentional per the comment, but it is
risky for handoff/audit. **Recommendation:** version-control
`supabase/migrations/**` and `supabase/rollbacks/**` while continuing to exclude
dumps/`data/`/`exports/`. Keep `.env*`, keys and dumps ignored (already correct).

### 14.2 Phase 102 legacy functions lack `search_path` pinning

`fn_lookup_global_product` and `fn_submit_product_for_approval` created in
**Phase 102** are `SECURITY DEFINER` **without** `SET search_path`. Phase 104
replaces `fn_lookup_global_product` with a pinned version, but
**`fn_submit_product_for_approval` remains unpinned**. **Recommendation:** pin
`search_path = public, pg_temp` (or revoke/deprecate the function) as a
follow-up hardening migration.

### 14.3 `fn_lookup_global_product` store resolution semantics

The Phase 102 version used `v_store_id := COALESCE(p_store_id, auth.uid())`
(comparing `auth.uid()` — a user id — against `store_id`). Phase 104 supersedes
this with `fn_resolve_authorized_store(...)`. Ensure the Phase 104 definition is
the live one (verify with §8.2).

---

## 15. One-line Order of Operations

```text
§3 backup → §6.0 confirm 102 → §4 BEFORE → §6.1–6.6 run 102..107 (102 only if fresh)
          → §7 integrity → §8 security → §9–§11 functional → keep §4/§7 output as evidence
          → (rollback per §12 only with approval)
```
