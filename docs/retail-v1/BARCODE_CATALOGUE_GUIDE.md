# Quiker Retail V1 — Barcode Catalogue Guide

> Status: **Implemented (database + RPC layer verified).**
> Related migration: `supabase/99_phase99_retail_v1_scope_catalogue_and_routing.sql`
> Reuses the Phase 55 barcode architecture (`public.product_barcodes`,
> `public.catalog_import_logs`).

This guide documents the shared **global product master catalogue**, multiple
barcodes per product, GTIN validation, the barcode lookup workflow, image
handling, data licences, and the moderated submission flow.

---

## 1. Global Product Master Catalogue

Table: `public.catalogue_products` — shared, reusable by all authorised business
workspaces, kept strictly separate from business inventory.

| Field | Type | Notes |
|-------|------|-------|
| `id` | UUID | Primary key |
| `product_name` | VARCHAR | Canonical display name |
| `product_name_en` / `_hi` / `_mr` | VARCHAR | Localised names |
| `brand` | VARCHAR | |
| `manufacturer` | VARCHAR | |
| `parent_category_id` / `subcategory_id` | VARCHAR | FK → `catalogue_categories(key)` |
| `barcode` | **TEXT** | Primary manufacturer barcode |
| `gtin` | **TEXT** | GTIN when known |
| `barcode_type` | VARCHAR | Default `EAN-13` |
| `package_quantity` / `package_unit` | NUMERIC / VARCHAR | Pack size |
| `net_weight` / `net_volume` | NUMERIC | |
| `image_url` | TEXT | Authorised image URL only |
| `product_description` | TEXT | |
| `hsn_code` | VARCHAR | |
| `applicable_tax_metadata` | JSONB | Tax metadata requiring validation |
| `country_of_origin` | VARCHAR | |
| `source_url` | TEXT | Provenance |
| `data_source` | VARCHAR | e.g. `MANUAL`, `LEGACY_STORE_CATALOGUE` |
| `data_license` / `image_license` | VARCHAR | Rights information |
| `verification_status` | VARCHAR | `unverified` / `pending` / `verified` / `rejected` |
| `is_internal_barcode` | BOOLEAN | TRUE only for Quiker-generated internal barcodes |
| `normalized_name` | TEXT | For safe matching |
| `created_by` | UUID | Owner for RLS |
| `created_at` / `updated_at` | TIMESTAMPTZ | |

Barcode and GTIN are stored as **TEXT** (never integers) to preserve leading
zeros.

Indexes: barcode, gtin, parent category, subcategory, brand (lower/trim) and
verification status.

---

## 2. Multiple Barcodes per Product

Table: `public.catalogue_product_barcodes` (1:N to `catalogue_products`).

- `barcode` TEXT **UNIQUE** — one global claim per barcode value.
- `gtin`, `barcode_type`, `is_primary`, `source`, `verification_status`,
  `is_active`.

A product may legitimately carry multiple barcodes (different pack sizes, region
codes, or a repackaged variant). The PK barcode on `catalogue_products` is mirrored
here as the primary row.

Business-side barcodes continue to live in the existing Phase 55
`public.product_barcodes` table (also `barcode TEXT UNIQUE`), so business scanning
keeps working unchanged.

---

## 3. GTIN Validation

Function: `public.fn_validate_gtin(p_code TEXT) RETURNS BOOLEAN` (IMMUTABLE).

- Accepts GTIN-8, GTIN-12 (UPC-A), GTIN-13 (EAN-13) and GTIN-14.
- Strips whitespace, requires digits only, validates the check digit using the
  standard alternating 3/1 weights.

Important rules:

- A structurally valid barcode does **not** prove a real manufacturer assignment.
- Fake manufacturer GTINs are **never** generated.
- Internal barcodes are used only when explicitly marked
  (`is_internal_barcode = TRUE`, `source = 'INTERNAL'`).

Function: `public.fn_normalize_barcode(p_barcode TEXT) RETURNS TEXT` (IMMUTABLE) —
whitespace-strips a scanned code for **exact** matching.

---

## 4. Barcode Lookup Workflow

Function: `public.fn_lookup_product_by_barcode(p_barcode TEXT, p_store_id UUID)`
(`SECURITY DEFINER`, `SET search_path = public, pg_temp`). Exact match only; never
fuzzy name matching.

Resolution order:

1. **Active business inventory** — `product_barcodes` joined to `products`,
   scoped to the store, returned only when the caller
   `has_business_membership(p_store_id)`.
2. **Authorised business product records** — same scope as (1).
3. **Global product catalogue** — `catalogue_product_barcodes`, then the primary
   `catalogue_products.barcode`.
4. *(Planned)* An authorised external barcode API only if still not found.

Return shape:

- Business match → `match_scope = 'business'` with product name, brand, category,
  pack size, unit, prices, stock, image, barcode and `verification_status`.
- Global match → `match_scope = 'global'` with catalogue id, name, brand,
  manufacturer, category ids, pack size, image, barcode, gtin, tax metadata.
- Unknown barcode → `found = false`, `match_scope = 'none'`, the normalised
  barcode retained, `verification_status = 'unverified'`.

When barcode data exists the client auto-fills name, brand, category, package size,
image URL and (to be validated) tax metadata. When missing, the client shows the
manual entry form, keeps the scanned barcode, asks for name/brand/category/
subcategory, allows an authorised photo upload and marks the product
**pending verification**.

---

## 5. Moderation

Table: `public.catalogue_moderation_queue` with RPC
`public.fn_submit_catalogue_product(p_payload JSONB, p_store_id UUID,
p_submission_type VARCHAR)`.

- `submission_type`: `create` / `update` / `barcode`.
- `status`: `pending` / `approved` / `rejected`, with `reviewed_by`,
  `review_notes`, `reviewed_at`.
- The RPC requires authentication and validates `has_business_membership` when a
  store is supplied.

Because the global catalogue is shared, a business cannot silently change global
product information for every other business — changes go through this moderated
review workflow (review UI is planned).

---

## 6. Product Images

- Reuse existing authorised image URLs: licensed catalogue images,
  manufacturer-authorised images, user-uploaded product photos, or open-licence
  photos with required attribution.
- Store image metadata and rights (`image_license`, `source_url`).
- Support lazy loading, thumbnail caching, WebP compression, neutral
  placeholders, broken-image fallback and URL validation.
- Do **not** load every catalogue image on dashboard/POS open.
- Do **not** store full image binaries in PostgreSQL — use the existing configured
  object storage (or a compatible adapter).
- Missing images use a neutral placeholder. AI-generated photos are never shown as
  verified manufacturer images.

---

## 7. Catalogue Licensing & Data Rights

- Respect external API usage limits and licences.
- Do not permanently cache or redistribute third-party product data without
  permission.
- `data_license` and `image_license` columns record rights per row.
- The non-destructive backfill seeds the global catalogue from existing barcodes
  with `data_source = 'LEGACY_STORE_CATALOGUE'` and
  `verification_status = 'unverified'`; nothing is asserted as manufacturer-verified.

---

## 8. Backfill (Non-Destructive)

`INSERT ... SELECT DISTINCT ON (TRIM(p.barcode))` from `public.products` seeds one
global master row per distinct barcode (when not already present), links
`products.catalogue_product_id`, mirrors the primary barcode into
`catalogue_product_barcodes`, and never touches stock, prices, batches or invoices.

---

## 9. Implementation Status

- **Implemented:** global catalogue + multi-barcode tables, GTIN validation,
  normalisation, lookup RPC, submission RPC, moderation queue, RLS, backfill.
- **Planned:** external barcode API adapter; moderation review UI; image-storage
  adapter beyond existing object storage.
- **Pending/manual:** enriching the global catalogue with verified manufacturer
  GTIN/brand/image data.
