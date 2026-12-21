# Quiker Retail V1 — Business Onboarding

> Status: **Implemented (database + configuration layer verified).**

This guide covers how a new business is created and how the Retail V1 business
types and category registry drive the onboarding wizard, plus the database
migration steps, RLS and multi-business isolation.

---

## 1. Onboarding Wizard (7 steps)

Component: `src/components/Onboarding/BusinessOnboardingWizard.tsx`
Config: `src/config/businessCatalog.ts`

| Step | Content | Key inputs |
|------|---------|------------|
| 1 | Owner and Business Profile | Business name, legal name, ownership type, operating model |
| 2 | Select Primary Business Type | 25 Retail V1 presets, grouped + searchable |
| 3 | Select Multiple Product Categories | Primary category cards → expandable subcategories |
| 4 | Location and Tax Configuration | Country, **state (28 + 8 UTs)**, district, city, pincode, address, GST |
| 5 | Inventory and Billing Preferences | Modules, invoice type, paper size, payment modes |
| 6 | Branch Setup and Plan Selection | Branch name/type, counters, plan |
| 7 | Review and Create Business Workspace | Confirmation, atomic creation |

### Step 2 — Business type

- Grouped by `BUSINESS_TYPE_GROUPS` (Grocery and Daily Needs / FMCG and Beverages
  / Specialty Retail / Online and Dark Store / Other Retail).
- Search by preset name or group.
- Selecting a preset applies its `suggestedCategories` and
  `suggestedInventoryModules` as editable defaults.

### Step 3 — Product categories

- Primary categories render as searchable multi-select cards.
- Each card expands into its subcategories.
- Controls: **Select recommended**, **Select all supported**, **Clear selection**,
  **Category search**, **Custom subcategory**, and a **selected category counter**.
- Recommendations are derived from the business type (see §2) and remain editable.
- Users never need to create separate workspaces for different categories inside
  one physical shop.

### Settings parity

Business type can also be changed later from
`src/components/Settings/BusinessSettingsSection.tsx`, which consumes the same
`BUSINESS_TYPES` list and calls `previewBusinessTypeChange` /
`changeBusinessType`.

---

## 2. Recommended Categories by Business Type

Recommendations come from each preset's `suggestedCategories`. Examples:

| Business type | Recommended categories |
|---------------|------------------------|
| Grocery Store | Grocery and Staples, Dairy, Snacks, Packaged Food, Beverages, Personal Care, Home Care |
| Dairy Shop | Dairy, Frozen Food and Ice Cream, Beverages, Snacks, Packaged Food |
| Supermarket / Hypermarket | All supported category groups |
| Personal Care Store | Personal Care, Baby Care, Other Retail Essentials |
| FMCG Wholesale Store | Grocery, Packaged Food, Snacks, Beverages, Home Care, Personal Care |

---

## 3. Database Migration Steps

Apply migrations in order. Both Phase 98 and Phase 99 are **additive and
idempotent**; Phase 99 is safe to re-run.

### Prerequisites

- Phases 55, 61, 87–90 (product/barcode architecture, store scoping, RLS).
- Phase 98 for `public.business_types`.

### Step-by-step

```bash
# 1. Phase 98 — multi-business onboarding schema + 25 V1 business presets
#    supabase/98_phase98_multi_business_onboarding.sql

# 2. Phase 99 — Retail V1 scope: category registry, global catalogue,
#    moderation queue, state-wise routing readiness
#    supabase/99_phase99_retail_v1_scope_catalogue_and_routing.sql
```

Run each file inside the Supabase SQL editor (each wraps its work in
`BEGIN; ... COMMIT;`).

Phase 99 ends with a verification `SELECT` reporting: active business types,
primary categories (level 1), subcategories (level 2), states/UTs, global
catalogue product count and routing rows.

### Rollback

```bash
# Reverts ONLY the additive Phase 99 objects
#   supabase/99_phase99_retail_v1_scope_catalogue_and_routing_rollback.sql
```

The rollback drops the new tables, the five helper RPCs and the additive
`public.products.catalogue_product_id` column, then soft-reactivates business-type
presets (`is_active = TRUE`). It never touches products, barcodes, stock, batches,
invoices, sales, customer credit or reports, and deletes no preset rows.

---

## 4. Row Level Security & Multi-Business Isolation

RLS is enabled on every Phase 99 table. Policies rely on the existing helpers
`public.has_business_membership(uuid)` and `public.is_super_admin()`.

| Table | Read | Write |
|-------|------|-------|
| `indian_states` | anon + authenticated (active rows) | — (reference only) |
| `catalogue_categories` | anon + authenticated (active rows) | — (reference only) |
| `catalogue_products` | authenticated | insert/update by creator or super admin |
| `catalogue_product_barcodes` | authenticated | insert/update gated by owning catalogue product |
| `catalogue_moderation_queue` | own submissions + super admin | insert own; update super admin only |
| `business_database_assignments` | business members + super admin | super admin only (RPC for member self-heal) |

Multi-business isolation is preserved from Phase 89/90: business inventory tables
stay store-scoped (`products_store_scoped_select` / `products_store_scoped_write`),
and the `catalogue_product_id` link is metadata only — it never widens access to
another business's data.

Cross-tenant access prevention is enforced server-side by RLS plus the
`has_business_membership` checks inside the Security Definer RPCs.

---

## 5. Multi-Business, Multi-Branch Support

Phase 98 adds, alongside existing `public.stores`:

- `public.business_memberships` — user ↔ store many-to-many with RBAC.
- `public.business_branches` — branches / warehouses / dark stores per store.
- `public.business_counters` — billing counters per branch.
- `public.business_invitations` — hashed-token, invite-only join flow.
- `public.onboarding_drafts` — auto-saved wizard drafts.

One owner can hold multiple businesses and switch the active workspace; the
server-validated RPC `fn_switch_active_workspace()` updates `profiles.store_id`,
`active_store_id`, `active_branch_id`, `is_store_owner` and `role` only after
verifying active membership. Changing business type later preserves products,
stock, batches, invoices, sales history, customers and suppliers.

---

## 6. Implementation Status

- **Implemented:** wizard wiring to V1 business types and category registry;
  SQL 98 + SQL 99 migrations and rollback; RLS for all new tables.
- **Planned:** moderation review UI; external barcode API adapter.
- **Pending/manual:** applying migrations to a target Supabase project.
