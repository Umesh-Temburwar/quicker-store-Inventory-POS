# Quiker Retail V1 — Scope

> Status: **Implemented (database + configuration layer verified).**
> This document describes only what is actually present and verified in the
> repository. Implemented, Planned and Pending items are separated explicitly.

---

## 1. Product Scope

Quiker Retail V1 focuses on **branded, pre-packaged retail products** that
commonly carry manufacturer-issued **EAN / UPC / GTIN** barcodes, as sold in
Indian supermarkets and organised retail (D-Mart / JioMart style assortments).

**In scope (V1):**

- Grocery and staples
- Dairy products
- Supermarkets and hypermarkets
- Packaged and ready-to-eat food
- FMCG (snacks, confectionery, beverages)
- Mixed retail stores

**Explicitly out of scope for V1** (architecture stays extensible, no V1 modules
are added for these):

- Automobile spare parts
- Industrial machinery
- Electronics and mobile phones
- Clothing and footwear
- Jewellery
- Medical and pharmacy
- Manufacturing
- Restaurant POS
- Full ERP payroll
- Full double-entry accounting

> The interface stays original to Quiker. No proprietary layouts, artwork or
> assets from other retail applications are copied.

---

## 2. Supported Business Types (25 presets)

The onboarding selector, the `public.business_types` reference table (SQL 98 /
SQL 99) and the frontend `src/config/businessCatalog.ts` all agree on the same
25 Retail V1 presets.

| # | Preset | Code | Group |
|---|--------|------|-------|
| 1 | Grocery Store | `grocery_store` | Grocery and Daily Needs |
| 2 | Kirana Store | `kirana_store` | Grocery and Daily Needs |
| 3 | Dairy Shop | `dairy_shop` | Grocery and Daily Needs |
| 4 | Supermarket | `supermarket` | Grocery and Daily Needs |
| 5 | Hypermarket | `hypermarket` | Grocery and Daily Needs |
| 6 | General Store | `general_store` | Grocery and Daily Needs |
| 7 | Convenience Store | `convenience_store` | Grocery and Daily Needs |
| 8 | Packaged Food Store | `packaged_food_store` | Grocery and Daily Needs |
| 9 | Provision Store | `provision_store` | Grocery and Daily Needs |
| 10 | FMCG Store | `fmcg_store` | FMCG and Beverages |
| 11 | Packaged Snacks Store | `packaged_snacks_store` | FMCG and Beverages |
| 12 | Chocolate and Confectionery Store | `confectionery_store` | FMCG and Beverages |
| 13 | Beverages Store | `beverages_store` | FMCG and Beverages |
| 14 | FMCG Wholesale Store | `fmcg_wholesale_store` | FMCG and Beverages |
| 15 | FMCG Distributor | `fmcg_distributor` | FMCG and Beverages |
| 16 | Frozen Food Store | `frozen_food_store` | Specialty Retail |
| 17 | Ice Cream Store | `ice_cream_store` | Specialty Retail |
| 18 | Personal Care Store | `personal_care_store` | Specialty Retail |
| 19 | Home Care Store | `home_care_store` | Specialty Retail |
| 20 | Baby Care Store | `baby_care_store` | Specialty Retail |
| 21 | Packaged Organic Food Store | `organic_food_store` | Specialty Retail |
| 22 | Grocery Dark Store | `grocery_dark_store` | Online and Dark Store |
| 23 | Online Grocery Store | `online_grocery_store` | Online and Dark Store |
| 24 | Mixed Retail Store | `mixed_retail` | Other Retail |
| 25 | Other / Custom Retail Store | `custom` | Other Retail |

Each preset carries `suggestedCategories` and `suggestedInventoryModules`, so the
wizard pre-selects sensible defaults while keeping everything editable.

The primary business type is kept **separate from product categories**. A
business is never restricted to a single category.

---

## 3. Product Categories

A centralised, extensible registry with **11 primary categories + subcategories**
and canonical IDs is defined once and reused everywhere. See
[PRODUCT_CATEGORY_MASTER.md](./PRODUCT_CATEGORY_MASTER.md) for the full tree.

Primary category IDs:

1. `grocery_staples`
2. `dairy`
3. `snacks_namkeen`
4. `packaged_food`
5. `confectionery`
6. `beverages`
7. `frozen_food`
8. `personal_care`
9. `home_care`
10. `baby_care`
11. `retail_essentials`
12. `custom_category` (user-defined)

Synonyms collapse to canonical keys (e.g. Curd / Dahi → `dairy_curd`). Names are
stored in English, Hindi and Marathi in the database registry.

---

## 4. Business Registration (Onboarding Wizard)

A 7-step wizard uses the Retail V1 business types and category registry:

1. Owner and Business Profile
2. Select Primary Business Type
3. Select Multiple Product Categories
4. Location and Tax Configuration
5. Inventory and Billing Preferences
6. Branch Setup and Plan Selection
7. Review and Create Business Workspace

Step 3 shows searchable category cards with expandable subcategories, plus
*select recommended*, *select all*, *clear*, *category search* and *custom
subcategory*. Recommended categories depend on the chosen business type and stay
editable. See [BUSINESS_ONBOARDING.md](./BUSINESS_ONBOARDING.md).

---

## 5. Global Catalogue vs Business Inventory

Strict separation is maintained (see [BARCODE_CATALOGUE_GUIDE.md](./BARCODE_CATALOGUE_GUIDE.md)):

- **A. Global product catalogue** — shared name, barcode, brand, category, image,
  package size, manufacturer.
- **B. Business-specific product data** — private prices, discount, reorder level,
  supplier, stock quantity, business configuration.
- **C. Inventory batches** — batch number, mfg/expiry dates, cost, received and
  available quantity, supplier reference.

Adding a global catalogue product never increases stock. Stock only increases via
Stock In, Purchase Receipt, authorised Opening Stock, Customer Return, authorised
Stock Adjustment, or Branch Transfer Receipt.

---

## 6. State-Wise Database Routing Readiness

`public.indian_states` (28 states + 8 UTs) and
`public.business_database_assignments` plus the RPC
`fn_get_business_database_assignment()` prepare for future sharding while running
on a **single shared Supabase database today**. See
[DATABASE_ROUTING_GUIDE.md](./DATABASE_ROUTING_GUIDE.md).

No new database projects or free accounts are created. Routing uses the
business's persisted assignment, never a user's temporary GPS location.

---

## 7. Implementation Status

### Implemented and verified

- SQL 98 — multi-business onboarding schema + **25 Retail V1 business presets**.
- SQL 99 — additive Retail V1 migration: business-type upsert + soft-deactivate,
  `indian_states`, `catalogue_categories`, `catalogue_products`,
  `catalogue_product_barcodes`, `products.catalogue_product_id` link,
  `catalogue_moderation_queue`, `business_database_assignments`, helper RPCs,
  RLS, grants and non-destructive backfill.
- SQL 99 rollback script.
- Frontend `src/config/businessCatalog.ts` synced to V1 (25 business types,
  11+1 categories with subcategories, 28 states + 8 UTs).
- Onboarding wizard, settings and workspace services continue to consume the
  shared config without further wiring.
- Verification: TypeScript (app) check, lint, Vitest suite and production build
  all pass. See [TEST_REPORT.md](./TEST_REPORT.md).

### Planned (schema-ready, not enabled in V1)

- Live state-wise routing / capacity-based sharding (tables and RPC are ready;
  only the single shared database is active).
- External barcode API adapter for unknown barcodes.
- Global catalogue moderation review UI (queue + RPC exist; admin UI pending).
- Image storage adapter beyond the existing configured object storage.

### Pending / requires manual configuration

- Applying SQL 99 to a specific Supabase project (manual step).
- Populating manufacturer GTIN/brand data for the global catalogue (backfill
  seeds from existing barcodes only, with `verification_status = 'unverified'`).
- Enabling any paid service, production deploy or Android build (not done).

---

## 8. Preserved Behaviour

All existing functionality is preserved: 46,000+ products, barcodes, image URLs,
stock, batches, invoices, sales, Udhar Khata (customer credit), reports, FEFO
deduction and existing RLS isolation. The migration is additive and never deletes
or resets existing rows.
