# Phase 108 — Business Onboarding & Location-Based Multi-Tenant Architecture
## Gap Analysis (Pre-Implementation)

> Status: **Analysis complete — implementation approved.**
> Basis: source-level inspection of the existing workspace at
> `D:\Projects\Quiker-Ecosystem\Quiker-ERP`. No database SQL was executed.

---

## 0. Recovered context (what already exists)

Phase 108 is **largely additive** because prior phases already delivered most of
the multi-tenant + onboarding foundation:

| Prior phase | Delivered | Relevant files |
|-------------|-----------|----------------|
| Phase 87–90 | Store scoping, strict RLS isolation, worker accounts | `supabase/87..90_*.sql` |
| Phase 98 | Multi-business onboarding: `business_types`, `business_branches`, `business_counters`, `business_memberships`, `business_categories`, `business_settings`, `business_invitations`, `onboarding_drafts` + 11 RPCs (`fn_get_my_workspaces`, `fn_create_business_workspace`, `fn_save_onboarding_draft`, `fn_switch_active_workspace`, `fn_create_business_invitation`, `fn_accept_business_invitation`, `fn_change_business_type`, `has_business_membership`, `is_business_owner_member`) | `supabase/98_phase98_multi_business_onboarding.sql` |
| Phase 99 | Retail V1 scope: `indian_states`, `catalogue_categories`, `catalogue_products`, `catalogue_product_barcodes`, `catalogue_moderation_queue`, `business_database_assignments` | `supabase/99_*.sql` |
| Phase 102–107 | Global shared barcode catalogue, search, adoption, publishing, location-aware catalogue | `supabase/migrations/102..107_*.sql` |
| Frontend | 7-step onboarding wizard + workspace switcher + smart post-login routing | `src/components/Onboarding/BusinessOnboardingWizard.tsx`, `src/services/workspaceService.ts`, `src/context/WorkspaceContext.tsx` |

**Existing wizard steps (7):** 1 Business Profile · 2 Primary Business Type ·
3 Product Categories · 4 Location & Tax · 5 Inventory & Billing · 6 Branch & Plan ·
7 Review & Create.

Legend: ✅ exists · 🟡 partial · ❌ missing

---

## 1. Step 1 — Owner Information

| Requirement | Status | Evidence / Gap |
|---|---|---|
| Full name | 🟡 | Only derived from `user_metadata.full_name`; not editable in wizard |
| Mobile number | 🟡 | Only derived from `user_metadata.phone` |
| Email | 🟡 | Only derived from auth `user?.email` |
| Preferred language | ❌ | Only `regionalSettings.language` inside step 5; no owner-preference field |

**Gap:** dedicated, editable Owner Information capture (full name, mobile,
preferred language) persisted on the profile/store.

## 2. Step 2 — Business Information

| Requirement | Status | Gap |
|---|---|---|
| Business name / type / GSTIN-tax ID / logo / contact | ✅ | Steps 1, 2, 4 |
| Business category | ✅ | Step 3 |
| Business **subcategory** | ❌ | `SelectedCategoryInput = { key, name, parentKey, isCustom }`; subcategories render but are not captured |

**Gap:** capture selected subcategory per category.

## 3. Step 3 — Business Location

| Requirement | Status | Gap |
|---|---|---|
| Country / State / District / City / PIN / Address | ✅ | Step 4 |
| Country code | ❌ | `COUNTRY_CODES` exists in config but is unused; no `countryCode` in `BusinessLocationInput` |
| Taluka / Tehsil | ❌ | Not present |
| Map / GPS coordinates | ❌ | No latitude/longitude |
| Dependent dropdowns (state→district→city) | 🟡 | Only country→state; district/city are free text |
| PIN-based location suggestion | ❌ | None |
| Manual entry fallback | ✅ | Free text present |

**Gap:** countryCode, taluka/tehsil, GPS lat/lng, dependent dropdowns, PIN
suggestions, manual fallback.

## 4. Step 4 — Business Configuration

| Requirement | Status | Gap |
|---|---|---|
| Language / billing format / GST | ✅ | Steps 4, 5 |
| FEFO / low-stock / expiry alerts | ✅ | `inventoryModules.fefo`, `low_stock_alerts`, `expiry_tracking` |
| Udhar Khata | ✅ | `businessModules.udhar_khata` |
| Currency / Timezone | 🟡 | In `RegionalSettingsInput` type + defaults only; **no UI selector** |
| Invoice configuration | 🟡 | Only paperSize + prefix surfaced; `invoiceType` / `invoiceLanguage` unused |
| **UPI ID** | ❌ | No field |

**Gap:** UPI ID field; currency + timezone UI; surface invoice type/language.

## 5. Step 5 — Activation

| Requirement | Status | Gap |
|---|---|---|
| Create Business Workspace | ✅ | `handleFinalCreate` → `completeOnboarding` |
| Global catalogue preferences | ❌ | Step 7 is review-only |
| Product contribution consent | ❌ | Not captured / persisted |
| Regional contribution consent | ❌ | Not captured / persisted |
| Terms & Conditions | ❌ | No T&C acceptance in wizard (existing `PermissionsConsentModal` is device-permission, not T&C) |
| Privacy Policy | ❌ | Not present |

**Gap:** activation step capturing catalogue preferences, product + regional
contribution consent, T&C + Privacy acceptance, all persisted.

## 6. Multi-Tenant / Catalogue / Search

| Requirement | Status | Gap |
|---|---|---|
| Unique tenant ID, one owner → many businesses, RLS isolation, worker scoping, secure switching | ✅ | Phases 89/90, 98 |
| Registered geo location per business | 🟡 | Phase 107 added `country`, `country_code`, `district`; taluka/GPS missing |
| Unknown barcode → own business | ✅ | `QuickProductRegisterModal` |
| Publish per consent + geo metadata + dedupe + no private data leak | 🟡 | Publish/contribution RPCs exist (106/107); consent gating from Step 5 unwired |
| Location-aware search priority (own→city→district→state→country→global) | 🟡 | `fn_search_global_products_v2` (Phase 107); needs alignment verification |

---

## 7. Net gaps to implement (approved scope)

1. **Owner Information** — editable full name, mobile, preferred language → persisted.
2. **Subcategory capture** in category selection.
3. **Location expansion** — `countryCode`, `taluka/tehsil`, `latitude/longitude`,
   dependent district/city dropdowns, PIN suggestions, manual fallback.
4. **Configuration expansion** — UPI ID, currency + timezone UI, invoice type/language.
5. **Activation step** — catalogue preferences, product + regional contribution
   consent, T&C + Privacy acceptance (persisted).
6. **Migration 108** — additive columns on `stores` / `business_settings` /
   consent store; extend `fn_create_business_workspace` + `fn_save_onboarding_draft`;
   consent-gate publishing; align search ranking. Plus rollback file.

Everything else is **reused, not rebuilt**.

---

## 8. Implementation constraints honoured

- Strictly additive; existing products, stock, batches, invoices, sales, customers
  and suppliers are never modified or deleted.
- Reuses Phase 98 tables/RPCs wherever possible.
- No `any` / `ts-ignore` / unsafe type assertions.
- No SQL executed automatically; migrations are created as files only.
- No git commit / push without explicit approval.
