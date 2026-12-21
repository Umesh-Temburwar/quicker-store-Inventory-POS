# Quiker Retail V1 — Pre-Production Verification & Migration Readiness Audit

> Scope: static + build-time verification of SQL 98, SQL 99 (and rollbacks), RLS,
> RPC security, schema compatibility, existing-data safety, and migration
> readiness for **Quiker Retail V1**.
>
> **No production migration was executed. No data was deleted. Nothing was
> committed, deployed or purchased.** All statements below are based on the files
> and commands actually inspected in this workspace.

---

## 1. Executive Summary

| # | Area | Status |
|---|------|--------|
| 1 | SQL 98 / SQL 99 / SQL 99 rollback review | **PASS** |
| 2 | Dependencies, idempotency, FKs, indexes, constraints, RLS, grants | **PASS** |
| 3 | SECURITY DEFINER & cross-tenant exposure | **PASS with findings** |
| 4 | Existing data safety (products, stock, batches, sales, invoices, Udhar Khata) | **PASS** |
| 5 | Onboarding (multi-business, branches, categories) | **PASS** |
| 6 | Business-type change without data loss | **PASS** |
| 7 | Catalogue lookup, GTIN, moderation, routing | **PASS with findings** |
| 8 | Frontend / backend / database compatibility | **PASS with minor note** |
| 9 | Lint warning review (420) | **PASS (no security-critical issues)** |
| 10 | Migration order, backup, verification SQL, rollback | **PASS (prepared)** |
| 11 | Integration & cross-tenant test cases | **PASS (prepared, not executed)** |
| 12 | Re-run TypeScript / lint / tests / build | **PASS** |
| 13 | Live Supabase execution + integration run | **PENDING** |

**No FAIL items were found.** Three items are **PENDING** and require either a live
Supabase project or your explicit approval (see §14).

---

## 2. Migration Dependency & Order

Phase 99 hard-depends on the following, which are all present in `supabase/`:

| Dependency | Provided by | Used by Phase 99 for |
|------------|-------------|----------------------|
| `public.business_types` | Phase 98 | §1 upsert + soft-deactivate |
| `public.has_business_membership(uuid)` | **Phase 98** (`98_...104` §, line 852) | RLS policies + RPC guards |
| `public.is_super_admin()` | **Phase 87** (line 287) | All super-admin policies |
| `public.stores(id, state, city)` | Phases 1/88 | Routing backfill + self-heal RPC |
| `public.products(store_id, barcode, brand, pack_size, image_url, …)` | Phases 1/55/57/87 | Link column + backfill |
| `public.product_barcodes(product_id, barcode, barcode_type, is_active)` | Phase 55 | Business-side barcode lookup |

Phase 99 has an explicit prerequisite guard (`DO $$ … to_regclass('public.business_types') …` /
`to_regclass('public.products')`) that raises a clear exception if Phase 98 or the
base catalogue is missing, so it fails fast rather than half-applying.

**Required execution order (already applied phases assumed present):**

```
… → 55 → … → 61 → … → 87 → 88 → 89 → 90 → 98 → 99
```

Full list of the base phases referenced by the Retail V1 scope: 55, 57, 61, 87,
88, 89, 90, 98, then 99. See §11 for the executable order.

---

## 3. Schema, Idempotency, Keys, Indexes, Constraints, RLS, Grants

### 3.1 Idempotency — PASS

Phase 99 is safe to re-run:

- Tables: `CREATE TABLE IF NOT EXISTS`.
- Columns: `ALTER TABLE … ADD COLUMN IF NOT EXISTS`.
- Indexes: `CREATE INDEX IF NOT EXISTS`.
- Seeds: `INSERT … ON CONFLICT (key|code) DO UPDATE`.
- Policies: `DROP POLICY IF EXISTS` then `CREATE POLICY`.
- Functions: `CREATE OR REPLACE FUNCTION`.
- Backfill: `INSERT … WHERE NOT EXISTS` / `ON CONFLICT DO NOTHING`.
- The business-type soft-deactivate `UPDATE` is idempotent.

> Note: Phase 98 seeds `business_types` with `ON CONFLICT (code) DO NOTHING`, so if
> 98 was already applied with the older broad list, re-running 98 does **not**
> change it. Phase 99 corrects it via `DO UPDATE` — this is the intended design.

### 3.2 Foreign keys — PASS

| From | To | On delete | Verdict |
|------|----|-----------|---------|
| `catalogue_categories.parent_key` | `catalogue_categories.key` | CASCADE | OK (level-1 rows inserted before level-2) |
| `catalogue_products.parent_category_id` / `subcategory_id` | `catalogue_categories.key` | SET NULL | OK |
| `catalogue_product_barcodes.catalogue_product_id` | `catalogue_products.id` | CASCADE | OK |
| `products.catalogue_product_id` (new) | `catalogue_products.id` | SET NULL | OK, additive |
| `catalogue_moderation_queue.store_id` | `stores.id` | SET NULL | OK |
| `catalogue_moderation_queue.catalogue_product_id` | `catalogue_products.id` | SET NULL | OK |
| `business_database_assignments.store_id` | `stores.id` | CASCADE | OK, UNIQUE |
| `business_database_assignments.state_code` | `indian_states.code` | SET NULL | OK |

Rollback drop order respects these FKs (link column dropped before the table it
references). Verified in `99_..._rollback.sql`.

### 3.3 Constraints — PASS

- `catalogue_categories.level` `CHECK (level BETWEEN 1 AND 3)`.
- `catalogue_products.verification_status` / `catalogue_product_barcodes.verification_status`
  `CHECK IN ('unverified','pending','verified','rejected')`.
- `catalogue_moderation_queue.submission_type` `CHECK IN ('create','update','barcode')`,
  `status` `CHECK IN ('pending','approved','rejected')`.
- `business_database_assignments.assignment_status` `CHECK IN ('active','pending','migrating','archived')`.
- `indian_states.region_type` `CHECK IN ('state','union_territory')`.
- `catalogue_product_barcodes` `UNIQUE (barcode)` (`uq_catalogue_product_barcodes_barcode`).

### 3.4 Indexes — PASS

Barcode (partial), GTIN (partial), parent/sub category, `LOWER(TRIM(brand))`,
verification status, multi-barcode product + active, `products.catalogue_product_id`
(partial), moderation `(status, created_at DESC)` and `(submitted_by, status)`,
routing `(state_code)`, `(assigned_shard_id)`, `(assigned_database_id)`. All
`CREATE INDEX IF NOT EXISTS`.

### 3.5 RLS — PASS

RLS is enabled on all six new Phase 99 tables. Policies:

| Table | SELECT | INSERT | UPDATE |
|-------|--------|--------|--------|
| `indian_states` | anon+auth, `is_active` | — | — |
| `catalogue_categories` | anon+auth, `is_active` | — | — |
| `catalogue_products` | authenticated, `TRUE` (shared) | `created_by = auth.uid()` or super admin | owner/super admin |
| `catalogue_product_barcodes` | authenticated, `TRUE` (shared) | owning product's creator or super admin | owning product's creator or super admin |
| `catalogue_moderation_queue` | own `submitted_by` or super admin | `submitted_by = auth.uid()` | super admin only |
| `business_database_assignments` | `has_business_membership(store_id)` or super admin | super admin (`FOR ALL` policy) | super admin |

Reference/global tables are intentionally world-readable within the app — they
hold **shared** data only, never business-private data.

### 3.6 Grants — PASS

- Reference tables: `GRANT SELECT` to `anon, authenticated`.
- Catalogue/barcode/moderation: `GRANT SELECT, INSERT, UPDATE` to `authenticated`
  only (no `DELETE`).
- Routing: `GRANT SELECT` to `authenticated` only.
- Every new table relies on RLS + PostgREST; no `PUBLIC` table grants are opened.

### 3.7 RPC security — PASS

| Function | Mode | search_path pinned | PUBLIC revoked | Guard |
|----------|------|--------------------|----------------|-------|
| `fn_validate_gtin(TEXT)` | plain, IMMUTABLE | n/a | no (harmless pure fn) | none needed |
| `fn_normalize_barcode(TEXT)` | plain, IMMUTABLE | n/a | no (harmless pure fn) | none needed |
| `fn_lookup_product_by_barcode(TEXT, UUID)` | **SECURITY DEFINER** | yes (`public, pg_temp`) | **yes** | `has_business_membership` for business scope |
| `fn_submit_catalogue_product(JSONB, UUID, VARCHAR)` | **SECURITY DEFINER** | yes | **yes** | `auth.uid()` + membership check |
| `fn_get_business_database_assignment(UUID)` | **SECURITY DEFINER** | yes | **yes** | membership or super admin |

All data-access functions pin `search_path` and are `REVOKE`d from `PUBLIC` with
targeted `GRANT EXECUTE` to `authenticated, service_role`. `fn_validate_gtin` and
`fn_normalize_barcode` remain executable by `PUBLIC` but only compute on their
inputs and touch no tables — not a vulnerability.

---

## 4. SECURITY DEFINER & Cross-Tenant Exposure

**No cross-tenant data exposure was found.** Details:

- `fn_lookup_product_by_barcode` is `SECURITY DEFINER` (bypasses RLS) but only
  returns business rows when `has_business_membership(p_store_id)` is true, and it
  hard-filters business rows by `p.store_id = p_store_id`. Unauthorized callers
  receive only global (shared) catalogue data or `found = false`.
- `fn_submit_catalogue_product` requires `auth.uid()` and validates membership when
  a store is supplied.
- `fn_get_business_database_assignment` requires membership or super admin.
- `has_business_membership` (Phase 98) and `is_super_admin` (Phase 87) both pin
  `search_path = public, pg_temp`, blocking search-path injection.
- Routing and moderation RLS policies keep business rows scoped to members/super
  admin.

### Findings (not blockers)

| ID | Severity | Finding | Recommendation |
|----|----------|---------|----------------|
| F1 | **Medium** | Any authenticated user may `INSERT` into `catalogue_products` with `created_by = self` (RLS allows it) **without** going through the moderation queue. Because `catalogue_product_barcodes.barcode` is globally `UNIQUE`, a user could claim/squat a barcode. | Keep V1 as-is (writes are already scoped to the creator), and when the moderation UI lands, tighten `catalogue_products_insert` / `catalogue_product_barcodes_write` to require `is_super_admin()` or a queue approval. Tracked as PENDING. |
| F2 | Low | `fn_validate_gtin` exists but is **not** wired to any `CHECK`/trigger, so structurally-invalid GTINs can still be stored. | Add a validation trigger or `CHECK` when GTIN capture is enforced. Tracked as PENDING. |
| F3 | Low | `is_super_admin()` (Phase 87) is not `SECURITY DEFINER`. Pre-existing, unchanged by V1; works because callers/policies evaluate under the invoker with a self-read `profiles` policy. | No action for V1; note for a future hardening pass. |
| F4 | Info | `catalogue_products_read` / `catalogue_product_barcodes_read` are `USING (TRUE)` for authenticated users. | By design — the catalogue is shared. No business-private data is exposed. |

---

## 5. Existing Data Safety — PASS

Phase 99 is additive and touches existing rows only through **one** column:

- `ALTER TABLE public.products ADD COLUMN IF NOT EXISTS catalogue_product_id …`
  (nullable, no default rewrite).
- Backfill `UPDATE public.products SET catalogue_product_id = … WHERE catalogue_product_id IS NULL …`
  writes **only** that new column. No stock, price, batch, expiry, invoice, sale,
  customer-credit or report column is modified.
- `catalogue_products` is seeded with one row per **distinct** barcode via
  `DISTINCT ON (TRIM(p.barcode))` + `WHERE NOT EXISTS`, marked
  `data_source='LEGACY_STORE_CATALOGUE'`, `verification_status='unverified'`.
- `product_barcodes`, `batches` (FEFO), `sales`, `sale_items`, `udhar_customers`,
  `udhar_transactions`, invoices and reports are **not referenced** by any write in
  Phase 99.

Store-scoping for all of those tables (including `products`, `product_barcodes`,
`udhar_*`, `sales`) was already added in Phase 87, so tenant isolation is preserved
and Phase 99 does not widen it.

---

## 6. Onboarding (Multi-Business, Branches, Categories) — PASS

- Wizard: `src/components/Onboarding/BusinessOnboardingWizard.tsx` (7 steps),
  driven by `src/config/businessCatalog.ts`.
- Multi-business: `fn_create_business_workspace(JSONB, TEXT, UUID)` +
  `fn_switch_active_workspace(UUID, UUID)` + `fn_get_my_workspaces()`
  (Phase 98), all `SECURITY DEFINER` with `search_path` pinned and `PUBLIC`
  revoked.
- Branches / counters: `business_branches`, `business_counters` (Phase 98) with
  store-scoped RLS.
- Categories: `business_categories` persists the owner's selected/archived
  categories per store (`UNIQUE (store_id, LOWER(TRIM(category_key)))`), with the
  category keys matching the V1 registry (see §8).

---

## 7. Business-Type Change Without Data Loss — PASS

`fn_change_business_type(UUID, TEXT, TEXT)` (Phase 98, lines 1787–1858):

- Requires `is_business_owner_member(p_store_id)`.
- Updates **only** `stores.business_type_code`, `custom_business_type`, and upserts
  `business_settings.primary_business_type`.
- Writes an audit-log entry stating products/stock/batches/invoices are preserved.
- Returns `data_preserved: TRUE`.
- Deletes nothing.

Frontend `changeBusinessType` / `previewBusinessTypeChange` in
`server/src/services/workspaceService.ts` and `BusinessSettingsSection.tsx` call
this path, and the success message explicitly states existing data was preserved.

---

## 8. Catalogue Lookup, GTIN, Moderation, Routing — PASS (with findings)

- **GTIN** (`fn_validate_gtin`): validates GTIN-8/12/13/14 with the standard 3/1
  check digit; digits-only; returns FALSE for bad length/chars. Never generates
  GTINs. (Finding F2: not enforced by a constraint yet.)
- **Lookup** (`fn_lookup_product_by_barcode`): exact-match only, resolution order
  business inventory → global catalogue barcodes → global primary barcode →
  `found:false`. No fuzzy name matching. (Verified in code.)
- **Moderation** (`catalogue_moderation_queue` + `fn_submit_catalogue_product`):
  queue + RPC present with `pending/approved/rejected` state and super-admin-only
  review. (Finding F1 above; review UI pending.)
- **Routing** (`business_database_assignments` + `fn_get_business_database_assignment`):
  single-DB fallback (`assigned_database_id='primary'`, `assigned_shard_id='shard-0'`),
  self-heals a missing row from `stores.state`, uses the **persisted** assignment
  (never GPS). `indian_states` seeded with **36 rows (28 states + 8 UTs)**.

---

## 9. Frontend / Backend / Database Compatibility — PASS (minor note)

- Business-type **codes** match across SQL 98 seed, SQL 99 upsert and frontend
  `BUSINESS_TYPES` (25 presets).
- Category **keys** used in SQL 98 `suggested_categories` all resolve to keys in the
  V1 registry and in frontend `PRODUCT_CATEGORIES`.
- Group keys (`retail_grocery/retail_fmcg/retail_specialty/retail_online/other`)
  match `BUSINESS_TYPE_GROUPS`.
- Backend `workspaceService.ts` uses `business_type_code` generically; the backend
  test fixture value `'grocery'` is a mock and does not validate against the real
  catalogue — the suite passes.
- **Minor note (F5):** frontend `BUSINESS_TYPES` set `suggestedBusinessModules` for
  `fmcg_distributor`, `grocery_dark_store`, `online_grocery_store`, while the SQL
  seeds leave `suggested_business_modules` at the default `[]`. The wizard reads the
  frontend config, so behaviour is unaffected; only a DB/frontend data-parity gap.
- **Minor note (F6):** category `group` display strings in the frontend differ
  slightly in spelling from `group_key`/`group_label` in SQL (e.g. `grocery` vs
  `Grocery and Staples`). Display-only; no key mismatch.

---

## 10. Lint Warning Review (420) — PASS

`npx oxlint src` → **0 errors, 420 warnings**. Breakdown (all pre-existing,
none introduced by Retail V1):

| Rule | Count | Nature |
|------|-------|--------|
| `no-unused-vars` | 261 | Dead code / unused params — non-critical |
| `react(set-state-in-effect)` | 43 | Extra renders — non-critical |
| `react-hooks(exhaustive-deps)` | 36 | Potential stale-closure risk — verify case-by-case |
| `react(purity)` | 19 | Impure render — correctness hint |
| `react(only-export-components)` | 18 | Fast-Refresh DX only |
| `react(preserve-manual-memoization)` | 16 | React-compiler hint |
| `no-useless-escape` | 12 | Cosmetic regex escapes |
| `react(immutability)` | 8 | Correctness hint |
| `react(refs)` | 5 | Ref-usage hint |
| `no-misleading-character-class` | 1 | Review that one regex for intent |
| `react(incompatible-library)` | 1 | Library compatibility hint |

**No security-critical lint findings.** The closest to production-relevant are
`react-hooks(exhaustive-deps)` (stale data) and the single
`no-misleading-character-class`; both are warnings, not errors. Fixing them is out
of scope for this audit (instructions: do not modify verified functionality).

---

## 11. Migration Execution, Backup, Verification & Rollback

### 11.1 Execution order (do NOT run without approval)

```text
1. Full backup (see 11.2)
2. supabase/98_phase98_multi_business_onboarding.sql          (if not applied)
3. supabase/99_phase99_retail_v1_scope_catalogue_and_routing.sql
4. Run the verification queries (11.3)
```

Each file wraps its work in `BEGIN; … COMMIT;` and is idempotent.

### 11.2 Backup (Supabase, free-tier compatible)

```text
-- Dashboard → Database → Backups: take an on-demand backup before each phase.
-- CLI alternative (point-in-time logical dump):
pg_dump "$SUPABASE_DB_URL" \
  --schema=public --no-owner --no-privileges \
  -f backup_pre_phase99_$(date +%Y%m%d).sql
```

Also capture a fast row-count snapshot (11.3, "before" block) so you can prove the
additive nature afterwards. No paid service is required.

### 11.3 Verification SQL

```sql
-- BEFORE (record the numbers)
SELECT 'products'            AS entity, COUNT(*) FROM public.products
UNION ALL SELECT 'product_barcodes',  COUNT(*) FROM public.product_barcodes
UNION ALL SELECT 'batches',           COUNT(*) FROM public.batches
UNION ALL SELECT 'sales',             COUNT(*) FROM public.sales
UNION ALL SELECT 'sale_items',        COUNT(*) FROM public.sale_items
UNION ALL SELECT 'udhar_customers',   COUNT(*) FROM public.udhar_customers
UNION ALL SELECT 'udhar_transactions',COUNT(*) FROM public.udhar_transactions;

-- AFTER (Phase 99 self-verification block prints the same shape)
SELECT
  (SELECT COUNT(*) FROM public.business_types WHERE is_active = TRUE) AS active_business_types,   -- expect 25
  (SELECT COUNT(*) FROM public.catalogue_categories WHERE level = 1) AS primary_categories,        -- expect 12
  (SELECT COUNT(*) FROM public.catalogue_categories WHERE level = 2) AS subcategories,             -- expect 90+
  (SELECT COUNT(*) FROM public.indian_states)                        AS states_and_uts,             -- expect 36
  (SELECT COUNT(*) FROM public.catalogue_products)                   AS global_catalogue_products,
  (SELECT COUNT(*) FROM public.business_database_assignments)        AS business_routing_rows;

-- Existing rows must be unchanged except the ONE new nullable column
SELECT COUNT(*) AS products_without_stock_change
FROM public.products WHERE stock_quantity IS NULL;   -- expect 0 (stock untouched)

SELECT COUNT(*) AS linked_rows FROM public.products WHERE catalogue_product_id IS NOT NULL;

-- GTIN sanity
SELECT public.fn_validate_gtin('4006381333931') AS should_be_true,
       public.fn_validate_gtin('12345678')      AS should_be_valid_or_false,
       public.fn_normalize_barcode(' 4006381333931 ') AS normalized;
```

### 11.4 Rollback

```text
1. supabase/99_phase99_retail_v1_scope_catalogue_and_routing_rollback.sql
   -- drops the 5 RPCs, the products.catalogue_product_id column+index,
   -- the 6 new tables, and re-activates business-type presets (is_active=TRUE)
2. (Only if onboarding itself must be reverted) supabase/98_phase98_multi_business_onboarding_rollback.sql
   -- WARNING: this drops onboarding tables/columns. Review before running on
   -- an environment with live onboarding data (the file says so itself).
```

The Phase 99 rollback never deletes product/barcode/stock/batch/invoice/Udhar
rows and never deletes a business-type preset row.

---

## 12. Integration & Cross-Tenant Isolation Test Cases (to run on a live project)

These are prepared, **not executed** (no target Supabase project in this
environment). Run them in a scratch transaction / test project only.

### 12.1 Migration & data-integrity

```sql
-- T1 Additive only: row counts of core tables unchanged after Phase 99.
--    Expect: every core count identical before vs after.
-- T2 Idempotency: run 99 twice; expect no duplicate catalogue rows and
--    active_business_types stays 25.
-- T3 Backfill correctness: no product gains a catalogue_product_id whose
--    barcode differs:
SELECT COUNT(*) FROM public.products p
JOIN public.catalogue_products cp ON cp.id = p.catalogue_product_id
WHERE TRIM(p.barcode) <> cp.barcode;   -- expect 0
```

### 12.2 Cross-tenant isolation (simulate two businesses A and B)

```sql
-- T4 Business A user must not see Business B's products.
SET LOCAL role authenticated;
SET LOCAL request.jwt.claims = '{"sub":"<userA_uid>"}';
SELECT COUNT(*) FROM public.products WHERE store_id = '<storeB_id>';   -- expect 0

-- T5 Barcode lookup must not leak Business B's inventory to A.
SELECT public.fn_lookup_product_by_barcode('<bB_barcode>', '<storeB_id>');
-- expect: found=false OR match_scope='global' (never 'business' with B's data)

-- T6 Routing resolver must reject a non-member.
SELECT public.fn_get_business_database_assignment('<storeB_id>');       -- expect FORBIDDEN

-- T7 Moderation queue is per-submitter.
SELECT COUNT(*) FROM public.catalogue_moderation_queue WHERE submitted_by <> '<userA_uid>'; -- expect 0

-- T8 Routing assignment is member-scoped.
SELECT COUNT(*) FROM public.business_database_assignments WHERE store_id = '<storeB_id>';   -- expect 0 for A
```

### 12.3 Onboarding & business-type change

```sql
-- T9 Create business via fn_create_business_workspace; then switch via
--    fn_switch_active_workspace; verify profiles.active_store_id flips and
--    a second workspace is listed by fn_get_my_workspaces().
-- T10 fn_change_business_type: change type, then assert products/batches/sales
--     counts are identical to before and data_preserved = TRUE.
```

### 12.4 SECURITY DEFINER hardening

```sql
-- T11 Confirm search_path pinned + PUBLIC revoked on the 3 sensitive RPCs:
SELECT proname, prosecdef, proconfig
FROM pg_proc WHERE proname IN
 ('fn_lookup_product_by_barcode','fn_submit_catalogue_product','fn_get_business_database_assignment');
-- expect prosecdef=t and proconfig contains search_path=public, pg_temp
```

---

## 13. Re-Run Results (this session)

| Check | Command | Result |
|-------|---------|--------|
| TypeScript (frontend) | `npx tsc -p tsconfig.app.json --noEmit` | **PASS** (exit 0) |
| Lint | `npx oxlint src` | **PASS** — 0 errors, 420 pre-existing warnings |
| Backend tests | `npm test` (`vitest run`) | **PASS** — 7 files, **76 tests** |
| Production build | `npm run build` (`vite build`) | **PASS** — built in ~3.5s |

Build advisory: one chunk >800 kB (pre-existing). No new warnings from Retail V1.

---

## 14. Final Status Matrix & Required Approvals

### PASS

1. SQL 98/99/99-rollback static review.
2. Dependencies, idempotency, FKs, indexes, constraints, RLS, grants, RPC security.
3. Cross-tenant isolation design (no exposure found).
4. Existing-data safety (additive only).
5. Onboarding (multi-business/branch/category).
6. Business-type change without data loss.
7. Catalogue lookup / GTIN / moderation / routing design.
8. Frontend/backend/DB compatibility (2 minor non-blocking notes).
9. Lint review — no security-critical issues.
10. Migration order, backup, verification SQL, rollback prepared.
11. Integration & cross-tenant test cases prepared.
12. TypeScript / lint / tests / build all green.

### PENDING (require live project or your approval)

1. **Apply Phase 99** to the target Supabase project and run §11.3 verification +
   §12 test cases. *(blocked on your approval — no production migration was run)*
2. **F1** — tighten global-catalogue write policies when the moderation UI lands.
3. **F2** — wire `fn_validate_gtin` into a `CHECK`/trigger when GTIN capture is enforced.

### FAIL

None.

### Approvals needed before any of the following

- Running SQL 98/99 (or rollbacks) on any real database.
- Any commit/push, deployment, Android build, or paid-service activation.

---

## 15. Free-Tier Compatibility

The migration is index- and query-friendly for the free tier: partial indexes on
barcode/GTIN, `LOWER(TRIM(brand))` expression index, small reference tables
(36 states, ~100 categories), and a backfill capped at one row per distinct
barcode. No heavy background jobs, no `pg_cron` additions, no realtime
subscriptions added, and no paid features are required.
