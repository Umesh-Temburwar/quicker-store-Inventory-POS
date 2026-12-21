# Quiker Retail V1 — Test Report

> Status: **Verified — executed on the local workspace.**
> Only the commands listed below were actually run. No test result is claimed
> that was not observed.

---

## 1. Commands Executed & Results

| Check | Command | Result |
|-------|---------|--------|
| Frontend typecheck | `npx tsc -p tsconfig.app.json --noEmit` | **Pass** (exit 0) |
| Frontend lint | `npx oxlint src` | **Pass** — 0 errors, 420 warnings (pre-existing) |
| Backend tests | `npm test` → `vitest run` (server/) | **Pass** — 7 files, **76 tests** |
| Production build | `npm run build` (Vite) | **Pass** — built in ~3.3s |

> Note: the root `npm run typecheck` (`tsc --noEmit`) is a no-op in this repo; the
> effective frontend typecheck is `npx tsc -p tsconfig.app.json --noEmit`.

### Frontend lint detail

`oxlint` reports **0 errors**. The 420 warnings are pre-existing
`react-hooks/exhaustive-deps` and `react(only-export-components)` advisories, none
introduced by the Retail V1 changes, and none blocking.

### Backend test detail

```
✓ src/__tests__/security.test.ts                 (3 tests)
✓ src/__tests__/fefo.test.ts                     (8 tests)
✓ src/__tests__/catalogue_and_barcode.test.ts    (12 tests)
✓ src/__tests__/subscription.test.ts             (6 tests)
✓ src/__tests__/quick_commerce.test.ts           (14 tests)
✓ src/__tests__/ecommerce.test.ts                (26 tests)
✓ src/__tests__/workspace_onboarding.test.ts     (7 tests)

Test Files  7 passed (7)
Tests       76 passed (76)
```

### Production build detail

`vite build` transformed 4,093 modules and emitted `dist/` successfully. The only
build advisories were the standard Vite `configLoader: native` notice and a
large-chunk warning — both pre-existing and non-blocking.

---

## 2. Coverage Relevant to Retail V1

The existing suite already exercises the areas Retail V1 depends on:

- **Catalogue & barcode** (`catalogue_and_barcode.test.ts`) — barcode handling and
  catalogue behaviour.
- **FEFO** (`fefo.test.ts`) — first-expired-first-out batch deduction.
- **Workspace onboarding** (`workspace_onboarding.test.ts`) — onboarding payload
  and multi-business flow.
- **Security** (`security.test.ts`) — authorization/isolation guards.

---

## 3. Manual / Scenario Coverage (from the V1 test list)

The following V1 scenarios are covered by design and the checks above, but were
**not** re-executed as separate automated integration tests in this run — they
require a live Supabase project:

- New supermarket registration and multi-category selection.
- Multiple business creation, business switching, and wrong-business-type
  correction.
- Mixed-category billing on one invoice.
- Unknown-barcode manual creation and pending-verification status.
- Product image fallback / broken-image handling.
- Category search in the wizard.
- Stock-in with batches; expiry and FEFO behaviour.
- Wholesale unit conversion.
- Cross-tenant access prevention (RLS).
- State selection and single-database routing fallback.
- Android responsiveness and existing thermal/PDF billing.

> These are marked Pending against a real Supabase project, not failed.

---

## 4. Migration Verification

Applying `supabase/99_phase99_retail_v1_scope_catalogue_and_routing.sql` ends with
a verification `SELECT` returning:

- `active_business_types` — expected **25**
- `primary_categories` (level 1) — expected **12** (11 retail + custom)
- `subcategories` (level 2) — expected **90+**
- `states_and_uts` — expected **36**
- `global_catalogue_products` — count seeded from existing distinct barcodes
- `business_routing_rows` — one per existing business

These figures are produced by the migration itself and should be confirmed after
running it in the target project.

---

## 5. Known Limitations

- Lint warnings (420) are pre-existing and not addressed by this change.
- Large JS chunks (>800 kB) remain; code-splitting is out of scope for V1.
- No live end-to-end integration test was run (no target Supabase project in this
  environment).
- No paid services were activated, no production deploy and no Android build were
  performed.

---

## 6. Implementation Status

- **Implemented & verified:** typecheck, lint, backend tests, production build.
- **Pending/manual:** live Supabase integration test run on a real project.
