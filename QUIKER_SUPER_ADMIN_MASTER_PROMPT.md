# QUIKER SUPER ADMIN — MASTER DEVELOPMENT PROMPT & REPOSITORY ANALYSIS

> **Document type:** Self-contained master engineering brief for building a **separate** website named **"Quiker Super Admin"** (also referred to within this repository as **"Quiker Control"**, repo handle `quicker-control`).
>
> **Audience:** A future AI coding agent (or human engineer) that does **NOT** have access to the original Inventory repository. Every important detail needed to understand, integrate with, and extend the existing Quiker ecosystem is reproduced here.
>
> **Generated from:** a read-only recursive audit of the repository at `d:\Projects\Yogeshwari Dairy Shop Inventory System` (GitHub: `Umesh-Temburwar/quicker-store-Inventory-POS`).
>
> **Analysis date basis:** repository working copy as of 2026-12-21. All statements are derived from files in the repository; nothing was executed against a live database.

---

## HOW TO READ THIS DOCUMENT

### Status labels (used throughout)

| Label | Meaning |
|---|---|
| **IMPLEMENTED AND VERIFIED** | Code exists in the repository and there is corroborating evidence (test run, build, or verification report) that it works. |
| **IMPLEMENTED BUT NOT VERIFIED** | Code exists in the repository but has NOT been proven to work against a live database / environment. |
| **PARTIALLY IMPLEMENTED** | Some code exists but the feature is incomplete. |
| **PLANNED** | Described/specified in documentation or roadmap, but no (or trivial) implementation exists. |
| **NOT IMPLEMENTED** | No implementation and no concrete plan. |
| **UNKNOWN** | Cannot be determined from the repository. |

### Two hard distinctions maintained throughout

1. **Repository-defined schema vs. deployed schema.** An SQL migration file existing in `supabase/` does **NOT** prove it was executed. The repository contains explicit evidence (see §15, §20) that at least one recent migration phase was **statically verified but not executed against live PostgreSQL**. Treat all schema as "defined in source, deployment unconfirmed."
2. **Repository findings vs. architectural recommendations.** Sections marked **[RECOMMENDATION]** are proposals for the new Super Admin product, not descriptions of existing code.

### Secrets & PII policy
This document intentionally contains **no** credentials, keys, tokens, passwords, service-role keys, or real customer/employee records. Only environment **variable names** and their purposes are reproduced. Where the repository embeds a Supabase project URL / anon key default, only the *existence* of such a default is noted, never the value.

---

## TABLE OF CONTENTS

1. Executive summary
2. Existing Quiker ecosystem overview
3. Complete repository architecture
4. Full database schema reference
5. API endpoint reference
6. Authentication and authorization specification
7. Multi-tenant architecture
8. Business types and categories
9. Global catalogue architecture
10. Database routing architecture
11. Super Admin functional requirements
12. Recommended technical architecture [RECOMMENDATION]
13. New API and database requirements [RECOMMENDATION]
14. User interface specification [RECOMMENDATION]
15. Security and privacy requirements
16. Development roadmap [RECOMMENDATION]
17. Testing and acceptance criteria
18. Deployment strategy
19. Free-tier constraints
20. Known risks and pending decisions
21. Repository evidence and references
22. Complete standalone implementation prompt for a future AI coding agent
- Appendix A. Repository inspection checklist (inspected / skipped files)

---

# 1. EXECUTIVE SUMMARY

**What exists today.** The repository is a mature, full-stack **Inventory Management + Counter POS Billing + FEFO Batch/Expiry ERP + Quick-Commerce order-fulfilment** platform named **"Quiker"** (frontend package name `quicker-store-frontend`, ecosystem display title *"Quiker — Inventory ERP & POS Billing"*). It is built on **React 19 + TypeScript + Vite**, a **Node.js/Express 4 + TypeScript + Zod** shared backend (`server/`), **Supabase PostgreSQL** (Auth, Storage, Realtime, RLS, PL/pgSQL RPCs), and a **Capacitor 8 Android** wrapper. Source: [README.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/README.md), [package.json](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/package.json), [server/package.json](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/package.json).

**Ecosystem context.** Quiker is designed as a **four-app ecosystem** sharing one backend and one Supabase database: Customer, Store (this repo), Rider, and **Control (Super Admin)**. See [docs/FOUR_APP_ARCHITECTURE.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/FOUR_APP_ARCHITECTURE.md) and [docs/MASTER_ECOSYSTEM_ARCHITECTURE.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/MASTER_ECOSYSTEM_ARCHITECTURE.md).

**Super Admin status — the critical finding.** A **platform-level `super_admin` role** and **13 exclusive `/api/v1/super-admin/*` REST endpoints already exist** in the backend ([server/src/routes/superAdminRoutes.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/routes/superAdminRoutes.ts)). However, **no Super Admin user interface exists inside this repository** by design ([docs/SUPER_ADMIN_INTEGRATION.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/SUPER_ADMIN_INTEGRATION.md)). A **detailed specification package** for the separate Super Admin app already exists at `docs/quicker-control-handoff/` (10 documents covering master prompt, API contract, feature matrix, security, UI/UX, database context, deployment, and a backend gap analysis). **This master prompt is intended to supersede/aggregate that package into one self-contained document.**

**Evidence of state.** Static verification reports in the repo state: TypeScript typecheck **pass**, `oxlint` **pass** (0 errors, ~420–441 pre-existing warnings), backend Vitest **76 tests passing across 7 files**, and production build **pass** ([docs/retail-v1/TEST_REPORT.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/retail-v1/TEST_REPORT.md), [PHASE_98_MULTI_BUSINESS_ONBOARDING_REPORT.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/PHASE_98_MULTI_BUSINESS_ONBOARDING_REPORT.md)). All tests run against an **in-memory simulation**, not a live Supabase instance.

**Key scale fact.** The system is stated to manage **46,000+ catalogue records**, stock batches and sales with cross-tenant isolation ([README.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/README.md), [QUIKER_RETAIL_V1_REPORT.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/QUIKER_RETAIL_V1_REPORT.md)).

**Contradictions the new agent must NOT resolve silently.** The docs disagree about whether "Quiker Control" is already built (`docs/MASTER_EXECUTION_STATUS.md` says Phase 4 "COMPLETED AND VERIFIED" in a separate repo `D:\Projects\quicker-control`) or merely specified (`docs/DEPLOYMENT_GUIDE.md` says "Not yet developed"). See §20.

---

# 2. EXISTING QUIKER ECOSYSTEM OVERVIEW

## 2.1 Product identity

| Attribute | Value | Source |
|---|---|---|
| Ecosystem name | **Quiker** | [src/config/branding.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/config/branding.ts) |
| Tagline | *"Faster Shopping. Smarter Living."* | brand-guidelines.md |
| This repo's app | Display: **"Inventory ERP & POS Billing"**, handle `quikerstore`, repo `quicker-store-Inventory-POS` | src/config/branding.ts |
| Frontend package name | `quicker-store-frontend` | package.json |
| Backend package name | `quicker-store-backend` | server/package.json |
| Super Admin app | **"Quiker Control"**, role *"Super Admin Platform"*, repo `quicker-control` | src/config/branding.ts, docs/FOUR_APP_ARCHITECTURE.md |
| Legacy branding | The repo/folder is named "Yogeshwari Dairy Shop Inventory System"; legacy Android appId is `com.yogeshwari.dairyinventory` | capacitor.config.ts, android/app/build.gradle |
| Trademark note | Docs warn "Quiker" is **not** trademark-cleared vs. "Quikr" — formal clearance needed before commercial launch | brand-guidelines.md |

## 2.2 The four apps (target ecosystem)

Per [docs/FOUR_APP_ARCHITECTURE.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/FOUR_APP_ARCHITECTURE.md), [docs/MASTER_ECOSYSTEM_ARCHITECTURE.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/MASTER_ECOSYSTEM_ARCHITECTURE.md):

| # | App | Repo handle | Role | Local workspace (from docs) | Local port (from docs) |
|---|---|---|---|---|---|
| 1 | Quiker Customer | `quicker-customer` | Customer storefront, cart, order tracking | `D:\Projects\Yogeshwari-Dairy-Ecommerce` | 5173 |
| 2 | **Quiker Store (this repo)** | `quicker-store-Inventory-POS` | Inventory, POS billing, FEFO batches, online-order fulfilment | `d:\Projects\Yogeshwari Dairy Shop Inventory System` | 5174 |
| 3 | Quiker Rider | `quicker-partner` | Delivery rider PWA, GPS, OTP proof-of-delivery | `D:\Projects\quicker-partner` | 5175 |
| 4 | **Quiker Control (the new app)** | `quicker-control` | Super Admin platform | `D:\Projects\quicker-control` | 5176 |
| — | Quiker Backend | `quicker-backend` | Shared Express API | `server/` (this repo) | 5000 |

> Ports/workspace paths above are from documentation and may be aspirational. **[UNKNOWN]** whether all four apps are deployed in production today.

## 2.3 Shared backend & database

- **One backend** (`server/`, `quicker-store-backend`) serves all frontends under base path `/api/v1`. Route groups: `/auth`, `/products`, `/categories`, `/brands`, `/units`, `/suppliers`, `/stock`, `/ai`, `/ecommerce`, `/rider`, `/super-admin`, `/subscriptions`, `/workspaces` ([server/src/routes/index.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/routes/index.ts)).
- **One Supabase project/PostgreSQL database.** Frontend client has a canonical cloud URL default and an embedded anon key (values intentionally not reproduced) in [src/lib/supabase.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/lib/supabase.ts). Backend uses `SUPABASE_URL` + `SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` env vars ([server/src/config/env.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/config/env.ts)).
- The Super Admin app must connect via the **shared backend** and (read-mostly) Supabase **anon key only** — never the service-role key.

## 2.4 Core capabilities (existing Quiker Store)

Reproduced from [README.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/README.md):

1. **Inventory & catalogue separation** — master catalogue (`products`) vs. live stock (`stock_quantity`) vs. batch lots; PackSense India barcode imports; brand/category/photo merchandising.
2. **Counter POS billing & FEFO deduction** — 2-tab mobile counter UI; FEFO (First-Expired-First-Out) auto-deduction excluding expired stock; Cash/UPI/Udhar/Split payments; PDF invoices & cash memos.
3. **Batch, expiry & spoilage tracking** — `batches` with mfg/expiry/remaining qty/cost per lot; expiry dashboard; write-offs; customer & supplier returns; WhatsApp alerts.
4. **Quick-commerce orders & dispatch** — live order alarm; lifecycle `PLACED → CONFIRMED → PREPARING → RIDER_ASSIGNED → OUT_FOR_DELIVERY → DELIVERED` (+ cancellation/failed delivery); rider assignment; Leaflet GPS route view.
5. **Retail ERP, Udhar Khata & reports** — credit ledger with WhatsApp reminders; expenses/investments; profit & loss; PDF/Excel/CSV exports.
6. **RBAC & store isolation** — Owner + Worker accounts with per-module permissions; master passcode (SHA-256) + optional WebAuthn biometric unlock; multi-store architecture readiness.

## 2.5 Quiker Retail V1 scope

Retail V1 narrows the platform to **branded, manufacturer-barcoded Grocery / Dairy / Supermarket / Packaged Food / FMCG** retail. Everything is **additive and non-destructive** — all existing 46,000+ products, stock, batches, invoices, sales, Khata and reports are preserved ([README.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/README.md), [docs/retail-v1/QUIKER_RETAIL_V1_SCOPE.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/retail-v1/QUIKER_RETAIL_V1_SCOPE.md)). Details in §8, §9, §10.

**Out of V1 scope:** automobile, electronics, clothing, jewellery, pharmacy, manufacturing, restaurant POS, payroll, double-entry accounting.

---

# 3. COMPLETE REPOSITORY ARCHITECTURE

## 3.1 Top-level layout

```
quicker-store-Inventory-POS/
├── src/                  # PRIMARY React + TS + Vite Store Partner frontend
│   ├── components/       # POS, Inventory, Scanner, Online Orders, Auth, Khata, Reports, Settings, Dashboard, Onboarding, Workspaces, Admin, Subscription, SupplierImport, Common, ui, brand
│   ├── config/           # branding.ts, businessCatalog.ts, subscriptionPlans.ts, appVersion.ts
│   ├── context/          # AuthContext, StoreContext, SubscriptionContext, WorkspaceContext, ThemeContext, LanguageContext
│   ├── hooks/            # useDebounce, useNetworkStatus, useNetworkSync, useRealtimeStatus, useShakeDetector, useLocalStorage, ...
│   ├── lib/              # permissions, security, supabase, apiBase, workspaceRouting, registrationConfig, exportUtils, barcodeService, productImageService, ...
│   ├── services/         # worker, storeProfile, onlineOrders, subscription, workspace, banner, notification, realtime, offlineSync, ...
│   ├── utils/            # barcodeScannerEngine, barcodeChecksum, barcodeOcrFallback, imageFetchingEngine, formatters, testSuite, supabase
│   ├── types/            # index.ts, workspace.ts, onlineOrders.ts
│   └── i18n/             # onboardingTranslations.ts
├── server/               # Shared Express + TS backend (quicker-store-backend)
│   └── src/              # controllers, routes, services, schemas, middleware, config, utils, scripts, types, __tests__
├── supabase/             # Versioned additive PostgreSQL migrations 01..99 + rollbacks + edge functions
├── android/              # Capacitor Android project (appId com.yogeshwari.dairyinventory)
├── client/               # SEPARATE/secondary React-18 Vite scaffold app (dairy-shop-client) — status unclear, see §3.7
├── docs/                 # architecture, API contracts, openapi.json, handoff packages, design, brand reports
├── public/               # PWA manifest, service worker, icons, brand SVGs, downloadable assets
├── .oxlintrc.json        # lint config
├── capacitor.config.ts    # Capacitor runtime config
├── vercel.json           # Vercel SPA + /api proxy + security headers
└── package.json          # Root scripts & deps
```

## 3.2 Frontend architecture (this repo, `src/`)

**[IMPLEMENTED AND VERIFIED — static]** — evidence: typecheck/lint/build pass in test reports.

### 3.2.1 Entry points
- [src/main.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/main.tsx) — React `StrictMode`, `ErrorBoundary`, registers the product-image service worker (`/sw.js`), renders `<App />`.
- [index.html](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/index.html) — `lang="en"`, `data-theme="sunset"`, pre-mount inline SVG "Quiker" splash, Google Fonts (Inter, Plus Jakarta Sans), `<link rel="manifest" href="/manifest.webmanifest">`, `theme-color`. Default theme key `quiker_brand_theme`.

### 3.2.2 Routing model
- **No React Router.** Routing is **hash-based** with an `activeView` state held in `StoreContext`; valid views are a fixed union enumerated in `VALID_APP_VIEWS`.
- Valid views (from App.tsx/audit): `dashboard`, `pos`, `sales`, `inventory`, `purchases`, `damages`, `udhar`, `expenses`, `analytics`, `billing`, `reorder`, `expiry`, `returns`, `settings`, `support`, `image-health`, `supplier-pdf-import`, `ecommerce-orders`.
- **Guard chain:** `getEffectiveUserAccess()` + `canAccessView()` ([src/lib/permissions.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/lib/permissions.ts)); unauthorized users are redirected to `getDefaultAllowedView()`. Additional gates: master passcode lock overlay; subscription checkout gate for non-paying owners; smart post-login routing in [src/lib/workspaceRouting.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/lib/workspaceRouting.ts).
- **Lazy loading:** heavy modules (`BillingCounter`, `ProductList`, `ReorderNeedsView`, `ExpiryDashboard`, `PurchaseTracker`, `DamageTracker`, `KhataBook`, `ExpenseTracker`, `ProfitReport`, `DailySalesTracker`, `ReturnsTracker`, `SettingsPage`) via `React.lazy` + `Suspense`.

### 3.2.3 Provider composition (outer → inner)
`ThemeProvider → LanguageProvider → AuthProvider → SubscriptionProvider → WorkspaceProvider → StoreProvider` ([src/App.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/App.tsx)).

### 3.2.4 State management (React Context)
| Context | File | Holds | Persistence keys | Backend touchpoints |
|---|---|---|---|---|
| Auth | [src/context/AuthContext.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/context/AuthContext.tsx) | Supabase user/session, `role` (Owner/Admin), `adminSlot`, `workerProfile`, security lock state | `ydo_active_role`, `ydo_admin_slot`, `ydo_sec_v2_<uid>_*`, `yd_auth_local_user` | Supabase `auth.onAuthStateChange`, `profiles` realtime, `fn_resolve_or_provision_caller_profile` |
| Store | [src/context/StoreContext.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/context/StoreContext.tsx) | products, sales, batches, purchases, damages, expenses, returns, udhar, pagination, period metrics, time filter, scanner target | `ydo_products`, `ydo_batches`, `ydo_sales`, `ydo_purchases`, `ydo_damages`, `ydo_customers`, `ydo_udhar_transactions`, `ydo_expenses`, `ydo_returns`, `ydo_supplier_returns`, `ydo_admin_activities` | `realtimeManager` subscriptions |
| Workspace | [src/context/WorkspaceContext.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/context/WorkspaceContext.tsx) | `envelope`, `workspaces`, `activeWorkspace`, `activeBranch`, `draft`, `pendingInvitations`, `screenMode` | `quiker_last_workspace_v1_<uid>`, `quiker_onboarding_draft_v1_<uid>`, `quiker_checklist_dismissed_v1_<storeId>` | RPCs `fn_get_my_workspaces`, `fn_save_onboarding_draft`, `fn_create_business_workspace`, `fn_switch_active_workspace` |
| Subscription | [src/context/SubscriptionContext.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/context/SubscriptionContext.tsx) | subscription snapshot, entitlements, pending payment, `needsCheckout` | `quicker_pending_plan_v1`, `quicker_local_subscriptions_v1` | RPCs `fn_activate_free_subscription`, `fn_start_paid_checkout`, `fn_verify_subscription_payment` |
| Theme | [src/context/ThemeContext.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/context/ThemeContext.tsx) | `brandTheme`, resolved light/dark | `quiker_brand_theme` | sets `data-theme`, `theme-color` |
| Language | [src/context/LanguageContext.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/context/LanguageContext.tsx) | `language` (currently **hard-pinned to `'en'`**) + ~300 English UI strings | `dairy_language = 'en'` | — |

> **[IMPORTANT]** The UI is **English-only today** despite `'hi'`/`'mr'` type definitions existing (README's TOC and a design doc mention Marathi/Hindi, but the runtime pins English). This is a documented **doc-vs-code contradiction** — see §20.

### 3.2.5 Services & lib (selection; see §21 for full references)
- [src/lib/supabase.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/lib/supabase.ts) — Supabase client, canonical cloud URL default + embedded anon fallback (value withheld), localStorage overrides `supabase_url`/`supabase_key`, `generateUUID()`, `getSupabaseAuthStorageKey()`, `sanitizeCorruptAuthStorage()`.
- [src/lib/permissions.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/lib/permissions.ts) — `EffectiveUserAccess`, `canAccessView()`.
- [src/lib/security.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/lib/security.ts) — passcode salt, SHA-256 hashing, 5-attempt lockout, scoped storage keys `ydo_sec_v2_<uid>_hash`/`_failed_attempts`.
- [src/lib/apiBase.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/lib/apiBase.ts) — production API base (Render URL) + dev proxy to `/api/v1`.
- [src/lib/registrationConfig.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/lib/registrationConfig.ts) — registration **disabled by default**; Owner-only toggle stored in `profiles.default_redirect_view` as `dashboard:reg_on`/`dashboard:reg_off`; localStorage `ydo_allow_user_registration`.
- [src/services/workspaceService.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/services/workspaceService.ts), [src/services/subscriptionService.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/services/subscriptionService.ts), [src/services/workerService.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/services/workerService.ts), [src/services/storeProfileService.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/services/storeProfileService.ts), [src/services/onlineOrdersService.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/services/onlineOrdersService.ts), [src/services/realtime/realtimeManager.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/services/realtime/realtimeManager.ts), [src/services/offlineSyncService.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/services/offlineSyncService.ts), [src/services/notificationService.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/services/notificationService.ts).
- Barcode/OCR/AI helpers: [src/utils/barcodeScannerEngine.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/utils/barcodeScannerEngine.ts), [src/utils/barcodeChecksum.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/utils/barcodeChecksum.ts), [src/utils/barcodeOcrFallback.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/utils/barcodeOcrFallback.ts), [src/utils/imageFetchingEngine.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/utils/imageFetchingEngine.ts), [src/lib/productImageService.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/lib/productImageService.ts).

### 3.2.6 Frontend RBAC (see §6 for full model)
- Roles in UI: **Owner** and **Admin/Worker** (+ worker sub-roles: `Cashier`, `Manager`, `Admin`, `inventory_staff`, `packer`, `delivery_boy`).
- Worker permission keys: `pos`, `inventory_view`, `inventory_edit`, `online_orders`, `khata`, `expenses`, `reports`.
- Owner-only views: `settings`, `support`, `image-health`, `billing`.
- Default permission templates live in [src/services/workerService.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/services/workerService.ts) (`DEFAULT_PERMISSIONS_BY_ROLE`).

### 3.2.7 Frontend feature modules (file → purpose)
See [README.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/README.md) + audit. Full module→file mapping is in §21 evidence table, but the key groups:

- POS billing: [src/components/POS/BillingCounter.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/components/POS/BillingCounter.tsx)
- Inventory: `src/components/Inventory/*` (ProductList, StockInwardModal, ProductBatchesModal, ReorderNeedsView)
- Scanner: `src/components/Scanner/*` (BarcodeScannerModal, BarcodeStockInModal, ExpiryOcrModal, InvoiceScannerModal, QuickProductRegisterModal)
- Dashboard: `src/components/Dashboard/*` (DashboardView, MetricsOverview, MyPlanCard, …)
- Reports: [src/components/Analytics/ProfitReport.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/components/Analytics/ProfitReport.tsx)
- Sales: [src/components/Sales/DailySalesTracker.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/components/Sales/DailySalesTracker.tsx)
- Returns / Purchases / Expenses / Damages / Expiry: `src/components/{Returns,Purchases,Expenses,Damages,Expiry}/*`
- Udhar Khata: [src/components/UdharKhata/KhataBook.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/components/UdharKhata/KhataBook.tsx)
- Online orders/E-commerce: [src/components/Admin/EcommerceOrdersView.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/components/Admin/EcommerceOrdersView.tsx), `src/components/OnlineOrders/*`
- Admin managers: `src/components/Admin/*` (WorkerManagerModal, BrandLogoManagerModal, CategoryPhotoManagerModal, PromotionalBannersModal, AssignRiderModal, DeliveryMapModal, ImageHealthView)
- Settings: `src/components/Settings/*` (SettingsPage, SettingsSectionIndex, BusinessSettingsSection, BillingSubscriptionSection, NotificationPreferencesSection, DataBackupRestore, SupabaseConfigModal, ChangeMasterPasscodeModal)
- Auth: `src/components/Auth/*` (LoginPage, LandingNavbar, PricingSection, MasterSecurityModal, PreLoginSections, loginTranslations)
- Onboarding: `src/components/Onboarding/*` (BusinessOnboardingWizard, WelcomeScreen)
- Workspaces: `src/components/Workspaces/*` (WorkspacesPage, WorkspaceStatusScreens)
- Subscription: `src/components/Subscription/*` (ActivationCheckout, BillingSubscriptionView)
- Supplier import: `src/components/SupplierImport/*` (SupplierPdfImportView, pdfParser, tallyXmlBuilder, barcodeLabelBuilder)

### 3.2.8 Module availability (perendum from §11 of the user's checklist)
The audit confirms these requested modules map to real files:

| Requested module | Present? | Location |
|---|---|---|
| Login page | Yes | src/components/Auth/LoginPage.tsx |
| Registration page | Yes (gated, default OFF) | `signUpWithEmail()` in AuthContext; toggle in Settings |
| Business onboarding | Yes | src/components/Onboarding/BusinessOnboardingWizard.tsx |
| Dashboard | Yes | src/components/Dashboard/DashboardView.tsx |
| Inventory management | Yes | src/components/Inventory/* |
| Product management | Yes | src/components/Inventory/* + Admin managers |
| Barcode scanning | Yes | src/components/Scanner/* + src/utils/barcode* |
| Stock-in / stock-out | Yes | Inventory/Scanner modals |
| Batch management | Yes | src/components/Inventory/ProductBatchesModal.tsx |
| FEFO expiry management | Yes | src/components/Expiry/ExpiryDashboard.tsx + server utils/fefoLogic.ts |
| POS billing | Yes | src/components/POS/BillingCounter.tsx |
| Sales history | Yes | src/components/Sales/DailySalesTracker.tsx |
| Invoice generation | Yes | jsPDF-based (invoice/thermal) — see exportUtils |
| Customer management | Partial | Udhar customers via KhataBook; e-commerce customers via backend |
| Udhar Khata | Yes | src/components/UdharKhata/KhataBook.tsx |
| Supplier management | Yes | src/components/SupplierImport/* + backend /suppliers |
| Purchase management | Yes | src/components/Purchases/PurchaseTracker.tsx |
| Expenses | Yes | src/components/Expenses/ExpenseTracker.tsx |
| Reports | Yes | src/components/Analytics/ProfitReport.tsx |
| Worker management | Yes | src/components/Admin/WorkerManagerModal.tsx |
| Role management | Yes | workerService.ts + permissions.ts |
| Settings | Yes | src/components/Settings/* |
| Profile management | Yes | AuthContext avatar + Settings |
| Business switching | Yes | WorkspaceContext / WorkspacesPage |
| Branch switching | Yes | WorkspaceContext `switchBranch()` |
| Notifications | Yes | src/services/notificationService.ts + Settings notification prefs |
| Offline functionality | Yes | src/services/offlineSyncService.ts + useNetworkSync |
| Language & currency settings | Partial | Regional settings (INR, en) in onboarding/business settings; UI pinned English |

## 3.3 Backend architecture (`server/`)

**[IMPLEMENTED BUT NOT VERIFIED against live DB]** — tests run against in-memory simulation.

- **Bootstrap** [server/src/index.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/index.ts): `express()`; middleware order = **Helmet → CORS (allowlist) → express-rate-limit (200 req / 15 min on `/api/`) → json(10mb)/urlencoded**; health at `/health` and `/api/health` returning `{ status, platform:'Quiker', service:'quicker-backend', ... }`; routes at `/api/v1`; 404 JSON (`ROUTE_NOT_FOUND`); centralized `errorHandler`; server starts only when `NODE_ENV !== 'test'` (default PORT 5000). Graceful shutdown on SIGTERM/SIGINT.
- **CORS allowlist:** `CLIENT_URL`, `APP_URL`, `CUSTOMER_APP_URL`, `RIDER_APP_URL`, **`SUPER_ADMIN_APP_URL`**, `CORS_ORIGINS`, `capacitor://localhost`, `https://localhost`, any `*.vercel.app`, plus localhost ports 5173–5176 (non-prod). Requests with no Origin are allowed (mobile/health). `credentials: true`.
- **Two Supabase clients** [server/src/config/supabase.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/config/supabase.ts): `supabaseClient` (anon) for general reads/auth verification; `supabaseAdmin` (`SUPABASE_SERVICE_ROLE_KEY`) for privileged writes (order ops, customer profile upserts, audit logs). `isSupabaseConfigured()` is `false` in tests unless `USE_LIVE_SUPABASE_IN_TESTS==='true'`.
- **Layers:** `routes/` → `controllers/` → `services/` (+ `schemas/` Zod validation, `middleware/` auth/rbac/validate/errorHandler, `utils/` AppError/apiResponse/fefoLogic/orderLifecycle, `config/`). In-memory **fallback/simulation** via [server/src/services/storeFallback.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/services/storeFallback.ts) when Supabase is unavailable — this is why tests pass with `X-Subscription-Source`/`X-Workspace-Source: simulation`.
- **Super Admin backend** is fully wired: [server/src/controllers/superAdminController.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/controllers/superAdminController.ts), [server/src/services/superAdminService.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/services/superAdminService.ts), [server/src/schemas/superAdminSchemas.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/schemas/superAdminSchemas.ts), [server/src/routes/superAdminRoutes.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/routes/superAdminRoutes.ts).

## 3.4 Database architecture (`supabase/`)

**[DEFINED IN SOURCE; DEPLOYMENT UNCONFIRMED]** A 99-numbered additive migration history (01…99) plus rollback scripts for the later phases, plus an edge function. See §4 for the full schema reference and §10 for routing.

## 3.5 Android / Capacitor

- [capacitor.config.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/capacitor.config.ts): `appId: com.yogeshwari.dairyinventory`, `appName: Quicker Store`, `webDir: dist`; dev-only cleartext/mixed-content/debug; SplashScreen 1200 ms (`#FFFDF9`), StatusBar bg `#B45309`, Keyboard resize=body.
- [android/app/build.gradle](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/android/app/build.gradle): namespace/applicationId `com.yogeshwari.dairyinventory`, `versionCode 6`, `versionName 1.0.5`, `minifyEnabled false`.
- [android/variables.gradle](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/android/variables.gradle): `minSdk 24`, `compileSdk 36`, `targetSdk 36`.
- Permissions (AndroidManifest): INTERNET, ACCESS_NETWORK_STATE, CAMERA, POST_NOTIFICATIONS, VIBRATE, READ_EXTERNAL_STORAGE (≤32), WRITE_EXTERNAL_STORAGE (≤28).
- PWA: [public/manifest.json](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/public/manifest.json) (name "Quiker — Inventory ERP & POS Billing", short "Quiker POS", standalone/portrait, theme `#10B981`); [public/sw.js](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/public/sw.js) caches **images only** (cache `ydo-product-images-v1`, max 1500), never `/api/`, auth, REST or realtime, and handles order push notifications.
- App update: [public/version.json](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/public/version.json) + [src/config/appVersion.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/config/appVersion.ts) (`CURRENT_APP_VERSION '1.0.5'`, `CURRENT_BUILD_NUMBER 6`, manifest URL `https://quicker-store.vercel.app/version.json`).

## 3.6 Build / static-analysis tooling

- Lint: `.oxlintrc.json` (plugins react/typescript/oxc; rules `react/rules-of-hooks: error`, `react/only-export-components: warn`). Script `npm run lint` = `oxlint`.
- TypeScript: `tsconfig.app.json` has `strict: false`, `strictNullChecks: false` (frontend NOT strict); `server` tsconfig is `strict: true`. Path alias `@/* → ./src/*`.
- Vite [vite.config.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/vite.config.ts): dev port 5173, host true, `/api` proxy (strips Origin), optional HTTPS, manual vendor chunks (react/charts/supabase/pdf/ocr/scanner), `chunkSizeWarningLimit 800`.
- Tailwind 3 (root + client), PostCSS/autoprefixer, `components.json` = shadcn/ui ("new-york", base slate, aliases `@/components`, `@/lib/utils`, `@/components/ui`, `@/hooks`).
- `.npmrc`: `loglevel=error`, `fund=false`, `audit=false`. `.gitignore` ignores `.env`, `.env.*` (keeps `!.env.example`), keystores, `dist/`, `supabase/`, `*.sql`.

## 3.7 The `client/` scaffold (status caveat)

- `client/package.json` = **`dairy-shop-client`**, React **18**, Vite 6, with its own Android project (`com.yogeshwari.dairy`) and its own `.env.example`.
- The root `build:all` script builds it (`client:build`). **However** it appears to be an **earlier/secondary scaffold** (React 18 vs root React 19; different dependency set). **[UNKNOWN]** whether it is actively maintained or a legacy artifact. The Super Admin work should **not** be based on it.

## 3.8 Complete app-view inventory (routing targets)

The hash-routing model exposes exactly these views (union `VALID_APP_VIEWS` in `src/App.tsx`), each mapped to a lazily-loaded component:

| View key | Component | Module group |
|---|---|---|
| `dashboard` | `Dashboard/DashboardView.tsx` | Dashboard |
| `pos` | `POS/BillingCounter.tsx` | POS |
| `sales` | `Sales/DailySalesTracker.tsx` | Sales |
| `inventory` | `Inventory/ProductList.tsx` | Inventory |
| `purchases` | `Purchases/PurchaseTracker.tsx` | Purchases |
| `damages` | `Damages/DamageTracker.tsx` | Damages |
| `udhar` | `UdharKhata/KhataBook.tsx` | Khata |
| `expenses` | `Expenses/ExpenseTracker.tsx` | Expenses |
| `analytics` | `Analytics/ProfitReport.tsx` | Reports |
| `billing` | `Subscription/BillingSubscriptionView.tsx` | Subscription |
| `reorder` | `Inventory/ReorderNeedsView.tsx` | Inventory |
| `expiry` | `Expiry/ExpiryDashboard.tsx` | Expiry |
| `returns` | `Returns/ReturnsTracker.tsx` | Returns |
| `settings` | `Settings/SettingsPage.tsx` | Settings |
| `support` | `Common/*` support surface | Support |
| `image-health` | `Admin/ImageHealthView.tsx` | Admin |
| `supplier-pdf-import` | `SupplierImport/SupplierPdfImportView.tsx` | Supplier import |
| `ecommerce-orders` | `Admin/EcommerceOrdersView.tsx` | Online orders |

> There is **no** `super_admin` view in this app. Super Admin navigation (`workspaceRouting.ts`) sends a `super_admin` role to an isolated area that is **out of scope inside this repository**; the actual UI is the separate `quicker-control` app.

---

# 4. FULL DATABASE SCHEMA REFERENCE

> **Evidence basis & honesty note.** Everything in this section is derived by reading the SQL files in [`supabase/`](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/supabase). It describes **repository-defined schema**, not necessarily **deployed schema**. Per §15/§20, at least one phase (85) and Phases 98/99 are **statically verified but not confirmed executed** against live PostgreSQL. Some legacy tables evolved across many phases; where a column list varies by phase it is noted. No live database was queried.

## 4.1 Migration file inventory

- `01_…` … `99_…` sequential additive migrations, plus `*_rollback.sql` companions for the later phases, plus an edge function under `supabase/functions/`.
- Utility/non-sequential files: `complete_setup.sql` (one-shot master setup), `product_catalogue_import.sql` (catalogue staging), `all_new_fmcg_in_stock_master.sql`, `61_pilot_parle_staging.sql`, `63_phase63_part*`, brand-specific seeds under `supabase/brands/`.
- **Phase 98** = `98_phase98_multi_business_onboarding.sql` (+ rollback).
- **Phase 99** = `99_phase99_retail_v1_scope_catalogue_and_routing.sql` (+ rollback).
- ⚠️ `phase29_delete_milk_test_dummy.sql` references table names that do not match the current schema (`stock_batches`/`sales_items` vs the real `batches`/`sale_items`) — **would fail if executed**; treat as a stale artifact.

## 4.2 Extension dependencies

| Extension | Purpose |
|---|---|
| `uuid-ossp` | `uuid_generate_v4()` defaults |
| `pgcrypto` | SHA-256 hashing (invitation tokens, passcodes) |
| `pg_trgm` | Trigram `gin` indexes for product search |

## 4.3 Tables by functional area

> Columns below are the **business-significant** ones; `created_at`/`updated_at` exist on almost all tables (auto-managed by `trg_*_updated_at` triggers) and are omitted unless load-bearing. Types are as declared in source.

### A. Auth, profiles, audit

| Table | Purpose / key columns | Isolation |
|---|---|---|
| `auth.users` (Supabase-managed) | Authentication identities | RLS by Supabase |
| `public.profiles` | Extended profile. `id` UUID PK, `auth_user_id` FK→`auth.users`, `email` UNIQUE, `full_name`, `phone`, `phone_country_code`, `role` (CHECK includes `Owner,Admin,Manager,Cashier,super_admin,store_admin,store_manager,inventory_staff,packer,delivery_boy,customer`), `admin_slot`, `default_redirect_view`, `is_active`, `store_id` FK→`stores`, `active_store_id` FK→`stores`, `active_branch_id` FK→`business_branches`, `is_store_owner`, `username`, `worker_code`, `custom_permissions` (JSONB), `master_passcode_hash`, `master_passcode_length`, `master_lock_enabled`, `master_unlock_method`, `master_passcode_configured_at`, `terms_accepted_at`, `terms_version`, `last_workspace_switched_at`, `onboarding_dismissed_checklist_for` | RLS on; privileged columns guarded by `trg_guard_profile_privileged_columns` |
| `public.admin_audit_logs` | Legacy owner-facing activity log: `store_id`, `admin_name`, `admin_email`, `admin_role`, `admin_slot`, `counter_name`, `action_type`, `title`, `details`, `amount`, `reference_id`, `reference_table` | Store-scoped |
| `public.audit_logs` | Platform audit trail written by the backend (e.g. `STORE_CONTROL_UPDATED`): `store_id`, `actor_id`, `actor_role`, `action`, `entity_type`, `entity_id`, `old_data`, `new_data` | Super Admin read |
| `public.offline_sync_logs` | Offline sync diagnostics | Store-scoped |
| `public.app_notifications` | In-app notifications | User-scoped |
| `public.notification_preferences` | Per-user channel prefs | User-scoped |

### B. Stores, multi-business onboarding (Phase 98)

| Table | Purpose / key columns | Isolation |
|---|---|---|
| `public.stores` | Tenant root. `id` UUID PK, `code` UNIQUE, `name`, `phone`, `email`, `address`, `city`, `state`, `pincode`, `latitude`, `longitude`, `is_open`, `delivery_eta`, `service_radius_km`, `min_order_amount`, `delivery_fee`, `free_delivery_above`, `is_active`, `owner_id`, `owner_auth_user_id`, `gst_number`, `logo_url`, `business_category`, `currency`, `timezone`, `tagline`, `fssai_number`, `upi_id`, `bill_footer_note`, `invoice_prefix`, `legal_name`, `business_type_code`, `custom_business_type`, `ownership_type`, `operating_model`, `country`, `district`, `address_line_2`, `landmark`, `tax_registered`, `registered_business_name`, `tax_pricing_mode`, `status` CHECK(`active`/`suspended`/`onboarding`/`archived`), `suspension_reason`, `structure_type` CHECK(`single_shop`/`multiple_branches`/`multiple_warehouses`), `onboarding_completed`, `idempotency_key` | Tenant root |
| `public.business_types` | Reference presets (25 Retail V1 rows). `code` PK, `name`, `group_key`, `group_label`, `description`, `support_level`, `support_note`, `suggested_categories` JSONB, `suggested_inventory_modules` JSONB, `suggested_business_modules` JSONB, `is_custom`, `is_active`, `sort_order` | Public read |
| `public.business_branches` | `id` PK, `store_id` FK→`stores` ON DELETE CASCADE, `branch_code`, `name`, `branch_type` CHECK(`main`/`branch`/`warehouse`/`dark_store`), `phone`, `email`, `address`, `address_line_2`, `landmark`, `city`, `district`, `state`, `pincode`, `country`, `is_default`, `is_active` | Membership |
| `public.business_counters` | `store_id` FK CASCADE, `branch_id` FK CASCADE, `counter_code`, `name`, `is_active` | Membership |
| `public.business_memberships` | `auth_user_id`, `profile_id` FK SET NULL, `store_id` FK CASCADE, `default_branch_id` FK SET NULL, `role` CHECK, `is_primary_owner`, `permissions` JSONB (`pos,inventory_view,inventory_edit,online_orders,khata,expenses,reports`), `status` CHECK, `joined_at`, `last_accessed_at`, `invited_by`. **UNIQUE(`auth_user_id`,`store_id`)** | Membership |
| `public.business_categories` | Per-store chosen categories: `store_id` FK CASCADE, `category_key`, `name`, `parent_key`, `is_custom`, `is_archived`, `sort_order` | Membership |
| `public.business_settings` | Per-store JSONB config. `store_id` PK FK CASCADE, `primary_business_type`, `custom_business_type`, `ownership_type`, `operating_model`, `inventory_modules` JSONB, `business_modules` JSONB, `billing_preferences` JSONB, `regional_settings` JSONB, `tax_settings` JSONB, `updated_by` | Membership |
| `public.business_invitations` | `store_id` FK CASCADE, `branch_id` FK SET NULL, `email`, `role`, `permissions` JSONB, `token_hash` (SHA-256 only, UNIQUE), `status` CHECK, `invited_by`, `accepted_by`, `expires_at`, `accepted_at` | Inviter+invitee |
| `public.onboarding_drafts` | Wizard drafts: `auth_user_id`, `current_step` CHECK(1..7), `completed_steps` int[], `payload` JSONB, `idempotency_key`, `status` CHECK, `created_store_id`, `last_saved_at` | Owner-self |
| `public.store_workers` | Worker directory mirror: `store_id`, `auth_user_id`, `profile_id`, `worker_code`, `username`, `full_name`, `login_email`, `role`, `permissions`, `is_active`, `master_passcode_hash`, `master_passcode_length`, `must_change_password`, `created_by_owner_id` | Store owner |

### C. Global catalogue & routing (Phase 99)

| Table | Purpose / key columns | Isolation |
|---|---|---|
| `public.indian_states` | Reference: `code` PK, `name`, `region_type` CHECK(`state`/`union_territory`), `sort_order`, `is_active`. Seeded with 28 states + 8 UTs | Public read |
| `public.catalogue_categories` | Centralized category registry: `key` PK, `parent_key` self-FK, `level` CHECK(1..3), `group_key`, `group_label`, `name_en`, `name_hi`, `name_mr`, `default_inventory_modules` JSONB, `is_custom`, `is_active`, `sort_order` | Public read |
| `public.catalogue_products` | Global product master: `id` PK, `product_name` VARCHAR(255), `product_name_en` VARCHAR(255), `product_name_hi`, `product_name_mr`, `brand` VARCHAR(150), `manufacturer`, `parent_category_id`, `subcategory_id`, `barcode`, `gtin`, `barcode_type`, `package_quantity`, `package_unit`, `net_weight`, `net_volume`, `image_url`, `product_description`, `hsn_code`, `applicable_tax_metadata` JSONB, `country_of_origin`, `source_url`, `data_source`, `data_license`, `image_license`, `verification_status` CHECK, `is_internal_barcode`, `normalized_name`, `created_by` | Authenticated read; moderated write |
| `public.catalogue_product_barcodes` | Many barcodes per product: `catalogue_product_id` FK CASCADE, `barcode` **UNIQUE**, `gtin`, `barcode_type`, `is_primary`, `source`, `verification_status`, `is_active` | Authenticated read |
| `public.catalogue_moderation_queue` | `submitted_by`, `store_id`, `catalogue_product_id`, `submission_type` CHECK(`create`/`update`/`barcode`), `payload` JSONB, `status` | Submitter + moderator |
| `public.business_database_assignments` | Routing/shard table: `store_id` PK FK, `registered_state`, `state_code`, `city`, `assigned_database_id` DEFAULT `'primary'`, `assigned_shard_id` DEFAULT `'shard-0'`, `database_provider`, `assignment_status` CHECK, `is_primary`, `metadata` JSONB | Member read / Super Admin write |
| `public.products` | Per-business inventory (see §D) — Phase 99 adds `catalogue_product_id` FK→`catalogue_products` ON DELETE SET NULL | Store-scoped |

### D. Inventory, catalogue, stock

| Table | Purpose / key columns |
|---|---|
| `public.products` | Per-store sellable items. `id`, `store_id`, `name`, `category_id`, `unit_id`, `brand_id`, `purchase_price`, `selling_price`, `stock_quantity`, `min_stock_alert`, `barcode`, `is_active`, `shelf_location`, `bin_code`, `is_ecommerce_active`, `ecommerce_mrp`, `max_order_quantity`, `pack_size`, `description`, `barcode_raw`, `manufacturer`, `subcategory`, `flavour`, `variant`, `net_weight_value`, `net_weight_unit`, `pack_type`, `parent_barcode`, `search_keywords`, `image_source_url`, `barcode_verification_status`, `barcode_source_url`, `barcode_evidence`, `manufacturer_source_url`, `verification_status`, `data_batch_id`, **`catalogue_product_id`** (Phase 99) |
| `public.product_barcodes` | Product↔barcode mapping (synced by `trg_sync_product_to_barcodes`) |
| `public.categories` | Per-store (legacy) categories with `marathi_name`/`hindi_name` |
| `public.brands` | Brand directory |
| `public.units` | Units of measure (`name`, `short_code`) |
| `public.batches` | FEFO lots: mfg/expiry date, remaining qty, cost per lot, `status` (`ACTIVE`…) |
| `public.stock_movements` | Stock change audit log |
| `public.stock_reservations` | E-commerce order stock locks |
| `public.catalog_import_logs` | Import audit trail |
| `public.catalogue_import_staging` | Dry-run staging for catalogue import |

### E. Sales, POS, purchases, khata, expenses, returns

| Table | Purpose / key columns |
|---|---|
| `public.sales` | POS transactions: `store_id`, `invoice_no`, `total_amount`, `net_amount`, `discount`, `payment_mode`, `status` (`COMPLETED`…), `sale_date` |
| `public.sale_items` | Line items: `sale_id`, `product_id`, `quantity`, `total_price` |
| `public.sale_batch_allocations` | FEFO batch allocation per sale line |
| `public.product_returns` | Customer returns |
| `public.supplier_returns` | Returns to supplier |
| `public.damage_records` | Spoilage/damage write-offs |
| `public.suppliers` | Vendor directory (`name`, `contact_person`, `phone`, `email`, `address`, `gst_number`) |
| `public.purchases` | Purchase invoices |
| `public.udhar_customers` | Credit customers: `total_credit`, `total_paid`, `current_balance` |
| `public.udhar_transactions` | Ledger entries (`amount`, `type`) |
| `public.expenses` | Business expenses |

### F. E-commerce (quick-commerce)

| Table | Purpose |
|---|---|
| `public.customer_addresses` | Customer delivery addresses (`recipient_name`, `phone`, `address_line1`, `city`, `state`, `pincode`, `latitude`, `longitude`, `is_default`) |
| `public.ecommerce_orders` | Online orders: `order_no`, `store_id`, `customer_id`, `customer_name`, `customer_phone`, `order_status`, `payment_method`, `total_amount`, `delivery_partner_name` |
| `public.ecommerce_order_items` | Order line items |
| `public.ecommerce_order_item_allocations` | FEFO batch allocation for order lines |
| `public.ecommerce_order_status_history` | Order lifecycle log |
| `public.delivery_zones` | Serviceable pincodes (`pincode`, `zone_name`, `delivery_fee`, `min_order_amount`, `estimated_mins`, `is_serviceable`) |
| `public.riders` | Delivery rider directory (`is_active`, `is_verified`, `duty_status`, `store_id`) |
| `public.rider_location_logs` | GPS breadcrumbs |
| `public.rider_cod_settlements` | COD settlement records (`order_ids`, `total_cash_collected`, `settled_amount`, `settled_by`, `settlement_status`) |

### G. SaaS subscriptions (Phase 93)

| Table | Purpose |
|---|---|
| `public.plans` | Plan catalogue (`free`/`pro`/`business`) |
| `public.subscriptions` | Active subscription per store |
| `public.subscription_payments` | Payment transactions + verification state |

### H. Marketing / misc

`public.promotional_banners` (Phase 83), `public.coupons`, `public.coupon_redemptions`, `public.store_settings` (legacy), `public.categories` (legacy per-store).

## 4.4 Functions / RPCs

**Phase 98 (onboarding):** `fn_get_my_workspaces()` → JSONB; `fn_switch_active_workspace(p_store_id UUID, p_branch_id UUID)` → JSONB; `fn_save_onboarding_draft(p_current_step INT, p_completed_steps INT[], p_payload JSONB, p_draft_id UUID, p_idempotency_key TEXT)` → JSONB; `fn_create_business_workspace(p_payload JSONB, p_plan_id TEXT, p_draft_id UUID)` → JSONB (atomic); `fn_create_business_invitation(...)` → JSONB; `fn_accept_business_invitation(p_token TEXT)` → JSONB; `fn_change_business_type(p_store_id UUID, p_new_type_code TEXT, p_custom_type_name TEXT)` → JSONB; helpers `has_business_membership(p_store_id UUID)` → BOOLEAN, `is_business_owner_member(p_store_id UUID)` → BOOLEAN.

**Phase 99 (catalogue/routing):** `fn_validate_gtin(p_code TEXT)` → BOOLEAN (IMMUTABLE, GTIN/EAN/UPC check-digit); `fn_normalize_barcode(p_barcode TEXT)` → TEXT (IMMUTABLE); `fn_lookup_product_by_barcode(p_barcode TEXT, p_store_id UUID DEFAULT NULL)` → JSONB (global+local lookup); `fn_submit_catalogue_product(p_payload JSONB, p_store_id UUID, p_source VARCHAR)` → JSONB; `fn_get_business_database_assignment(p_store_id UUID)` → JSONB.

**Core helpers & domain RPCs (pre-98):** `is_super_admin()`, `current_user_store_id()`, `is_store_owner(p_store_id)`, `is_store_operator()`, `trg_fn_assign_store_id()`, `fn_owner_create_worker()` / `fn_owner_delete_worker()` / `fn_owner_revoke_worker()` / `fn_owner_update_worker_credentials()`, `fn_get_my_subscription()`, `fn_activate_free_subscription()`, `fn_change_subscription_plan()`, `fn_cancel_subscription()`, `fn_verify_subscription_payment()`, `fn_inward_stock_batch()`, `fn_fefo_deduct_and_allocate()`, `fn_complete_sale_atomic()`, `fn_search_product_by_barcode()`, `fn_barcode_stock_in()`, `fn_create_ecommerce_order_atomic()`, `fn_cancel_ecommerce_order_atomic()`, `fn_transition_ecommerce_order_status()`.

> **Security note for the new agent:** any `SECURITY DEFINER` function must pin `search_path` and `REVOKE … FROM PUBLIC`. This pattern is used by the Phase 99 helpers; the same discipline is mandatory for every new Super-Admin RPC (§13, §15).

## 4.5 Triggers

`on_auth_user_created` (→ profile provisioning), `trg_guard_profile_privileged_columns` (blocks client tampering with `profiles.store_id`/`role`/`is_store_owner`), `trg_sale_audit_log` + `trg_sale_update_audit_log`, `trg_sync_product_to_barcodes`, `trg_assign_store_id_*` (auto-scope inserts to `current_user_store_id()`), `trg_*_updated_at` (per-table), `trg_purge_expired_audit_logs`.

## 4.6 Views

Inventory: `v_inventory_valuation`, `v_product_stock`, `v_expiring_batches_alert`, `v_batch_expiry_status`.
Sales/analytics: `v_daily_sales_summary`, `v_sales_customer_demographics`, `v_daily_gender_revenue`, `v_sales_kpi_by_demographics`, `v_daily_sales_and_returns_ledger`, `v_customer_returns_summary`, `v_daily_returns_ledger`.
Admin: `v_owner_admin_counter_summary`, `v_owner_recent_admin_activities`, `v_owner_admin_inventory_changes`, `v_owner_admin_counter_sales_details`, `v_auth_profiles_status`.

## 4.7 RLS posture

- **Phase 90 dropped the legacy permissive `USING (true)` policies** and replaced them with strict `store_id`-scoped policies across the ERP tables.
- Phase 98/99 tables: `business_types`, `indian_states`, `catalogue_categories` → public read; membership-required read/write on `business_branches/counters/categories/settings/memberships`; `catalogue_products`/`catalogue_product_barcodes` → authenticated read + moderated write; `catalogue_moderation_queue` → submitter sees own, moderator sees all; `business_database_assignments` → member read, **Super Admin write only**.
- Security helpers used inside policies: `current_user_store_id()`, `is_store_owner()`, `has_business_membership()`, `is_super_admin()`.

## 4.8 Storage, Realtime

- **Storage bucket:** `product-images` — public read, 5 MB limit, `webp/jpeg/png`; owner/admin write (RLS).
- **Realtime:** Supabase `supabase_realtime` publication with `REPLICA IDENTITY FULL` on core ERP tables (`products`, `batches`, `sales`, `profiles`, `stores`, `ecommerce_orders`, …) for cross-device live sync.

## 4.9 Migration execution order (dependency chain)

`01–17` (core + auth + base ERP) → `22–28` (analytics/returns/ledger) → `55–58` (barcodes/images/registration) → `78` (ecommerce orders + reservations) → `85` (quick-commerce ecosystem) → `87` (store scoping + workers) → `88` (branding/bill identity) → `89` (full isolation for new users) → `90` (drop legacy policies, strict isolation) → `93` (SaaS subscriptions) → **`98`** (multi-business onboarding) → **`99`** (Retail V1 catalogue + routing).

## 4.10 Schema dependencies & deployment caveats

- Phase 99 requires Phase 98 (`public.business_types`) **and** Phase 55 (`public.products.catalogue_product_id` target). Phase 99 is a single `BEGIN … COMMIT` transaction and is idempotent; a failed run rolls back fully.
- **Deployment unconfirmed:** Phase 85, 98 and 99 are statically verified but not proven executed on the live project. `business_database_assignments` is shard-ready but currently every store maps to `primary`/`shard-0`.
- Never assume a migration ran. The new Super Admin app must treat "table exists" as a runtime capability probe, not a build-time assumption.

---

# 5. API ENDPOINT REFERENCE

**Base path:** `/api/v1` (the Express app mounts all routers here). Health: `GET /health` and `GET /api/health` → `{ status, platform:'Quiker', service:'quicker-backend', active_store, timestamp, uptime, environment }`.

**Standard envelopes** (from `server/src/utils/apiResponse.ts`):
- Success: `{ "success": true, "message"?: string, "data"?: T }`
- Error: `{ "success": false, "error": { "code": string, "message": string, "details"?: unknown } }`

**Global controls:** Helmet; CORS allowlist (`CLIENT_URL`, `APP_URL`, `CUSTOMER_APP_URL`, `RIDER_APP_URL`, **`SUPER_ADMIN_APP_URL`**, `CORS_ORIGINS`, `capacitor://localhost`, `https://localhost`, `*.vercel.app`, localhost 5173–5176 in non-prod); rate limit **200 req/15 min** on `/api/`; JSON body 10 MB.

**Auth model:** `authMiddleware` (Bearer JWT → `supabaseClient.auth.getUser` → `profiles` lookup; suspended accounts get `ACCOUNT_SUSPENDED` 403). `requireRole(...)` expands `ROLE_IMPLICATIONS` (e.g. `super_admin` implies all store roles; `owner` implies admin/store_admin/store_manager/manager/inventory_staff/cashier/packer). `validateBody`/`validateQuery` return `VALIDATION_ERROR` with `details:[{field,message}]`.

## 5.1 Existing endpoints (verified from source)

### Auth — `/api/v1/auth`
| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/auth/login` | `authLimiter` (25/15m) | `loginSchema{email,password}` |
| POST | `/auth/signup` | `authLimiter` | `publicSignupSchema` |
| POST | `/auth/register` | `authMiddleware` + `requireRole(super_admin,owner,admin,store_admin)` | `registerSchema` |
| POST | `/auth/forgot-password` | `authLimiter` | `forgotPasswordSchema` |
| GET | `/auth/me` | `authMiddleware` | current profile |
| POST | `/auth/logout` | `authMiddleware` | — |

### Products / Categories / Brands / Units / Suppliers
| Method | Path | Auth |
|---|---|---|
| GET | `/products`, `/products/:id`, `/products/lookup-official-image` | auth (+role) |
| POST/PUT/DELETE | `/products`, `/products/:id` | `admin,owner,manager` (delete: `admin,owner`) |
| GET | `/categories`, `/categories/:id` | auth |
| POST/PUT/DELETE | `/categories`, `/categories/:id` | `admin,owner,manager` (delete: `admin,owner`) |
| GET | `/brands`, `/brands/:id` | auth |
| POST/PUT/DELETE | `/brands`, `/brands/:id` | `admin,owner,manager` (delete: `admin,owner`) |
| GET | `/units`, `/units/:id` | auth |
| POST/PUT/DELETE | `/units`, `/units/:id` | `admin,owner,manager` (delete: `admin,owner`) |
| GET | `/suppliers`, `/suppliers/:id` | `admin,owner,manager` |
| POST/PUT/DELETE | `/suppliers`, `/suppliers/:id` | `admin,owner,manager` (delete: `admin,owner`) |

Schemas: `createProductSchema` (name 2–150, category_id/unit_id UUID, prices, `gst_percent` 0–28, `min_stock`, `max_stock`, `image_url`), `productQuerySchema` (`search`, `category_id`, `brand_id`, `low_stock`, `is_active`, `page`≥1, `limit`≤100 default 50). `createCategorySchema` (`name`, `description`, `image_url`, `marathi_name`, `hindi_name`). `createBrandSchema` (`name`). `createUnitSchema` (`name`,`short_code`). `createSupplierSchema` (`name`,`contact_person`,`phone`,`email`,`address`,`gst_number` GSTIN regex).

### Stock
| Method | Path | Auth |
|---|---|---|
| GET | `/stock/overview` | `admin,owner,manager,cashier` |
| GET | `/stock/expiry` | `admin,owner,manager,cashier` |

### AI (mock)
| Method | Path | Notes |
|---|---|---|
| POST | `/ai/recognize-product` | inline mock vision handler, no auth |
| POST | `/ai/scan-invoice` | inline mock OCR handler, no auth |

### Ecommerce — public
`GET /ecommerce/products`, `/ecommerce/products/:id`, `/ecommerce/categories`, `/ecommerce/store-status`, `/ecommerce/delivery-zones`; `POST /ecommerce/auth/register`, `/ecommerce/auth/login`, `/ecommerce/cart/validate`.

### Ecommerce — customer (auth)
`GET /ecommerce/auth/me`, `/ecommerce/addresses`, `/ecommerce/addresses/:id`, `/ecommerce/orders`, `/ecommerce/orders/:id`; `POST /ecommerce/addresses`, `/ecommerce/orders`, `/ecommerce/orders/:id/cancel`; `PUT /ecommerce/addresses/:id`; `DELETE /ecommerce/addresses/:id`.

### Ecommerce — admin/ops (auth + role)
| Method | Path | Roles |
|---|---|---|
| GET | `/ecommerce/admin/orders` | +cashier,packer,delivery_boy |
| GET | `/ecommerce/admin/orders/:id/picking-list` | +cashier,packer |
| PATCH | `/ecommerce/admin/orders/:id/packing-progress` | +cashier,packer |
| PATCH | `/ecommerce/admin/orders/:id/status` | +cashier,packer,delivery_boy |
| POST | `/ecommerce/admin/orders/:id/assign-rider` | +cashier |
| GET | `/ecommerce/admin/riders` | +cashier |
| PUT | `/ecommerce/admin/delivery-zones` | admin,owner,manager |
| PATCH | `/ecommerce/admin/store-status` | admin,owner,manager |

Order schemas: `createOrderSchema` (`items[]`, `delivery_address`, `payment_method` COD/ONLINE_UPI/RAZORPAY, `idempotency_key` required), `updateOrderStatusSchema` (status enum incl. CANCELLED/REJECTED), `assignRiderSchema`, `upsertDeliveryZonesSchema`.

### Rider (auth + `delivery_boy`)
`GET /rider/profile`, `PATCH /rider/duty-status`, `GET /rider/orders`, `POST /rider/orders/:id/{accept,reject,pickup,location,complete-delivery,fail-delivery}`, `GET /rider/earnings`, `GET /rider/cod-balance`. Complete-delivery uses `otpVerificationLimiter` (15/5m), OTP schema `^\d{4,6}$`.

### Subscriptions (auth)
`GET /subscriptions/me`, `/subscriptions/invoices`, `/subscriptions/notification-preferences`; `POST /subscriptions/activate-free`, `/subscriptions/checkout`, `/subscriptions/verify-payment`, `/subscriptions/change-plan`, `/subscriptions/cancel`, `/subscriptions/notification-preferences`.

### Workspaces (auth)
`GET /workspaces`; `POST /workspaces`, `/workspaces/switch`, `/workspaces/invitations`, `/workspaces/invitations/accept` (`inviteLimiter` 30/15m); `PUT /workspaces/draft`; `PATCH /workspaces/:storeId/business-type`, `/workspaces/:storeId/settings`; `POST /workspaces/:storeId/branches`, `/workspaces/:storeId/categories`.

### Super Admin (auth + `super_admin`) — the 13 exclusive endpoints
| Method | Path | Purpose | Tables |
|---|---|---|---|
| GET | `/super-admin/stores` | list all stores | `stores` |
| PATCH | `/super-admin/stores/:id/status` | store control (open, ETA, radius, fee) + audit | `stores`, `audit_logs` |
| GET | `/super-admin/stores/:id/performance` | orders/revenue per store | `ecommerce_orders` |
| GET | `/super-admin/orders/live?status=` | live orders (≤100, newest) | `ecommerce_orders` |
| GET | `/super-admin/analytics/revenue` | POS + ecommerce revenue | `sales`, `ecommerce_orders` |
| GET | `/super-admin/analytics/inventory` | stock health | `v_product_stock` |
| GET | `/super-admin/riders` | list riders | `riders` |
| PATCH | `/super-admin/riders/:id/status` | rider active/verified/duty | `riders` |
| POST | `/super-admin/riders/:id/settle-cod` | record COD settlement (201) | `riders`, `rider_cod_settlements` |
| GET | `/super-admin/customers` | deduped customer summary (±200 orders) | `ecommerce_orders` |
| GET | `/super-admin/settings/global` | global store status | store-status service |
| PATCH | `/super-admin/settings/global` | update global store status | store-status service |
| GET | `/super-admin/audit-logs?limit=` | recent audit entries (≤200) | `audit_logs` |

Super-admin schemas: `updateStoreControlSchema`, `updateRiderAdminStatusSchema`, `settleRiderCodSchema` (`order_ids[]`,`settled_amount`,`notes`), `updateGlobalSettingsSchema`.

### 5.1.1 Exact request / response contracts — the 13 Super-Admin endpoints

> Derived verbatim from [`superAdminRoutes.ts`](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/routes/superAdminRoutes.ts), [`superAdminController.ts`](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/controllers/superAdminController.ts), [`superAdminService.ts`](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/services/superAdminService.ts), [`superAdminSchemas.ts`](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/schemas/superAdminSchemas.ts) and [`apiResponse.ts`](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/utils/apiResponse.ts).
>
> **Router-level guard (applies to every route below):** `router.use(authMiddleware, requireRole('super_admin'))` — a valid Bearer JWT whose `profiles.role` implies `super_admin` is mandatory; otherwise `authMiddleware` returns 401 `UNAUTHORIZED` or `requireRole` returns 403 `FORBIDDEN`. All responses are wrapped by `sendSuccess(res, data?, message?, statusCode=200)` → `{ success:true, message?, data? }`. `updateStoreStatus`/`getStoreStatus` return the shared **`StoreStatusInfo`** = `{ is_open: boolean, message: string, reopen_time: string, delivery_time: string, updated_at: string }`.

**1. `GET /api/v1/super-admin/stores` → list all stores**
- Request: none. Success `200`: `{ success:true, message:"Stores fetched successfully", data: Store[] }` where `Store` = a full `stores` row (`select('*')`, ordered `created_at` ASC). **Fallback** when Supabase is unconfigured/empty: `data` = a single hard-coded object `{ code:"QUICKER_MAIN", name:"Quicker Store", city:"India", pincode:"", is_open, delivery_eta, is_active:true }`.

**2. `PATCH /api/v1/super-admin/stores/:id/status` → store control + audit**
- Path: `id` (store UUID). Body `updateStoreControlSchema` (all fields optional, `.strict()` NOT set): `{ is_open?:boolean, is_active?:boolean, delivery_eta?:string(2..80), service_radius_km?:number(0.5..100), delivery_fee?:number(0..500), free_delivery_above?:number(0..10000) }`.
- Success `200`: `{ success:true, message:"Store control settings updated", data: Store }` (updated row). Side effects: if `is_open`/`delivery_eta` supplied, also calls `updateStoreStatus(...)`; inserts `audit_logs` `{ action:"STORE_CONTROL_UPDATED", entity_type:"stores", entity_id, actor_role:"super_admin", new_data:input }`.
- Errors: `400 VALIDATION_ERROR` (`details:[{field,message}]`); `401 UNAUTHORIZED`; `404 STORE_NOT_FOUND` ("Store not found or stores migration not applied yet").

**3. `GET /api/v1/super-admin/stores/:id/performance` → per-store analytics**
- Path: `id`. Request body: none. Success `200`: `{ success:true, message:"Store performance analytics fetched", data:{ store_id, total_orders, delivered_orders, active_orders, total_revenue } }`. ⚠️ Implementation samples the latest **500** `ecommerce_orders` rows **without** a `store_id` filter (see §5.2 #2); `active_orders` = count in `PLACED|CONFIRMED|PICKING|PACKING|PREPARING|READY_FOR_PICKUP|RIDER_ASSIGNED|OUT_FOR_DELIVERY`. When DB unavailable returns zeros.

**4. `GET /api/v1/super-admin/orders/live?status=` → live orders**
- Query: `status?` (string; the literal `"ALL"` is treated as no filter). Success `200`: `{ success:true, message:"Live orders overview fetched", data: LiveOrder[] }` = ≤**100** newest rows, `LiveOrder = { id, order_no, customer_name, order_status, payment_method, total_amount, delivery_partner_name, created_at }`. Error: `500 DATABASE_ERROR`. No pagination/date filters.

**5. `GET /api/v1/super-admin/analytics/revenue` → revenue**
- Request: none. Success `200`: `{ success:true, message:"Revenue analytics fetched", data:{ pos_revenue, ecommerce_revenue, combined_sample_revenue } }` (POS = Σ `sales.net_amount` where `status='COMPLETED'`; ecommerce = Σ `ecommerce_orders.total_amount` where `order_status='DELIVERED'`; both sampled at ≤500 rows; numbers rounded to 2dp).

**6. `GET /api/v1/super-admin/analytics/inventory` → stock health**
- Request: none. Success `200`: `{ success:true, message:"Inventory analytics fetched", data:{ total_products, low_stock_products, out_of_stock_products, estimated_stock_value } }` from `v_product_stock` (`stock_status='LOW'|'OUT_OF_STOCK'`; value = Σ `current_stock × purchase_price`). Error: `500 DATABASE_ERROR`.

**7. `GET /api/v1/super-admin/riders` → list riders**
- Request: none. Success `200`: `{ success:true, message:"Riders fetched", data: Rider[] }` = full `riders` rows ordered `created_at` DESC (empty array on error/DB-off).

**8. `PATCH /api/v1/super-admin/riders/:id/status` → rider status**
- Path: `id`. Body `updateRiderAdminStatusSchema` (all optional): `{ is_active?:boolean, is_verified?:boolean, duty_status?:'ONLINE'|'BUSY'|'OFFLINE' }`.
- Success `200`: `{ success:true, message:"Rider status updated", data: Rider }`. Errors: `400 VALIDATION_ERROR`; `503` "Database unavailable"; `404 NOT_FOUND` "Rider not found".

**9. `POST /api/v1/super-admin/riders/:id/settle-cod` → record COD settlement**
- Path: `id` (rider UUID). Body `settleRiderCodSchema`: `{ order_ids: string[](uuid, min 1), settled_amount: number(≥0), notes?: string(max 300) }`.
- Success **`201`**: `{ success:true, message:"Rider COD cash settlement recorded", data: Settlement }` where the inserted `rider_cod_settlements` row = `{ rider_id, store_id (from rider), order_ids, total_cash_collected = settled_amount, settled_amount, settled_by = actorId, settlement_status:"SETTLED", notes, settled_at }`.
- Errors: `400 VALIDATION_ERROR`; `401 UNAUTHORIZED`; `404 NOT_FOUND` (rider); `500 DATABASE_ERROR`. ⚠️ No idempotency key today (see §5.2 #4).

**10. `GET /api/v1/super-admin/customers` → deduped customer summary**
- Request: none. Success `200`: `{ success:true, message:"Customers summary fetched", data: CustomerSummary[] }` = `{ customer_name, customer_phone, order_count, total_spend }` deduped by `customer_phone || customer_id || customer_name` over the latest **200** `ecommerce_orders` rows only (no full directory/pagination). Error: `500 DATABASE_ERROR`.

**11. `GET /api/v1/super-admin/settings/global` → global store status**
- Request: none. Success `200`: `{ success:true, message:"Global settings fetched", data:{ store_status: StoreStatusInfo } }` (`getStoreStatus()` reads the Owner `profiles.default_redirect_view` tag + `ecommerce_delivery_time`).

**12. `PATCH /api/v1/super-admin/settings/global` → update global store status**
- Body `updateGlobalSettingsSchema`: `{ is_open?:boolean, delivery_time?:string(2..80), message?:string(max 300), reopen_time?:string(max 50), free_delivery_threshold?:number(0..10000), default_delivery_fee?:number(0..500) }`.
- Success `200`: `{ success:true, message:"Global settings updated", data: StoreStatusInfo }`. Errors: `400 VALIDATION_ERROR`; `401 UNAUTHORIZED`.

**13. `GET /api/v1/super-admin/audit-logs?limit=` → recent audit entries**
- Query: `limit?` (number, default 100, clamped to `1..200`). Success `200`: `{ success:true, message:"Audit logs fetched", data: AuditLog[] }` = full `audit_logs` rows ordered `created_at` DESC (empty array on error/DB-off).

**Validation-error envelope for #2/#8/#9/#12** (`validateBody`): `{ success:false, error:{ code:"VALIDATION_ERROR", message:"...", details:[{ field, message }] } }` with HTTP `400`.

## 5.2 Known limitations of the existing endpoints (must not be over-claimed)

Per [`QUICKER_CONTROL_BACKEND_GAP_ANALYSIS.md`](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/quicker-control-handoff/QUICKER_CONTROL_BACKEND_GAP_ANALYSIS.md):
1. **CRITICAL:** admin order cancellation via `PATCH /ecommerce/admin/orders/:id/status` with `CANCELLED` does **not** restore FEFO batch allocations (only the customer `POST …/cancel` path calls `fn_cancel_ecommerce_order_atomic`).
2. Store-isolation gaps: `getStorePerformance`/`getLiveOrdersOverview` do not filter by `store_id` (safe only while a single store exists).
3. Unpaginated scans capped at 100/200/500 rows; no date filters or exact SQL aggregation.
4. Missing endpoints: settlements read, staff management, customer governance, rider onboarding, promotions/coupons, stock movements, notification inbox, filtered audit logs.

## 5.3 New endpoints recommended for Super Admin

See §13.1 for the full recommended surface; do **not** assume any of them exist today.

---

# 6. AUTHENTICATION AND AUTHORIZATION SPECIFICATION

## 6.1 Current lifecycle (verified from source)

- **Owner registration:** two paths — frontend `signUpWithEmail()` in [AuthContext.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/context/AuthContext.tsx) (self-serve signup, **gated OFF by default**, toggled only by an owner) and backend `POST /auth/signup` (`publicSignupSchema`, password ≥8 with confirm + `termsAccepted`).
- **Email/password login:** `POST /auth/login` or Supabase client `signInWithPassword`. **Password is the only credential type.** No OTP login, **no Google/OAuth** is implemented for the store app (**[NOT IMPLEMENTED]**).
- **Session management:** Supabase session persisted client-side; `supabase.auth.onAuthStateChange` drives `AuthContext`. Corrupt auth storage is sanitized via `sanitizeCorruptAuthStorage()`. Custom scoped storage keys `ydo_sec_v2_<uid>_*`.
- **Password reset:** `POST /auth/forgot-password` issues a Supabase recovery email.
- **Worker login:** owner-created worker accounts (`store_workers`, `fn_owner_create_worker`), login via username/worker-code + password; permissions override via `custom_permissions` JSONB; `DEFAULT_PERMISSIONS_BY_ROLE` in [workerService.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/services/workerService.ts).
- **RBAC (frontend):** `canAccessView()` in [permissions.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/lib/permissions.ts); worker permission keys `pos, inventory_view, inventory_edit, online_orders, khata, expenses, reports`; owner-only views `settings, support, image-health, billing`.
- **RBAC (backend):** `authMiddleware` + `requireRole` with `ROLE_IMPLICATIONS` hierarchy (§5).
- **Account status:** `profiles.is_active` / `stores.status` (`active`/`suspended`/`onboarding`/`archived`); suspended → `ACCOUNT_SUSPENDED` (403).
- **Business membership & branch permissions:** `business_memberships` (role + permissions JSONB + `default_branch_id`), `business_branches`.
- **Multi-business ownership:** one auth user ↔ many `business_memberships` rows; `profiles.active_store_id` / `active_branch_id` track the active context; switching via `fn_switch_active_workspace`.

## 6.2 Role model — platform vs tenant

| Layer | Roles |
|---|---|
| **Platform** | `super_admin` (Platform Super Admin), plus recommended new: Platform Administrator, Support Administrator, Catalogue Moderator, Finance Administrator, Security Auditor |
| **Tenant** | `owner` (Business Owner), `store_admin` / `store_manager` / `manager` (Store Manager), `cashier` (Cashier), `inventory_staff`, `packer`, `delivery_boy` (Worker) |

**Hard rule (enforced today and required in the new app):** a tenant `owner` must **never** receive `super_admin`. `ROLE_IMPLICATIONS` intentionally makes `super_admin` imply tenant roles (one-way); the reverse must never be granted. The new app must validate this **server-side**, not only in the UI.

## 6.3 Recommended platform Super-Admin auth [RECOMMENDATION]

1. Keep **Supabase Auth** as the identity provider (single source of truth); do not fork users.
2. A platform admin is a row in `profiles` with `role='super_admin'` **and** a new `platform_admin_scopes` JSONB / companion table defining which of {users, businesses, catalogue, finance, security} they may touch.
3. **MFA required** for all platform roles (Supabase TOTP factor); step-up re-auth for destructive actions.
4. **Server-side authorization only** — the frontend `ProtectedRoute` is defense-in-depth, never the gate.
5. **Never** ship the service-role key to any frontend. The `quicker-control` app talks only to the shared backend (`/api/v1/super-admin/*`) and, at most, read-only Supabase with the **anon** key under RLS.
6. **Full audit logging** for every administrative mutation (actor, scope, before/after, reason, IP/UA) into `audit_logs` (§15).

---

# 7. MULTI-TENANT ARCHITECTURE

## 7.1 Current model (verified)

- **Tenant root = `stores`** (one business). Branches = `business_branches`. Counters = `business_counters`.
- **Members = `business_memberships`** (UNIQUE(`auth_user_id`,`store_id`), role + JSONB permissions + default branch).
- **Isolation = `store_id`** on every business table, enforced by RLS (`current_user_store_id()`, `has_business_membership()`) after Phase 90, plus `trg_assign_store_id_*` auto-stamping.
- **Multi-business per owner:** yes — one user may own/member many stores; switching validated server-side.
- **Independent branding/invoices:** `stores.logo_url`, `invoice_prefix`, `bill_footer_note`, `legal_name`, `tax_*`, `regional_settings`.
- **Business type modification:** `fn_change_business_type` (with guardrails; see §8.5).
- **Employee permissions:** `business_memberships.permissions` / `store_workers.permissions`.

## 7.2 Tenant lifecycle for Super Admin [RECOMMENDATION]

Onboarding → activation → suspension → restoration → ownership transfer → export → controlled deletion. Every sensitive step requires: **approval**, **recorded reason**, **immutable audit log**, and (for deletion/transfer) a **two-person rule** or re-auth. Deletion must be **soft** (`status='archived'` + `archived_at`) with an export-before-delete step; hard deletion only by a separate, logged maintenance job.

---

# 8. BUSINESS TYPES AND CATEGORIES

Source of truth: [`src/config/businessCatalog.ts`](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/config/businessCatalog.ts) (frontend) and Phase 98/99 SQL (database). Below is the **exact** extracted configuration.

## 8.1 Business type groups (5)

| `group_key` | `group_label` |
|---|---|
| `retail_grocery` | Grocery and Daily Needs |
| `retail_fmcg` | FMCG and Beverages |
| `retail_specialty` | Specialty Retail |
| `retail_online` | Online and Dark Store |
| `other` | Other Retail |

## 8.2 The 25 business presets (exact `code` → label)

**Grocery and Daily Needs:** `grocery_store` Grocery Store · `kirana_store` Kirana Store · `dairy_shop` Dairy Shop · `supermarket` Supermarket · `hypermarket` Hypermarket · `general_store` General Store · `convenience_store` Convenience Store · `packaged_food_store` Packaged Food Store · `provision_store` Provision Store.
**FMCG and Beverages:** `fmcg_store` FMCG Store · `packaged_snacks_store` Packaged Snacks Store · `confectionery_store` Chocolate and Confectionery Store · `beverages_store` Beverages Store · `fmcg_wholesale_store` FMCG Wholesale Store · `fmcg_distributor` FMCG Distributor.
**Specialty Retail:** `frozen_food_store` Frozen Food Store · `ice_cream_store` Ice Cream Store · `personal_care_store` Personal Care Store · `home_care_store` Home Care Store · `baby_care_store` Baby Care Store · `organic_food_store` Packaged Organic Food Store.
**Online and Dark Store:** `grocery_dark_store` Grocery Dark Store · `online_grocery_store` Online Grocery Store.
**Other Retail:** `mixed_retail` Mixed Retail Store · `custom` Other / Custom Retail Store.

Each preset also declares `suggested_categories[]` and `suggested_inventory_modules[]`/`suggested_business_modules[]` (e.g. `batch_tracking`, `expiry_tracking`, `fefo`, `barcode_scanner`, `volume_based_inventory`, `stock_transfers`, `online_orders`, `branch_management`, `wholesale_pricing`). These are the same values seeded into `business_types.suggested_*` JSONB columns in Phase 98/99.

## 8.3 Product category registry (12 primary)

| `key` | Name | Group | Subcategories (exact keys/labels) |
|---|---|---|---|
| `grocery_staples` | Grocery and Staples | Grocery and Staples | Packaged Rice, Packaged Wheat Flour, Atta, Maida, Besan, Suji, Packaged Dal, Packaged Pulses, Poha, Sabudana, Packaged Sugar, Packaged Salt, Edible Oil, Ghee, Packaged Spices, Masala Powder, Dry Fruits, Packaged Nuts, Packaged Seeds, Organic Staples, Instant Flour Mixes |
| `dairy` | Dairy Products | Dairy | Packaged Milk, Flavoured Milk, Curd, Yogurt, Buttermilk, Lassi, Paneer, Butter, Cheese, Cream, Milk Powder, Condensed Milk, Shrikhand, Dairy Desserts, Dairy Beverages, Packaged Ghee |
| `snacks_namkeen` | Snacks and Namkeen | Snacks | Potato Chips, Namkeen, Bhujia, Extruded Snacks, Popcorn, Biscuits, Cookies, Crackers, Packaged Khakhra, Packaged Papad, Roasted Snacks, Packaged Chivda, Packaged Traditional Snacks |
| `packaged_food` | Packaged and Ready-to-Eat Food | Packaged Food | Instant Noodles, Pasta, Macaroni, Instant Soup, Ready-to-Eat Meals, Ready-to-Cook Mixes, Breakfast Cereals, Oats, Muesli, Cornflakes, Packaged Bread, Packaged Cakes, Packaged Rusk, Jam, Honey, Peanut Butter, Pickles, Ketchup, Sauces, Mayonnaise, Vinegar, Canned Foods, Instant Breakfast Products, Packaged Bakery Products, Cooking Ingredients, Baking Ingredients |
| `confectionery` | Chocolates and Confectionery | Confectionery | Chocolates, Chocolate Bars, Candies, Toffees, Chewing Gum, Mints, Chocolate Spreads, Packaged Sweets, Packaged Energy Bars, Wafer Chocolates |
| `beverages` | Beverages | Beverages | Soft Drinks, Packaged Fruit Juices, Packaged Drinking Water, Soda, Energy Drinks, Sports Drinks, Packaged Tea, Instant Tea, Coffee Powder, Instant Coffee, Flavoured Drink Powder, Health Drink Powder, Packaged Coconut Water, Fruit Syrups, Fruit Concentrates |
| `frozen_food` | Frozen Food and Ice Cream | Frozen Food | Packaged Ice Cream, Ice Cream Tubs, Frozen Peas, Frozen Corn, Frozen Vegetables, Frozen French Fries, Frozen Nuggets, Frozen Paratha, Frozen Samosa, Frozen Momos, Other Packaged Frozen Foods |
| `personal_care` | Personal Care | Personal Care | Bath Soap, Handwash, Shampoo, Conditioner, Hair Oil, Toothpaste, Toothbrush, Mouthwash, Face Wash, Face Cream, Body Lotion, Talcum Powder, Deodorants, Shaving Cream, Razors, Sanitary Pads, Hair Colour, Personal Hygiene Products, Basic Cosmetics |
| `home_care` | Home Care and Cleaning | Home Care | Washing Powder, Detergent Liquid, Washing Soap, Fabric Conditioner, Dishwash Bars, Dishwash Liquid, Floor Cleaner, Toilet Cleaner, Glass Cleaner, Cleaning Brushes, Scrub Pads, Tissue Paper, Paper Napkins, Garbage Bags, Air Fresheners, Mosquito Repellents, Incense Sticks, Packaged Candles, Packaged Matchboxes, Household Cleaning Accessories |
| `baby_care` | Baby Care | Baby Care | Baby Diapers, Baby Wipes, Baby Soap, Baby Shampoo, Baby Oil, Packaged Baby Food, Baby Cereals, Infant Formula, Baby Lotion, Baby Hygiene Products |
| `retail_essentials` | Other Retail Essentials | Retail Essentials | Packaged Pet Food, Packaged Pet Treats, Aluminium Foil, Cling Film, Disposable Cups, Disposable Plates, Food Storage Bags, Packaged Kitchen Accessories, Branded Water Bottles, Branded Stationery, Packaged Batteries, Other Packaged Daily Essentials |
| `custom_category` | Custom Category | Other | (empty — user-defined) |

## 8.4 Indian states & union territories (36 total)

**States (28):** Andhra Pradesh, Arunachal Pradesh, Assam, Bihar, Chhattisgarh, Goa, Gujarat, Haryana, Himachal Pradesh, Jharkhand, Karnataka, Kerala, Madhya Pradesh, Maharashtra, Manipur, Meghalaya, Mizoram, Nagaland, Odisha, Punjab, Rajasthan, Sikkim, Tamil Nadu, Telangana, Tripura, Uttar Pradesh, Uttarakhand, West Bengal.
**Union Territories (8):** Andaman and Nicobar Islands, Chandigarh, Dadra and Nagar Haveli and Daman and Diu, Delhi, Jammu and Kashmir, Ladakh, Lakshadweep, Puducherry.

Seeded into `indian_states` (Phase 99) with `region_type` `state`/`union_territory`.

## 8.5 Translations & multi-language

- `catalogue_categories` stores `name_en`, `name_hi`, `name_mr`. The **frontend catalogue config additionally defines Hindi/Marathi labels** feeding the wizard.
- **Doc-vs-code contradiction:** the wizard states it supports en/hi/mr and `LanguageContext` defines `'hi'`/`'mr'`, but the **runtime pins the UI to `'en'`** (`dairy_language = 'en'`). Treat UI i18n as **[PARTIALLY IMPLEMENTED]**; the **data** (names in 3 languages) is present.

## 8.6 Onboarding defaults & category selection rules

- Wizard (`BusinessOnboardingWizard.tsx`): **7 steps** — (1) Business profile, (2) Business type, (3) Product categories, (4) Location & tax, (5) Inventory & billing, (6) Structure & counters, (7) Subscription plan. Auto-saves every ~900 ms via `fn_save_onboarding_draft`; business code format `QKR-[PREFIX]-[RANDOM]`; zero payment required.
- Category selection: min 1, max 120 (`selectedCategories`), each `{key,name,parentKey?,isCustom?}`; custom categories allowed.
- **Business-type change behavior:** `fn_change_business_type` applies the new preset's suggested categories/modules but must not destroy past sales/stock; it is fully audited.

## 8.7 Frontend ↔ database mismatch findings

| Item | Finding |
|---|---|
| Category primary count | Docs/§ mentions "11 presets + custom" in places vs **12** registry rows (`custom_category` is a real row). Reconcile: 11 selectable business categories + 1 custom bucket. |
| Subcategory count | Report variously says "90+"; exact count not individually enumerated in a single authoritative list — **verify at runtime** (§20 UNKNOWN). |
| Language | Data is trilingual; **UI is English-pinned** (§8.5). |
| States | 36 (28+8) consistent between frontend and Phase 99 seed. |

---

# 9. GLOBAL CATALOGUE ARCHITECTURE

## 9.1 Objects

- `catalogue_products` — global product master (shared across all businesses; **no** per-store price/stock).
- `catalogue_product_barcodes` — one-to-many barcodes per catalogue product (`barcode` UNIQUE).
- `catalogue_categories` — global category registry (en/hi/mr).
- `catalogue_moderation_queue` — submissions awaiting moderation (`submission_type` create/update/barcode).
- Per-business: `products` (Phase 99 adds `catalogue_product_id` FK), `product_barcodes`.
- Existing scale: **46,000+** catalogue/product records (§2.4).

## 9.2 Barcode / GTIN handling

- `fn_validate_gtin(code)` — check-digit validation for GTIN/EAN/UPC (IMMUTABLE).
- `fn_normalize_barcode(code)` — canonical form (trim/strip; used to match).
- Multiple barcodes per product supported via `catalogue_product_barcodes`; `is_primary` marks the canonical one.
- `fn_lookup_product_by_barcode(barcode, store_id?)` — resolves global + local.
- **Future enforcement (PENDING):** promote `fn_validate_gtin` into a DB `CHECK`/trigger so structurally-invalid GTINs cannot be stored. Not yet enforced.

## 9.3 Metadata, licensing, verification

- `catalogue_products` carries `manufacturer`, `country_of_origin`, `hsn_code`, `applicable_tax_metadata`, `source_url`, `data_source`, `data_license`, `image_license`, `verification_status`, `is_internal_barcode`, `normalized_name`.
- **Do NOT fabricate manufacturer barcodes, and do NOT assume public images are licensed for commercial redistribution.** `image_license`/`data_license` are first-class fields for exactly this reason.

## 9.4 Workflow (submission → moderation → approval)

1. A store submits via `fn_submit_catalogue_product(payload, store_id, source)` → row in `catalogue_moderation_queue` (`status` pending).
2. A **Catalogue Moderator** (new platform role) reviews duplicate/GTIN/image-license checks.
3. Approve → upsert into `catalogue_products` (+ barcodes) and set `verification_status`; reject → record reason.
4. Bulk CSV import/export and product-correction history are **PENDING** (recommended in §13).

## 9.5 Super Admin catalogue responsibilities

Super Admin manages the **shared** catalogue (names, brands, barcodes, categories, images, licensing, verification) **without** touching any store's `products.stock_quantity`, `selling_price` or `purchase_price`. Duplicate detection should key on normalized barcode + normalized name + brand.

---

# 10. DATABASE ROUTING ARCHITECTURE

## 10.1 Current state (verified)

- **Primary database:** the single Supabase PostgreSQL project (Auth + Storage + Realtime + RLS). **Auth DB = same project.**
- **Routing table:** `business_database_assignments` — `store_id` PK, `registered_state`, `state_code`, `city`, `assigned_database_id` (default `'primary'`), `assigned_shard_id` (default `'shard-0'`), `database_provider`, `assignment_status`, `is_primary`, `metadata`.
- **Resolver:** `fn_get_business_database_assignment(store_id)`.
- **State mapping:** `indian_states` (28+8) + `stores.state` → `state_code`; `business_database_assignments` records the mapping.
- **Today:** every store maps to `primary`/`shard-0` — shard-ready but single-DB.

## 10.2 Recommended Super-Admin database module [RECOMMENDATION]

Manage **authorized** Supabase projects via secure backend integrations: registry of connection **metadata** (never store passwords/service-role keys in browser or frontend code — the backend holds them in server-side secrets), availability, assigned businesses, storage size, DB size, API/auth/egress/realtime usage, migration status, backup status, free-tier quota warnings, and health checks. Use **a single database initially** and do **not** create multiple accounts to bypass provider limits.

---

# 11. SUPER ADMIN FUNCTIONAL REQUIREMENTS

> **Status legend** from §"HOW TO READ": IMPLEMENTED AND VERIFIED / IMPLEMENTED BUT NOT VERIFIED / PARTIALLY IMPLEMENTED / PLANNED / NOT IMPLEMENTED / UNKNOWN. **Backend support** column reflects the **existing** `/api/v1/super-admin/*` surface only.

## 11.1 Platform Overview
Total users, businesses, branches; active/suspended; daily/monthly signups; active users; growth; state-wise & category distribution; DB health; catalogue stats; app errors.
**Backend support:** PARTIAL — `GET /super-admin/stores`, `/analytics/revenue`, `/analytics/inventory` exist; the rest need new aggregates (§13). **Status:** PARTIALLY IMPLEMENTED.

## 11.2 User Management
Search/filter users; profile; verification; account status; associated businesses; role assignment; suspend/restore; session revocation; support history.
**Backend support:** NONE dedicated (`GET /super-admin/customers` is order-derived only). **Status:** NOT IMPLEMENTED (recommend `GET/PATCH /super-admin/staff`, `/customers/:id`).

## 11.3 Business Management
Business details, owner details, type, categories, branches, registration date, state/city, subscription status, assigned DB, lifecycle actions.
**Backend support:** PARTIAL (`GET /super-admin/stores`, `PATCH …/status`, `…/performance`). **Status:** PARTIALLY IMPLEMENTED.

## 11.4 Product Catalogue Management
Search, add/edit metadata, barcode validation, duplicates, image URL verification, brand/category management, bulk CSV, pending submissions, approve/reject, source/licensing, change history.
**Backend support:** NONE (catalogue RPCs exist at DB level but no super-admin REST). **Status:** PARTIALLY IMPLEMENTED (DB ready, API missing).

## 11.5 Subscription & Plan Management
Free + future paid plans, feature access, usage limits, trials, plan config, status, payment tracking.
**Backend support:** PARTIAL (subscription RPCs + `/subscriptions/*`, but store-scoped, not platform-admin). **Status:** PARTIALLY IMPLEMENTED. **Do not activate paid plans/payment automatically.**

## 11.6 Database Management
Registry, health, tenant routing, state mapping, quota monitoring, migration tracking, backup tracking, alerts.
**Backend support:** NONE. **Status:** PLANNED.

## 11.7 Application Management
App versions, min supported version, maintenance mode, feature flags, release announcements, Android APK metadata, Play Store config.
**Backend support:** NONE (version manifest is a static `public/version.json`). **Status:** PLANNED.

## 11.8 Support Management
Tickets, complaints, bug reports, assignment, status, history.
**Backend support:** NONE. **Status:** NOT IMPLEMENTED.

## 11.9 Security & Audit Management
Admin activity, auth events, permission changes, business status changes, catalogue moderation history, routing changes, alerts, tamper-resistant audit.
**Backend support:** PARTIAL (`GET /super-admin/audit-logs`; `audit_logs` written on store-control updates). **Status:** PARTIALLY IMPLEMENTED.

## 11.10 Platform Settings
Branding, languages, regions, business types, categories, registration settings, platform notifications, feature availability, system-wide config.
**Backend support:** PARTIAL (`GET/PATCH /super-admin/settings/global` = store status only). **Status:** PARTIALLY IMPLEMENTED.

---

# 12. RECOMMENDED TECHNICAL ARCHITECTURE [RECOMMENDATION]

- **Frontend:** React 19 + TypeScript + Vite (match the ecosystem), **TanStack Query** for server state, **TanStack Table** for grids, **Zustand** for local UI state, **React Hook Form + Zod** for forms, **Recharts** for charts, **Leaflet** for fleet map, Tailwind CSS v3 + shadcn/ui ("new-york"/slate, as in this repo).
- **Backend:** **reuse the existing Express `server/`** — add `/api/v1/super-admin/*` endpoints there. Do **not** create a second backend or a second database.
- **API gateway/admin API:** the shared Express API is the single administrative gateway; it holds the service-role key and enforces `requireRole('super_admin')` + scope checks server-side.
- **Auth:** Supabase Auth, MFA for platform roles (§6.3).
- **DB access:** backend uses `supabaseAdmin` (service role, server-only); frontend may read via Supabase anon key under RLS. **Never** service-role in frontend.
- **Directory structure (feature-based):** `src/features/{auth,dashboard,live-ops,orders,stores,riders,fleet-map,customers,catalogue,inventory,promotions,finance,settlements,staff,audit-logs,settings,health}`, each with `components/`, `hooks/`, `api/`, `types/`. Shared: `src/lib/` (api client, supabase, permissions), `src/components/ui/`.
- **Routing:** React Router (the new app may use real routing, unlike the store app's hash model).
- **API client:** a typed fetch wrapper emitting the existing envelopes; surface `X-Subscription-Source`/`X-Workspace-Source` headers for parity.
- **Error handling:** map `error.code` → UI states; toast + inline.
- **Validation:** Zod at every boundary (mirror backend schemas).
- **Accessibility:** WCAG 2.1 AA — focus traps in dialogs, aria labels, keyboard nav for tables.
- **Responsive:** sidebar→drawer on mobile, data tables→card lists.
- **Testing:** Vitest + Testing Library + Playwright.
- **Deployment:** static SPA on Vercel; `SUPER_ADMIN_APP_URL` added to Render CORS.
- **Free-first:** all the above are free/OSS for initial development; see §19 for tiers.

---

# 13. NEW API AND DATABASE REQUIREMENTS [RECOMMENDATION]

## 13.1 Recommended new endpoints (additive; do not change existing contracts)

```
GET    /super-admin/overview                     # platform KPI aggregate
GET    /super-admin/users?search=&status=&page=  # paginated user directory
GET    /super-admin/users/:id
PATCH  /super-admin/users/:id/status             # suspend/restore (reason required)
PATCH  /super-admin/users/:id/role               # guarded, never grants super_admin
GET    /super-admin/businesses?state=&type=&page=
GET    /super-admin/businesses/:id
PATCH  /super-admin/businesses/:id/status        # suspend/restore (reason + audit)
POST   /super-admin/businesses/:id/transfer-ownership
GET    /super-admin/businesses/:id/export
GET    /super-admin/branches
GET    /super-admin/catalogue/products?search=&brand=&gtin=&status=&page=
POST   /super-admin/catalogue/products
PUT    /super-admin/catalogue/products/:id
POST   /super-admin/catalogue/products/import    # bulk CSV
GET    /super-admin/catalogue/products/export
GET    /super-admin/catalogue/moderation?status=
PATCH  /super-admin/catalogue/moderation/:id     # approve/reject (reason + audit)
GET    /super-admin/catalogue/products/:id/history
GET    /super-admin/settlements
POST   /super-admin/settlements/:id/approve
POST   /super-admin/orders/:id/cancel            # MUST restore FEFO (fixes §5.2 #1)
GET    /super-admin/staff
PATCH  /super-admin/staff/:id/role
PATCH  /super-admin/staff/:id/status
GET    /super-admin/riders/:id
POST   /super-admin/riders                       # onboarding
GET    /super-admin/notifications
PATCH  /super-admin/notifications/:id/read
GET    /super-admin/audit-logs?action=&actor_id=&entity_type=&from=&to=&page=
GET    /super-admin/databases                    # routing registry + health
GET    /super-admin/plans
PUT    /super-admin/plans/:id
GET    /super-admin/app/versions
PUT    /super-admin/app/versions/:id             # maintenance mode, min version, flags
```

## 13.2 Recommended database additions (additive, idempotent, rollback-ready)

- `platform_admins` (or `profiles.platform_scope`) — platform role scopes.
- `platform_feature_flags`, `app_releases` (versions, min supported, maintenance mode).
- `support_tickets`, `support_ticket_events`.
- `catalogue_change_history` (append-only correction log).
- `settlement_approvals` (approval + idempotency).
- Aggregate **read-only views/materialized views** for dashboard KPIs (avoid scanning 46k+ rows per request).
- Index everything Super Admin filters on (`store_id`, `order_status`, `created_at`, `customer_phone`, `barcode`).

**Mandatory for every new RPC:** `SECURITY DEFINER` + pinned `search_path` + `REVOKE … FROM PUBLIC` + explicit membership/scope check.

---

# 14. USER INTERFACE SPECIFICATION [RECOMMENDATION]

- **Enterprise SaaS dashboard**, responsive desktop/tablet/mobile.
- **Layout:** collapsible left sidebar (**256 px expanded / 72 px collapsed** — per the handoff UI spec), sticky **56 px** top navbar with global command search (`Ctrl/⌘+K`).
- **Design tokens (from the handoff UI spec):** light surfaces `#F8FAFC` / `#FFFFFF`, dark sidebar `#0F172A`, primary accent `#059669` (emerald-600).
- **Repo design tokens (existing Store app):** font stack `Inter` / `Plus Jakarta Sans` / `Noto Sans Devanagari`; base 14 px; nav 57 px (mobile) / 65 px (desktop); the `dairy.*` emerald scale (`dairy.500 = #10b981`); four themes (`sunset` amber default, `emerald-light`, `emerald-dark`, `mono`, `crimson`).
- **Typography for tables:** monospace (JetBrains Mono) for order IDs and amounts.
- **Required components:** dashboard metric cards, data tables with pagination, advanced filters, accessible dialogs, loading skeletons, empty/error states, confirmation dialogs, action-history timeline, light/dark themes, consistent Quiker branding.
- **Do not copy a proprietary admin dashboard exactly.**

---

# 15. SECURITY AND PRIVACY REQUIREMENTS

**Privacy posture:** platform admins must **not** have unrestricted access to business customer records, invoices, financials or private inventory unless explicitly required and authorized.

Required controls: least privilege; RBAC (platform vs tenant, §6.2); sensitive-data masking (customer phone `•••••XXXX`; never expose `delivery_otp_hash` / `delivery_otp_encrypted`); full audit logging; MFA; session expiry; rate limiting (reuse the existing limiters + add super-admin-specific ones); CSRF protection (SPA + Bearer tokens → rely on `SameSite`/token model, document it); XSS prevention; SQL-injection prevention (parameterized/RPC only); tenant isolation (RLS + `store_id` filters — **fix §5.2 gaps**); secure secrets management (server-side only); account recovery; data export/deletion workflows; administrative action approval; retention policies; privacy-compliance review (Indian DPDP Act and, if serving abroad, GDPR).

**Hard prohibitions:** never expose the Supabase service-role key to any frontend; never store DB passwords or service-role keys in browser storage or frontend code; never place real customer or employee records in this document.

**Existing security foundation:** `helmet`, CORS allowlist, 200/15m global + per-route limiters, `requireRole`, `SECURITY DEFINER` RPCs with pinned `search_path`, master-passcode SHA-256 hashing with 5-attempt lockout, `trg_guard_profile_privileged_columns`.

---

# 16. DEVELOPMENT ROADMAP [RECOMMENDATION]

For each phase: **Deliverables · Dependencies · Acceptance criteria · Security requirements · Verification steps.**

- **Phase 0 — Ecosystem analysis.** Deliverable: this document + confirmed live-DB schema probe. Dep: none. Accept: every claim tagged with a status label. Security: read-only. Verify: run §17 probes.
- **Phase 1 — Project setup.** Deliverable: `quicker-control` repo (React 19 + TS + Vite + Tailwind + TanStack). Dep: Phase 0. Accept: builds + lints clean, `.env.example` with only anon-level vars. Security: no secrets committed. Verify: `tsc`, `oxlint`, `vite build`.
- **Phase 2 — Platform auth & authorization.** Deliverable: Supabase Auth + MFA + `ProtectedRoute` + server-side scope enforcement. Dep: Phase 1. Accept: tenant owner cannot reach any `/super-admin/*`. Security: MFA, least privilege, audit on login. Verify: authz tests for every role.
- **Phase 3 — Admin backend APIs.** Deliverable: §13.1 endpoints in the shared `server/`, incl. the FEFO-cancel fix. Dep: Phase 2. Accept: envelopes match, validation via Zod, 403 on role mismatch. Security: `SECURITY DEFINER` hardening; rate limits. Verify: Vitest + cross-tenant tests.
- **Phase 4 — Dashboard & analytics.** Deliverable: KPIs, charts, distribution. Dep: Phase 3. Accept: real data, no fabricated metrics. Verify: snapshot vs SQL aggregates.
- **Phase 5 — Users, businesses, branches.** Deliverable: directories + lifecycle actions. Dep: Phase 3. Accept: suspend/restore audited with reason. Verify: E2E.
- **Phase 6 — Global catalogue.** Deliverable: search/edit/import/export/moderation. Dep: Phase 3. Accept: GTIN validated; no fabricated barcodes/images. Verify: moderation + licensing tests.
- **Phase 7 — Database registry & routing.** Deliverable: registry view + health. Dep: Phase 3. Accept: metadata only, no stored credentials in frontend. Verify: health probes.
- **Phase 8 — Plans & subscription management.** Deliverable: plan config + status. Dep: Phase 3. Accept: **no auto payment activation**. Verify: manual-only flows tested.
- **Phase 9 — Support, monitoring, audit.** Deliverable: tickets, notifications, filtered audit. Dep: Phase 3. Accept: tamper-resistant audit. Verify: append-only tests.
- **Phase 10 — Security & integration testing.** Deliverable: full suite. Dep: 4–9. Accept: all §17 gates PASS. Security: pen-test checklist. Verify: load + authz + isolation.
- **Phase 11 — Deployment & production readiness.** Deliverable: Vercel SPA + Render CORS + Supabase redirects. Dep: Phase 10. Accept: staging PASS. Verify: §18.

---

# 17. TESTING AND ACCEPTANCE CRITERIA

## 17.1 Actual verification results extracted from the repository

| Check | Result | Evidence |
|---|---|---|
| TypeScript typecheck | **PASS** | [docs/retail-v1/TEST_REPORT.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/retail-v1/TEST_REPORT.md), [PHASE_98_MULTI_BUSINESS_ONBOARDING_REPORT.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/PHASE_98_MULTI_BUSINESS_ONBOARDING_REPORT.md) |
| `oxlint` | **PASS** (0 errors, ~420–441 warnings) | same reports |
| Backend Vitest | **76 passing / 7 files** | same reports |
| Production build | **PASS** | same reports |
| SQL Phase 98/99 static verification | **PASS (static)** | [docs/retail-v1/DATABASE_MIGRATION_RUNBOOK.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/retail-v1/DATABASE_MIGRATION_RUNBOOK.md) |
| SQL Phase 85 live execution | **PENDING / UNCONFIRMED** | [QUICKER_CONTROL_DATABASE_CONTEXT.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/quicker-control-handoff/QUICKER_CONTROL_DATABASE_CONTEXT.md) |
| Cross-tenant security tests | **PENDING** (isolated-in-memory only) | reports |

**Important:** all backend tests run against an **in-memory simulation** (`NODE_ENV=test`), **not** live Supabase; `X-Subscription-Source`/`X-Workspace-Source: simulation` headers prove the fallback path. Do not claim live-DB verification.

## 17.2 Acceptance gates for the new app

- Lint/typecheck/build clean; unit + integration + E2E present.
- **Authorization matrix test:** every tenant role gets `403` on every `/super-admin/*` endpoint.
- **Cross-tenant isolation test:** no store can read another store's rows via any endpoint.
- **Audit test:** every sensitive mutation writes an immutable `audit_logs` row.
- **GTIN test:** invalid check-digit rejected; `fn_validate_gtin` parity.
- **Payment test:** no paid plan/activations occur automatically.
- **Load test (required before any concurrency claim):** do not claim 100k concurrent users without evidence.

## 17.3 Known bugs / technical debt carried forward

- Admin order cancel does not restore FEFO stock (**CRITICAL**, §5.2).
- Unpaginated admin scans; no date filtering.
- Frontend not strict-TS (`strict:false`, `strictNullChecks:false`).
- ~420+ lint warnings (non-blocking per project convention unless security-critical).
- `client/` legacy scaffold unclear.
- UI pinned to English while trilingual data exists.

---

# 18. DEPLOYMENT STRATEGY

- **New frontend (`quicker-control`):** static SPA on **Vercel** with SPA rewrite; env vars limited to `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_NAME` (names only; no service-role key). Local dev port **5176**.
- **Backend:** the existing Render service (public base `…/api/v1`); add `SUPER_ADMIN_APP_URL=https://<control-app>.vercel.app` to its CORS env; keep `ALLOW_DEV_AUTH=false` in production.
- **Supabase:** add the control app's deployed URL(s) to Auth redirect allow-list.
- **Existing store frontend:** `https://quicker-store.vercel.app`; update manifest served from `public/version.json`.
- **Rollout:** deploy behind a non-public URL → verify §17 gates → enable for platform admins → then optionally public.
- **Migrations:** run additive SQL (98/99 already additive) per the [migration runbook](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/retail-v1/DATABASE_MIGRATION_RUNBOOK.md); never destructive without approval.

---

# 19. FREE-TIER CONSTRAINTS

- **Supabase Free:** no managed backups/PITR (use logical `pg_dump`), connection limits, project pausing after inactivity, storage/egress/bandwidth caps, Realtime concurrent-connection caps. **Not** validated for large concurrency.
- **Render Free:** cold starts (idle spin-down), limited instance hours.
- **Vercel Hobby:** static SPA fine; serverless/bandwidth limits.
- **Rule:** use a **single database** initially; do **not** create multiple accounts to bypass provider limits; keep migrations idempotent; budget for egress (images, realtime).
- **No claim** of unlimited users or 100k concurrent users is made or permitted without load-test evidence.

---

# 20. KNOWN RISKS AND PENDING DECISIONS

1. **Doc contradiction — is "Quiker Control" built?** [MASTER_EXECUTION_STATUS.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/MASTER_EXECUTION_STATUS.md) says Phase 4 "COMPLETED AND VERIFIED" in a separate repo `D:\Projects\quicker-control`; [DEPLOYMENT_GUIDE.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/DEPLOYMENT_GUIDE.md) says "Not yet developed". **Resolution do not silently make:** a prototype likely exists elsewhere but is **not deployed** and not in this repo. **Decision needed.**
2. **Deployment status of schema:** Phases 85/98/99 statically verified, live execution unconfirmed (§4.10). **Decision: run the migration runbook before relying on any Retail V1 table.**
3. **CRITICAL backend bug:** admin cancel doesn't restore stock (§5.2). Must be fixed before go-live.
4. **Store-isolation gaps** in super-admin queries — must be scoped before onboarding a second business.
5. **Catalogue write-policy tightening + moderation UI (F1) PENDING** — barcode squatting risk until done.
6. **GTIN enforcement via CHECK/trigger (F2) PENDING.**
7. **Language:** UI English-pinned vs trilingual data + docs. **Decision needed** on i18n rollout.
8. **Trademark:** "Quiker" not cleared vs "Quikr" — legal decision before commercial launch.
9. **Missing API surface** for most Super Admin modules (§11) — scope/sequencing decision.
10. **`[UNKNOWN]` items:** exact subcategory count; whether all four apps are production-deployed; whether `client/` is maintained; live-DB column parity vs source.

---

# 21. REPOSITORY EVIDENCE AND REFERENCES

**Primary source files (representative):**
- Frontend entry/routing/state: [src/main.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/main.tsx), [src/App.tsx](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/App.tsx), contexts under `src/context/*`.
- Config: [src/config/businessCatalog.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/config/businessCatalog.ts), [src/config/branding.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/config/branding.ts), [src/config/subscriptionPlans.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/config/subscriptionPlans.ts), [src/config/appVersion.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/config/appVersion.ts).
- Frontend auth/perms: [src/lib/permissions.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/lib/permissions.ts), [src/lib/security.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/lib/security.ts), [src/lib/workspaceRouting.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/lib/workspaceRouting.ts), [src/services/workerService.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/src/services/workerService.ts).
- Backend: [server/src/routes/superAdminRoutes.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/routes/superAdminRoutes.ts), [server/src/controllers/superAdminController.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/controllers/superAdminController.ts), [server/src/services/superAdminService.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/services/superAdminService.ts), [server/src/schemas/superAdminSchemas.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/schemas/superAdminSchemas.ts), [server/src/middleware/authMiddleware.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/middleware/authMiddleware.ts), [server/src/middleware/rbacMiddleware.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/middleware/rbacMiddleware.ts), [server/src/index.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/index.ts), [server/src/utils/apiResponse.ts](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/src/utils/apiResponse.ts).
- SQL: [supabase/98_phase98_multi_business_onboarding.sql](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/supabase/98_phase98_multi_business_onboarding.sql), [supabase/99_phase99_retail_v1_scope_catalogue_and_routing.sql](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/supabase/99_phase99_retail_v1_scope_catalogue_and_routing.sql) (+ rollbacks).
- Docs (handoff package): all 10 files under [docs/quicker-control-handoff/](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/quicker-control-handoff) — especially the master prompt, API contract, feature matrix, security spec, UI/UX spec, database context, deployment guide, backend gap analysis.
- Docs (ecosystem): [docs/FOUR_APP_ARCHITECTURE.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/FOUR_APP_ARCHITECTURE.md), [docs/MASTER_ECOSYSTEM_ARCHITECTURE.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/MASTER_ECOSYSTEM_ARCHITECTURE.md), [docs/SUPER_ADMIN_INTEGRATION.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/SUPER_ADMIN_INTEGRATION.md), [docs/DEPLOYMENT_GUIDE.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/DEPLOYMENT_GUIDE.md), [docs/MASTER_EXECUTION_STATUS.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/MASTER_EXECUTION_STATUS.md), [docs/SHARED_API_CONTRACT.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/SHARED_API_CONTRACT.md), [docs/ROLE_PERMISSION_MATRIX.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/ROLE_PERMISSION_MATRIX.md), [docs/openapi.json](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/openapi.json).
- Retail V1: [docs/retail-v1/DATABASE_MIGRATION_RUNBOOK.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/docs/retail-v1/DATABASE_MIGRATION_RUNBOOK.md), [QUIKER_RETAIL_V1_REPORT.md](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/QUIKER_RETAIL_V1_REPORT.md).

**Excluded from this document (security):** all env-var **values**, Supabase project URL/anon/service keys, backend secrets, `.env*` contents, keystores, and any real customer/employee records. Only variable **names** and their purposes are reproduced.

---

# 22. COMPLETE STANDALONE IMPLEMENTATION PROMPT FOR A FUTURE AI CODING AGENT

> Copy this section verbatim to a fresh agent with **no** access to the Inventory repository.

---

**MISSION.** Build a separate production web app, **"Quiker Control"** (a.k.a. Quiker Super Admin), that administers the existing **Quiker** platform (Inventory ERP + POS + quick-commerce). You are a Senior Full-Stack Engineer + PostgreSQL Architect + SaaS Security Engineer.

**HARD BOUNDARIES.**
1. Do **not** create a second backend or a second database. Reuse the existing shared Express API and Supabase project.
2. Do **not** modify the existing store/consumer apps in a breaking way. All schema changes must be **additive** with rollback scripts.
3. **Never** put a Supabase service-role key, DB password, or any secret in frontend code or browser storage. The frontend uses only `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_NAME`.
4. **Never** fabricate metrics, barcodes, images or licenses. If data isn't available from an endpoint, show an explicit empty/unknown state.
5. **Never** activate paid services or payment flows automatically; payment verification is a **manual, server-side** step.
6. Do not execute production migrations or touch production data without written approval.

**STACK.** React 19 + TypeScript + Vite + Tailwind v3 + shadcn/ui; TanStack Query + TanStack Table; Zustand; React Hook Form + Zod; Recharts; Leaflet; React Router; Vitest + Testing Library + Playwright.

**AUTH.** Supabase Auth (email/password). Require **MFA** for admin roles. Gate the app with a `ProtectedRoute` **and** rely on server-side `requireRole('super_admin')`. A tenant `owner` must never gain platform privileges.

**API CONTRACT.** Base URL = the shared backend `/api/v1` (public endpoint; local dev `http://localhost:5000/api/v1`). Envelopes: success `{success:true,message?,data?}`; error `{success:false,error:{code,message,details?}}`. Bearer JWT in `Authorization`. Existing exclusive endpoints are the 13 `/super-admin/*` routes (§5.1) — use them; the rest of the feature set requires the new endpoints in §13.1.

**DATA MODEL (key tables).** `stores` (tenant), `business_branches`, `business_memberships`, `business_settings`; `profiles` (users; `role` incl. `super_admin`); `products`/`product_barcodes`/`batches` (per-store inventory, FEFO); `sales`/`sale_items`; `udhar_*`; `ecommerce_orders`/`_items`/`_allocations`; `riders`/`rider_cod_settlements`/`delivery_zones`; `plans`/`subscriptions`/`subscription_payments`; `catalogue_products`/`catalogue_product_barcodes`/`catalogue_categories`/`catalogue_moderation_queue`; `business_database_assignments`; `audit_logs`. Isolation is by `store_id` via RLS.

**FEATURES (build in roadmap order).** §11 modules: Platform Overview, User Management, Business Management, Product Catalogue Management, Subscription & Plan Management, Database Management, Application Management, Support Management, Security & Audit, Platform Settings. Label each with its backend-support status and never invent support.

**BUSINESS TYPES & CATEGORIES.** Use the exact 25 business presets, 12 primary categories + their subcategories, and 28 states + 8 UTs from §8. Support the trilingual fields (en/hi/mr).

**CATALOGUE RULES.** Validate GTINs (`fn_validate_gtin`); normalize barcodes; enforce `barcode` uniqueness; moderate submissions; never modify a store's stock/prices; honour `data_license`/`image_license`.

**SECURITY.** §15 verbatim: least privilege, masking of customer phones, no OTP fields exposed, audit every mutation with reason, MFA, session expiry, rate limiting, `SECURITY DEFINER` hardening on new RPCs, tenant isolation tests.

**UI/UX.** §14: collapsible sidebar (256/72 px), 56 px sticky navbar with ⌘K search, data tables with pagination/filters, skeletons, empty/error states, confirmation dialogs, light/dark, Quiker branding, WCAG 2.1 AA.

**TESTING GATES.** §17.2 — must pass before "done": authz matrix (tenant roles → 403), cross-tenant isolation, audit-write, GTIN, no-auto-payment, and load testing before any concurrency claim.

**DELIVERABLES.** Repo with feature-based structure, `.env.example` (anon-level only), typed API client, README, and a phase-by-phase progress report. Flag every assumption as VERIFIED / UNVERIFIED and every `[UNKNOWN]`.

**OUTPUT.** Produce code and a concise report (changed files, verification steps, next steps). Do not deploy, do not commit/push, do not run production SQL without approval.

---

# APPENDIX A. REPOSITORY INSPECTION CHECKLIST

**Legend:** ✅ inspected · ⏭️ skipped (noted) · ⚠️ inspected with caveat · ❓ unverifiable without running code/live DB.

## A.1 Inspected — frontend (`src/`)

| Path / group | Status | Note |
|---|---|---|
| `src/App.tsx`, `src/main.tsx` | ✅ | provider chain, routing, `VALID_APP_VIEWS` |
| `index.html`, `public/manifest.json`, `public/sw.js`, `public/version.json` | ✅ | PWA/theme/update manifest |
| `src/context/*` (Auth, Store, Workspace, Subscription, Theme, Language) | ✅ | state + persistence keys |
| `src/config/*` (businessCatalog, branding, subscriptionPlans, appVersion) | ✅ | exact values extracted (§8) |
| `src/lib/*` (permissions, security, supabase, apiBase, workspaceRouting, registrationConfig) | ✅ | RBAC, hashing, routing |
| `src/services/*` (worker, workspace, subscription, onlineOrders, realtime, offlineSync, notification) | ✅ | service layer |
| `src/utils/*` (barcode*, imageFetchingEngine, formatters, testSuite) | ✅ | barcode/OCR helpers |
| `src/components/*` (POS, Inventory, Scanner, Dashboard, Reports, Sales, Settings, Auth, Onboarding, Workspaces, Subscription, Admin, OnlineOrders, UdharKhata, Returns, Purchases, Expenses, Damages, Expiry, SupplierImport, Common, ui, brand) | ✅ | module→file map in §3.2 |
| `tailwind.config.*`, `src/index.css`, `components.json` | ✅ | design tokens |
| `client/*` | ⚠️ | secondary React-18 scaffold; status unclear (§3.7) |

## A.2 Inspected — backend (`server/`)

| Path | Status | Note |
|---|---|---|
| `server/src/index.ts` | ✅ | middleware order, CORS, health |
| `server/src/routes/*` (incl. `superAdminRoutes.ts`) | ✅ | full endpoint inventory (§5) |
| `server/src/controllers/*`, `services/*` (incl. superAdmin) | ✅ | behavior + tables touched |
| `server/src/schemas/*` (Zod) | ✅ | full field specs (§5, §13) |
| `server/src/middleware/*` (auth, rbac, validate, errorHandler) | ✅ | guards + role hierarchy |
| `server/src/config/*` (env, supabase) | ✅ | env **names** only |
| `server/src/utils/*` (AppError, apiResponse, fefoLogic, orderLifecycle) | ✅ | envelopes, FEFO, OTP crypto |
| `server/src/services/storeFallback.ts` | ✅ | simulation path (explains test headers) |
| `server/src/__tests__/*` | ✅ | 76 tests / 7 files (reported) |

## A.3 Inspected — database (`supabase/`)

| Group | Status | Note |
|---|---|---|
| Migrations `01`–`99` + rollbacks | ✅ | table/RPC/RLS inventory (§4) |
| Phase 98, Phase 99 (+ rollbacks) | ✅ | deepest detail (§4, §8, §10) |
| `complete_setup.sql`, `product_catalogue_import.sql`, `all_new_fmcg_in_stock_master.sql`, `61_…`, `63_…`, `brands/*` | ⚠️ | utility/staging; summarized |
| `phase29_delete_milk_test_dummy.sql` | ⚠️ | stale table names; would fail — flagged §4.1 |
| Edge function(s) under `supabase/functions/` | ⚠️ | noted; not exhaustively enumerated |
| Live deployed schema | ❓ | not verified (no DB access) |

## A.4 Inspected — docs

| Path | Status | Note |
|---|---|---|
| `docs/quicker-control-handoff/*` (10 files) | ✅ | summarized; drives §12–§14 |
| `docs/{FOUR_APP_ARCHITECTURE, MASTER_ECOSYSTEM_ARCHITECTURE, SUPER_ADMIN_INTEGRATION, DEPLOYMENT_GUIDE, MASTER_EXECUTION_STATUS, DATABASE_SCHEMA, SHARED_API_CONTRACT, ROLE_PERMISSION_MATRIX}.md` | ✅ | contradictions logged (§20) |
| `docs/openapi.json` | ✅ | endpoint declaration cross-checked |
| `docs/retail-v1/*` | ✅ | scope/runbook/test report |
| Root `README.md`, `QUIKER_RETAIL_V1_REPORT.md`, `PHASE_98_…REPORT.md`, `brand-guidelines.md`, `CHANGELOG.md` | ✅ | context + evidence |

## A.5 Skipped (with reason)

| Skipped | Reason |
|---|---|
| `.env`, `.env.*`, keystores (`*.jks`/`*.keystore`), `android/app/*.gradle` secret props | **Security** — may contain secrets; only names/purposes used. |
| `node_modules/**`, `dist/**`, build artifacts | Generated; not source. |
| Binary assets (images, fonts, `.apk`, PDFs) | Not text-analysis-relevant. |
| Brand-specific bulk SQL seed bodies (e.g. thousands of FMCG rows) | Volume; summarized as "FMCG seed data" — not enumerated row-by-row. |
| Individual component internals beyond module mapping | Out of scope for Super-Admin integration; module→file mapping provided instead. |
| Live Supabase project / production data | Per rules — **no production data accessed**. |

## A.6 Items that cannot be verified from the repository

1. Live deployed DB schema vs source (§4.10) and whether Phases 85/98/99 actually ran.
2. Exact subcategory count and any category drift between eras.
3. Whether the `quicker-control` prototype in `D:\Projects\quicker-control` exists/is current.
4. Whether all four ecosystem apps are production-deployed (ports are aspirational).
5. Whether `client/` is maintained.
6. Runtime i18n behavior beyond the English pin.
7. Real concurrency/scale limits of the free tier.

> **End of document.** This master prompt is self-contained: sections 1–3 were produced in the initial pass; sections 4–22 and Appendix A complete it with a full recursive audit, and it can be handed to a fresh agent with no access to the original repository.

