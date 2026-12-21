# Phase 98 — Authentication, Registration & Multi-Business Onboarding

**Project:** Quiker Store (Yogeshwari Dairy Shop Inventory System)
**Scope:** Multi-business SaaS onboarding for the Inventory ERP & POS app
**Status:** Implementation complete, verified (typecheck / lint / tests / production build all passing)

---

## 1. Files Created

### Database (Supabase)
| File | Purpose |
| --- | --- |
| `supabase/98_phase98_multi_business_onboarding.sql` | Forward migration — 8 new tables (`business_types`, `business_branches`, `business_counters`, `business_memberships`, `business_categories`, `business_settings`, `business_invitations`, `onboarding_drafts`), additive columns on `public.stores` + `public.profiles`, RLS policies, and 11 functions (`has_business_membership`, `is_business_owner_member`, `fn_get_my_workspaces`, `fn_switch_active_workspace`, `fn_save_onboarding_draft`, `fn_create_business_workspace`, `fn_create_business_invitation`, `fn_accept_business_invitation`, `fn_change_business_type`, updated `handle_new_user`, `trg_fn_guard_profile_privileged_columns`). Backfills existing stores/profiles/workers with zero data loss. |
| `supabase/98_phase98_multi_business_onboarding_rollback.sql` | Rollback — drops all Phase 98 tables/functions/triggers and the additive columns, preserving all existing stores, products, stock, sales and workers. |

### Frontend
| File | Purpose |
| --- | --- |
| `src/config/businessCatalog.ts` | Business types, module catalogs, countries/states, ownership & operating models, product categories, default-module builder. |
| `src/i18n/onboardingTranslations.ts` | Onboarding copy for `en` / `hi` / `mr`. |
| `src/types/workspace.ts` | Workspace domain types (`WorkspaceSummary`, `WorkspacesEnvelope`, `SmartRouteDecision`, `OnboardingPayload`, …). |
| `src/lib/workspaceRouting.ts` | Pure deterministic Smart Post-Login Routing engine (`resolveSmartPostLoginRoute`, Scenarios 1–9). |
| `src/services/workspaceService.ts` | Client service layer — Supabase RPC → Express fallback → legacy envelope fallback. |
| `src/context/WorkspaceContext.tsx` | Workspace state provider (envelope, workspaces, active workspace/branch, draft, routing decision, screen mode, switch/accept/save actions). |
| `src/components/Onboarding/WelcomeScreen.tsx` | Post-signup welcome / entry screen. |
| `src/components/Onboarding/BusinessOnboardingWizard.tsx` | 7-step onboarding wizard with debounced (900 ms) draft autosave. |
| `src/components/Workspaces/WorkspacesPage.tsx` | Multi-business switcher page. |
| `src/components/Workspaces/WorkspaceStatusScreens.tsx` | Branch select, suspended business, no membership, super-admin notice. |
| `src/components/Settings/BusinessSettingsSection.tsx` | Business/modules settings surface (registered in Settings). |

### Backend (Express)
| File | Purpose |
| --- | --- |
| `server/src/routes/workspaceRoutes.ts` | `/api/v1/workspaces` routes with auth + rate limiting + Zod validation. |
| `server/src/controllers/workspaceController.ts` | Thin controllers invoking the workspace service. |
| `server/src/services/workspaceService.ts` | Supabase RPC layer with in-memory simulation fallback for tests / `ALLOW_DEV_AUTH` local mode. |
| `server/src/schemas/workspaceSchemas.ts` | Zod schemas for every workspace endpoint. |

### Tests
| File | Purpose |
| --- | --- |
| `server/src/__tests__/workspace_onboarding.test.ts` | New auth / onboarding / RLS & membership authorization suite (7 tests). **Added this session.** |

---

## 2. Files Modified

| File | Change |
| --- | --- |
| `src/App.tsx` | Wired `WorkspaceProvider` (inside `AuthProvider`, outside `StoreProvider`) and added the smart-routing render branch for Welcome / Wizard / Workspaces / Branch-select / Suspended / No-membership / Super-admin screens. |
| `src/components/Settings/SettingsPage.tsx` | Registered `BusinessSettingsSection` (owner-only). |
| `src/components/Auth/LoginPage.tsx` | Separate Sign In vs. Create Account flows; signup schema fix. |
| `src/context/AuthContext.tsx` | `quiker_workspace_switched` listener to re-sync role/worker profile on business switch. |
| `src/context/SubscriptionContext.tsx` | Defer subscription activation until an active store exists. |
| `src/components/Settings/NotificationPreferencesSection.tsx` | Type fix (`ariaLabel` on toggle). |
| `server/src/routes/index.ts` | Mounted `/workspaces` router. |
| `server/src/services/workspaceService.ts` | Renamed internal helper `useSimulation` → `shouldSimulate` (backend helper was mis-flagged as a React Hook by the linter). |
| `server/.env.example` | Note that Phase 98 reuses existing Supabase credentials; pointer to the migration. |
| `.env.example` | Note that `VITE_ENABLE_REGISTRATION=true` enables the Create-Account → onboarding flow. |

---

## 3. Database Migrations Prepared

1. `supabase/98_phase98_multi_business_onboarding.sql` — forward migration (idempotent, additive, data-preserving backfill).
2. `supabase/98_phase98_multi_business_onboarding_rollback.sql` — safe rollback.

No production database was modified during this work.

---

## 4. Authentication & Registration Changes

- **Sign In vs. Create Account** are now distinct flows on `LoginPage`.
- **Registration** creates the Supabase auth user only; it no longer auto-provisions a single store. Store/business creation is deferred to onboarding.
- **Worker authentication** path preserved (`WorkerSessionProfile`), with role/worker profile re-synced whenever the active business switches.
- **Duplicate registration prevention** for business creation is enforced server-side via a per-owner `idempotencyKey`.
- Dev-token identities remain strictly gated to `NODE_ENV=test` / explicit `ALLOW_DEV_AUTH`.

---

## 5. Post-Login Routing Changes

`src/lib/workspaceRouting.ts` implements a deterministic Smart Post-Login Routing engine. `WorkspaceContext.screenMode` (`auto` | `onboarding_welcome` | `onboarding_wizard` | `workspaces` | `branch_select` | `dashboard`) lets explicit user navigation win, while `auto` defers to the `routeDecision`. `App.tsx` maps the decision to the correct screen, and protects existing users (`hasExistingBusiness`) so an active user is never bounced into onboarding if the workspace envelope load degrades.

---

## 6. Workspace Management Features

- Create business (single shop / multiple branches / multiple warehouses) with business type, ownership, operating model, location, tax, modules, categories, plan.
- Save & resume onboarding draft (7-step wizard, debounced autosave).
- Multiple businesses per owner + switch between them; branch selection per business.
- Wrong-business-type correction without data loss.
- Custom category creation.
- Owner-issued invitations with role-scoped permissions; single-use, expiring tokens.
- Cross-tenant isolation via RLS + membership authorization (owner-only actions gated).
- Owner Business Settings section (modules, billing, regional, tax, checklist dismissal).

---

## 7. Test Results

| Command | Result |
| --- | --- |
| `npx vitest run src/__tests__/workspace_onboarding.test.ts` (server) | **7 passed** |
| `npm test` (server full suite) | **76 passed / 7 files** |
| `npm --prefix server run build` (`tsc`) | **exit 0** |
| `npx tsc -p tsconfig.app.json --noEmit` (frontend) | **exit 0** |
| `npx oxlint` | **0 errors**, 441 pre-existing warnings (unchanged) |
| `npm run build` (Vite production) | **success** |

> Note: root `npm run typecheck` (`tsc --noEmit`) is a no-op in this repo; the effective frontend type-check is `npx tsc -p tsconfig.app.json --noEmit`.

The new suite covers: unauthenticated access rejection, Zod payload validation, full owner onboarding lifecycle (draft → create → idempotent retry → list → switch → branch select → add branch → add category → business-type correction → settings), multiple businesses + switching, cross-tenant isolation (RLS / membership authorization), invitation flow with role-scoped permissions and single-use tokens, and super-admin signalling.

---

## 8. Required Manual Supabase Configuration

1. **Apply the migration** `supabase/98_phase98_multi_business_onboarding.sql` in the Supabase SQL editor (or via `supabase db push`). Keep the rollback file ready.
2. Confirm the RPC functions (`fn_get_my_workspaces`, `fn_create_business_workspace`, `fn_switch_active_workspace`, `fn_save_onboarding_draft`, `fn_create_business_invitation`, `fn_accept_business_invitation`, `fn_change_business_type`) are `SECURITY DEFINER` and executable by the `authenticated` role.
3. Verify RLS is enabled on all 8 new tables and that the updated `handle_new_user` trigger is active.
4. Set environment variables — **no new variables are required**; Phase 98 reuses the existing Supabase credentials and `ALLOW_DEV_AUTH`. Ensure `server/.env` has `SUPABASE_URL` / `SUPABASE_ANON_KEY` (or `SUPABASE_PUBLISHABLE_KEY`) / `SUPABASE_SERVICE_ROLE_KEY`, and the frontend has `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`.
5. Optionally set `VITE_ENABLE_REGISTRATION=true` to expose the Create Account flow.
6. Keep `ALLOW_DEV_AUTH=false` in production.

---

## 9. Remaining Limitations

- The automated suite runs against the **in-memory simulation** (Supabase is disabled under `NODE_ENV=test`). True RLS/RPC behaviour must be validated against a staging project (e.g. with `USE_LIVE_SUPABASE_IN_TESTS=true`).
- Email verification, Google login and Email OTP depend on Supabase Auth provider configuration and were not exercised end-to-end without a live project.
- Per instruction (“ui change mat karo”), **no existing Navbar/Dashboard visuals were altered**. Business/branch switching is surfaced functionally (provider + smart routing + owner Business Settings section), not via new dashboard selector widgets. Optional dashboard selectors remain a follow-up.
- Until the Phase 98 functions exist, the client falls back to a legacy envelope so existing users keep working.
- Pre-existing Vite bundle chunk-size warning (>800 kB) remains.

---

## 10. Deployment Instructions

1. **Database:** apply `supabase/98_phase98_multi_business_onboarding.sql`; smoke-check the functions and RLS; keep the rollback script available.
2. **Environment:** configure Supabase credentials on the backend host (e.g. Render) and the frontend build; set `VITE_ENABLE_REGISTRATION=true` if registration should be public.
3. **Build:** `npm run build` (frontend → `dist/`) and `npm --prefix server run build` (backend → `server/dist/`).
4. **Test:** `npm test` (runs the server Vitest suite).
5. **Deploy:** publish `dist/` and start the backend with `node server/dist/index.js`.
6. **Smoke test:** register a new account → complete the onboarding wizard → land on the dashboard → verify `GET /api/v1/workspaces` returns header `X-Workspace-Source: cloud` (confirms the migration is live). Then verify an existing user still reaches the dashboard unchanged.
