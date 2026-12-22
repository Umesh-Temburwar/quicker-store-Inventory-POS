# Phase 110 — Strict State-Wise Shared Product Barcode Catalogue (Runbook)

Project: `Quiker-ERP`
Migration: `supabase/migrations/110_phase110_state_wise_shared_barcode_catalogue.sql` (1763 lines)
Rollback: `supabase/rollbacks/110_phase110_state_wise_shared_barcode_catalogue_rollback.sql` (978 lines)

> **Do not auto-execute these SQL files.** All SQL is executed manually in the Supabase
> SQL editor / `psql` by a platform operator. This document describes the exact order,
> verification queries, security tests and rollback procedure.

---

## 1. What Phase 110 changes

Before Phase 110 the shared product catalogue (Phase 102–108) was **world-wide**:
any approved catalogue product was discoverable by **every** authenticated business.
Location only affected **ranking** (own city → district → state → country → global),
never **access**. This leaked a state's contributions to unrelated states.

Phase 110 makes catalogue visibility a strict **state** boundary:

* Visibility key = `country_code + canonical state_code` (e.g. `IN` + `MH`).
* The authorized state is derived **server-side** from the authenticated business
  workspace — never from the owner's residential address, IP or GPS.
* A manufacturer barcode contributed in Maharashtra is discoverable **only** by
  authorized Maharashtra businesses (Pune, Mumbai, Nashik, Beed, Solapur …).
  Gujarat / Karnataka / Telangana cannot discover it.
* A Gujarat business may independently register the **same** manufacturer barcode
  for Gujarat without duplicating the canonical product record.
* ALL world-wide / country-wide / cross-state fallbacks are removed.

---

## 2. Database architecture

### 2.1 Canonical tables (pre-existing, unchanged)

| Table | Role |
| --- | --- |
| `public.catalogue_products` | Canonical product metadata (one row per real product). |
| `public.catalogue_product_barcodes` | Canonical manufacturer barcode identity. |
| `public.catalogue_contributions` | Contribution history (Phase 107). |
| `public.stores` | Authorized business + registered location fields. |

### 2.2 New Phase 110 tables

| Table | Role |
| --- | --- |
| `public.catalogue_states` | Canonical country+state reference (`PK (country_code, state_code)`), seeded from `public.indian_states` (28 states + 8 UTs). Free-text names are **never** trusted for access. |
| `public.catalogue_state_products` | **The visibility boundary.** Approved state-specific catalogue availability. `UNIQUE (country_code, state_code, catalogue_product_id)`. FK to `catalogue_states`. |
| `public.catalogue_state_audit` | Audit trail for business-state changes and admin catalogue actions. |

### 2.3 New columns

| Object | Change |
| --- | --- |
| `public.stores` | `+ state_code VARCHAR(8)`, `+ catalogue_state_share_consent BOOLEAN DEFAULT FALSE`, `+ catalogue_state_share_consent_at TIMESTAMPTZ`, `+ catalogue_consent_version TEXT` (backfilled `'v1-global'`). |
| `public.catalogue_contributions` | `+ state_code VARCHAR(8)` (backfilled from stores where reliable). |

### 2.4 New indexes

* `idx_stores_state_scope` on `stores (country_code, state_code)`.
* `idx_catalogue_contributions_state` on `catalogue_contributions (state_code)`.
* `idx_catalogue_state_products_scope` on `catalogue_state_products (country_code, state_code)`.
* `idx_catalogue_state_products_product` on `catalogue_state_products (catalogue_product_id)`.
* `idx_catalogue_state_audit_store` on `catalogue_state_audit (store_id)`.

### 2.5 Server-side authorization helpers (SECURITY DEFINER, `search_path = public, pg_temp`)

| Function | Purpose |
| --- | --- |
| `fn_resolve_state_code(TEXT, TEXT)` | Map free-text / alias state → canonical `state_code`. |
| `fn_caller_country_code()` | Country of the caller's authorized store (defaults `IN`). |
| `fn_caller_state_code()` | Canonical state code of the caller's authorized store (`NULL` if unresolved). |
| `fn_store_state_scope(UUID)` | Returns the `(country_code, state_code)` scope for a store. |
| `fn_is_product_in_caller_state_catalogue(UUID)` | TRUE only when the product has an **approved** mapping in the caller's `(country, state)`. |

`fn_caller_*` and `fn_is_product_in_caller_state_catalogue` are the single source of
truth used by RLS and by every catalogue RPC. The caller's state is resolved from the
authenticated workspace via the existing Phase 104 `fn_resolve_authorized_store`.

### 2.6 RPCs updated for state scoping

* `fn_publish_product_to_catalogue` — 9-step state-wise publishing flow.
* `fn_record_catalogue_contribution` — records contribution + `state_code`.
* `fn_search_global_products_v2` — **own + same-state only**. Ranking:
  own store → same city → same district → same state. No country/global tiers.
* `fn_lookup_global_product` — exact barcode lookup: own inventory → same-state catalogue only.
* `fn_search_global_products` — text search scoped to own + same state.
* `fn_adopt_catalogue_product_into_store` — can only adopt products visible in the caller's state.

### 2.7 New consent / admin RPCs

* `fn_set_state_share_consent(BOOLEAN, TEXT)` — records the **state-sharing** consent and version.
* `fn_state_catalogue_summary()` — count of products shared in the caller's state.
* `fn_update_business_state(TEXT, TEXT, TEXT)` — audited business-state change.
* `fn_catalogue_admin_state_stats()` — per-state product/barcode/contribution counts (super admin).
* `fn_catalogue_admin_unassigned_products(INT)` — legacy products with no state mapping (super admin).
* `fn_catalogue_admin_assign_state_product(UUID, TEXT, TEXT, TEXT)` — assign a product to a state (super admin).
* `fn_catalogue_admin_import_state_products(TEXT, TEXT, UUID[])` — bulk import into a state (super admin).

### 2.8 RLS

* `catalogue_products` — `catalogue_products_state_read` (approved **and** in caller's state via
  `fn_is_product_in_caller_state_catalogue`) + `catalogue_products_admin_all` (super admin).
* `catalogue_product_barcodes` — `catalogue_barcodes_state_read` (barcode whose product is in the
  caller's state catalogue) + `catalogue_barcodes_admin_all` (super admin).
* `catalogue_state_products` — `catalogue_state_products_read` (caller's own `(country, state)` only)
  + `catalogue_state_products_admin_write` (super admin).
* `catalogue_states` — world-readable reference (`SELECT` granted to `anon, authenticated`).
* `catalogue_state_audit` — super-admin read/write only.
* `catalogue_moderation_queue` — `catalogue_moderation_admin_all` (super admin only).

Direct table queries therefore **cannot** bypass state isolation. Frontend filtering is
never relied upon for access control.

### 2.9 Permissions

Every Phase 110 RPC is `REVOKE ALL … FROM PUBLIC, anon` + `GRANT EXECUTE … TO authenticated`.
`catalogue_states` is the only new object granted to `anon` (reference data `SELECT`).

### 2.10 Consent versioning (no silent conversion)

Previous global contribution consent is **not** auto-converted into state-sharing
consent. `stores.catalogue_state_share_consent` defaults to `FALSE` and
`stores.catalogue_consent_version` is backfilled with `'v1-global'` so the applicable
consent version is always recorded. If consent is disabled, publishing stays private.

### 2.11 Legacy data

State mappings are created **only** from reliable existing records (§18 of the migration):

* 18a — historical contributions that already carry a canonical `state_code`, and
* 18b — inventory already linked to a catalogue product where the owning store has a reliable state.

Products with no reliable attribution stay **UNASSIGNED** (never auto-assigned to
Maharashtra or every state). No catalogue record is deleted. Operators assign/unassign
legacy products through the super-admin RPCs in §2.7.

---

## 3. Migration execution order

Applied migrations 001–109 must already exist. Run **in this order**:

1. `supabase/migrations/110_phase110_state_wise_shared_barcode_catalogue.sql`
   (Phase 110 guard fails fast if Phase 102 / 104 / 107 tables/functions are missing).

Nothing else needs to run after 110. The migration is idempotent and re-runnable.

> Phase 110 is the next free sequential migration number (109 is an all-in-one
> concatenation of earlier phases, not a new sequential step), so `110_…` is used as-is.

---

## 4. BEFORE verification queries (capture baseline)

Run these **before** applying 110, so you can compare after.

```sql
-- 4.1 Current catalogue size and approval state
SELECT verification_status, COUNT(*) FROM public.catalogue_products GROUP BY 1;

-- 4.2 Canonical barcode identity count
SELECT COUNT(*) AS barcodes FROM public.catalogue_product_barcodes;

-- 4.3 Contributions recorded so far (Phase 107)
SELECT COUNT(*) AS contributions FROM public.catalogue_contributions;

-- 4.4 Stores and any existing free-text state (legacy)
SELECT state, country_code, COUNT(*) FROM public.stores GROUP BY 1,2 ORDER BY 3 DESC;

-- 4.5 Confirm Phase 110 objects do NOT yet exist
SELECT to_regclass('public.catalogue_states')         AS catalogue_states,     -- expect NULL
       to_regclass('public.catalogue_state_products') AS state_products,       -- expect NULL
       to_regclass('public.catalogue_state_audit')    AS state_audit;          -- expect NULL

-- 4.6 Capture a baseline hash so you can prove no records were deleted
SELECT COUNT(*) AS catalogue_products_total FROM public.catalogue_products;
```

---

## 5. Manual Supabase execution steps

1. Open Supabase → **SQL Editor** (or connect with `psql`).
2. Run section 4 (BEFORE queries); record the results.
3. Open `supabase/migrations/110_phase110_state_wise_shared_barcode_catalogue.sql`
   and paste the **entire** file contents into the editor.
4. Execute. The script is wrapped in `BEGIN; … COMMIT;` — on any error the whole
   transaction rolls back and nothing changes.
5. If a guard error appears (e.g. *"Phase 110 requires the Phase 102 catalogue tables"*),
   apply the named prerequisite migration first and re-run.
6. Run section 6 (AFTER queries) and confirm the expected results.
7. Run section 7 (security tests) signed in as the appropriate business users.

---

## 6. AFTER verification queries

```sql
-- 6.1 New objects exist
SELECT to_regclass('public.catalogue_states'),
       to_regclass('public.catalogue_state_products'),
       to_regclass('public.catalogue_state_audit');
-- expect: public.catalogue_states | public.catalogue_state_products | public.catalogue_state_audit

-- 6.2 No catalogue record was lost (compare with 4.6)
SELECT COUNT(*) AS catalogue_products_total FROM public.catalogue_products;

-- 6.3 Canonical state codes resolved for existing stores
SELECT country_code, state_code, state, COUNT(*)
  FROM public.stores
 GROUP BY 1,2,3 ORDER BY 4 DESC;
-- every active store should have a non-null state_code where its free-text state matched

-- 6.4 Reference seeded
SELECT COUNT(*) FROM public.catalogue_states;      -- expect 36 (28 states + 8 UTs)

-- 6.5 State-wise catalogue availability
SELECT country_code, state_code, COUNT(DISTINCT catalogue_product_id) AS products,
       COUNT(*) AS mappings
  FROM public.catalogue_state_products
 GROUP BY 1,2 ORDER BY 3 DESC;

-- 6.6 Legacy products still UNASSIGNED (must NOT be auto-assigned)
SELECT COUNT(*) AS unassigned
  FROM public.catalogue_products cp
 WHERE NOT EXISTS (SELECT 1 FROM public.catalogue_state_products csp
                    WHERE csp.catalogue_product_id = cp.id);

-- 6.7 Duplicate-mapping guard is active (should return 0 rows)
SELECT country_code, state_code, catalogue_product_id, COUNT(*)
  FROM public.catalogue_state_products
 GROUP BY 1,2,3 HAVING COUNT(*) > 1;

-- 6.8 Consent defaults preserved
SELECT catalogue_state_share_consent, catalogue_consent_version, COUNT(*)
  FROM public.stores GROUP BY 1,2;

-- 6.9 RLS enabled on the new/updated tables
SELECT relname, relrowsecurity FROM pg_class
 WHERE relname IN ('catalogue_states','catalogue_state_products','catalogue_state_audit',
                   'catalogue_products','catalogue_product_barcodes');
-- expect relrowsecurity = true for all

-- 6.10 Anon cannot execute the RPCs (ACL sanity)
SELECT has_function_privilege('anon',
         'public.fn_lookup_global_product(text,uuid)', 'EXECUTE');   -- expect false
SELECT has_function_privilege('authenticated',
         'public.fn_lookup_global_product(text,uuid)', 'EXECUTE');   -- expect true
```

---

## 7. State isolation security tests

Run these while authenticated as the relevant business users (JWT per user). The
required behavior is enforced in PostgreSQL **and** server APIs — the client cannot
override it by editing `country_code`, `state_code`, `location_id` or `store_id`.

| # | Scenario | Expected |
| --- | --- | --- |
| 1 | **Pune (MH) business** registers an unknown manufacturer barcode via `fn_publish_product_to_catalogue`. | Returns success; a `catalogue_state_products` row `(IN, MH, <product>)` is created/reused; contribution recorded with `state_code='MH'`. |
| 2 | **Mumbai (MH) business** looks up the approved barcode (`fn_lookup_global_product`). | Product found, `source='catalogue'`. |
| 3 | **Beed (MH) business** searches / autocompletes (`fn_search_global_products_v2`). | Product returned with `region='same_state'` (district/city do not matter). |
| 4 | **Gujarat (GJ) business** looks up the MH-only barcode. | NOT found. No fallback. `fn_is_product_in_caller_state_catalogue` = false. |
| 5 | **Karnataka (KA) business** looks up the MH-only barcode. | NOT found. |
| 6 | **Gujarat (GJ) business** independently registers the SAME barcode. | Success; a **new** `catalogue_state_products` row `(IN, GJ, <same canonical product>)` is created. Canonical product/barcode are **reused**, not duplicated. |
| 7 | **Gujarat** users look up the barcode they registered. | Found (GJ mapping). It does NOT reveal that MH also has it. |
| 8 | Two MH businesses register the same barcode. | `ON CONFLICT (country_code,state_code,catalogue_product_id) DO NOTHING` — exactly one mapping, no duplicate. |
| 9 | Caller passes a modified `state_code` / `store_id` to an RPC. | Ignored — the RPC always resolves the store via `fn_resolve_authorized_store`, not from the argument. No cross-state data returned. |
| 10 | Direct `SELECT * FROM public.catalogue_products` (authenticated, no RLS bypass). | Returns only the caller's own-state approved products (RLS). Anon returns nothing. |
| 11 | Switch workspace MH → GJ without reloading. | `clearStateCatalogueCache()` runs on switch; no MH results survive in cache / pending-queue (queue is namespaced `ydo_pending_catalogue_publishes_{storeId}`). |
| 12 | Store has `catalogue_state_share_consent = false`. | Product is registered privately (own inventory only); NO `catalogue_state_products` row is created. |
| 13 | Store has no resolvable state (`state_code` NULL). | `fn_caller_state_code()` = NULL → shared catalogue is not accessible; private inventory still works. |
| 14 | Existing inventory, POS, billing, FEFO. | Unaffected — Phase 110 never touches `products` / `product_batches` integrity, only adds catalogue scoping. |
| 15 | Two concurrent contributions for the same barcode in the same state. | Unique constraint + `ON CONFLICT` ⇒ no duplicate canonical product or state mapping. |

Suggested SQL helpers (as an authenticated MH user):

```sql
SELECT * FROM public.fn_lookup_global_product('8901234567890');
SELECT * FROM public.fn_search_global_products_v2('milk', NULL, 10, 0);
SELECT public.fn_is_product_in_caller_state_catalogue('<catalogue_product_uuid>');
SELECT public.fn_state_catalogue_summary();
```

---

## 8. Legacy catalogue migration strategy

* §18a / §18b of the migration create mappings **only** from reliable records:
  historical contributions with a canonical `state_code`, and inventory linked to a
  catalogue product where the owning store has a reliable state.
* Everything else remains **UNASSIGNED**. There is no auto-assignment to Maharashtra
  or to every state.
* Operators review unassigned products and assign them explicitly:

```sql
-- List unassigned legacy products
SELECT * FROM public.fn_catalogue_admin_unassigned_products(200);

-- Assign a single product to a state (super admin)
SELECT public.fn_catalogue_admin_assign_state_product(
         '<catalogue_product_uuid>', 'IN', 'MH', 'verified legacy import');

-- Bulk import a set of products into a state (super admin)
SELECT public.fn_catalogue_admin_import_state_products(
         'IN', 'GJ', ARRAY['<uuid1>','<uuid2>']::uuid[]);

-- Per-state analytics (super admin)
SELECT * FROM public.fn_catalogue_admin_state_stats();
```

* No catalogue record is ever deleted.

---

## 9. Rollback instructions

Use only if Phase 110 must be reverted. The rollback restores the exact pre-110
RPC bodies (Phase 104 / 105 / 108) and the world-wide RLS, then drops the Phase 110
objects. It is non-destructive to catalogue data.

```sql
-- 1. Back up first (see the backup block at the top of the rollback file)
-- 2. Run the full contents of:
--    supabase/rollbacks/110_phase110_state_wise_shared_barcode_catalogue_rollback.sql
```

Rollback outline (11 sections):

1. Restore world-wide RLS on `catalogue_products` / `catalogue_product_barcodes`; restore moderation policy.
2. DROP the Phase 110 helper / admin / consent RPCs.
3. Restore `fn_publish_product_to_catalogue` (Phase 108).
4. Restore `fn_record_catalogue_contribution` (Phase 108).
5. Restore `fn_search_global_products_v2` (Phase 108, 6-tier ranking).
6. Restore `fn_lookup_global_product` (Phase 104, world-wide).
7. Restore `fn_search_global_products` (Phase 104, world-wide).
8. Restore `fn_adopt_catalogue_product_into_store` (Phase 105).
9. DROP `catalogue_state_products`, `catalogue_state_audit`, `catalogue_states` (FK order).
10. DROP Phase 110 indexes and columns (`stores.state_code`, consent columns; `catalogue_contributions.state_code`).
11. Restore grants.

> The rollback intentionally leaves the `public.stores.state` / location columns intact
> (they pre-date Phase 110). Only Phase 110 columns are removed. Verify with the
> `VERIFICATION` block at the end of the rollback file.

Backup before rollback:

```sql
CREATE TABLE IF NOT EXISTS public._backup_110_catalogue_state_products AS
  SELECT * FROM public.catalogue_state_products;
CREATE TABLE IF NOT EXISTS public._backup_110_catalogue_states AS
  SELECT * FROM public.catalogue_states;
-- keep these until you are certain the rollback is not needed
```

---

## 10. Frontend / application changes (Phase 110)

* **Terminology**: "Global Product Catalogue" → **"State Product Catalogue"**;
  "Global Barcode Search" → **"State Barcode Search"**; "Share Globally" →
  **"Share Within Your State"**. Onboarding consent copy explains state-level
  sharing. English / Hindi / Marathi strings updated.
* **Active state display**: `ProductList` shows e.g. *"Maharashtra Product Catalogue —
  Products shared by authorized businesses across Maharashtra."*
* **Cache isolation**: `clearStateCatalogueCache()` (in `barcodeService.ts`) is called on
  `switchWorkspace`; the offline publish queue is namespaced per store
  (`ydo_pending_catalogue_publishes_{storeId}`). No cross-state leakage via cache,
  offline storage or API responses.

---

## 11. Build / test commands

```bash
# From D:\Projects\Quiker-Ecosystem\Quiker-ERP
npm run build          # production build (also type-checks via tsc -b)
npx tsc --noEmit       # type-check only
npm run lint           # ESLint
npm test               # regression / unit tests (if configured)
```

The 15 scenarios in §7 above are the mandatory state-isolation acceptance tests.

---

## 12. Final restrictions (operator note)

* SQL is **never** auto-executed against Supabase by tooling — apply manually.
* `.gitignore` is never modified.
* Never commit or push to GitHub as part of this phase.
* Never discard existing changes.
* Do not modify unrelated functionality.
