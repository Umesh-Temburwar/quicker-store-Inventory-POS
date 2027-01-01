# QUIKER ERP — Universal Barcode Database Engine (Architecture, Provider Research & API Reference)

## 1. Phase 1: Existing Quiker Repository Audit Summary

- **Frontend:** React 19 + TypeScript + Vite (`src/lib/barcodeService.ts`, `src/lib/barcodeValidation.ts`, `src/utils/barcodeChecksum.ts`, `src/components/POS/BillingCounter.tsx`, `src/components/POS/ContinuousPosScannerModal.tsx`, `src/components/Scanner/BarcodeStockInModal.tsx`, `src/components/Scanner/QuickProductRegisterModal.tsx`, `src/components/Admin/BarcodeIntegrationsDashboard.tsx`).
- **Backend:** Node.js + Express (`server/src/routes/`, `server/src/controllers/`, `server/src/services/`), authenticated via Supabase JWT + RBAC middleware (`requireRole`).
- **Database:** Supabase PostgreSQL (`public.stores`, `public.products`, `public.product_barcodes`, `public.catalogue_products`, `public.catalogue_product_barcodes`, `public.catalogue_states`, `public.catalogue_state_products`, `public.batches`), hardened up through Migration `127`.
- **Previously Missing Capabilities Added in Phase 128:**
  1. Multi-industry server-side lookup orchestrator (`BarcodeLookupService`) covering all 18 retail/wholesale/vertical sectors beyond grocery.
  2. Full GS1-128 / GS1 DataMatrix / GS1 Digital Link AI parsing (`01` GTIN, `10` batch, `11` mfg date, `17` expiry, `21` serial) + UPC-E expansion + ISBN-10/13 conversion.
  3. Provider adapters with explicit rate limits, circuit breakers, response cache (`api_response_cache`), request deduplication, provenance isolation (`product_source_records`), and unknown barcode queue (`barcode_unknown_queue`).
  4. Owner/Admin Integrations & Telemetry Dashboard (`BarcodeIntegrationsDashboard.tsx`).

---

## 2. Phase 2 & 3: Verified Provider Research & Licensing Matrix

| Provider | Endpoint | Auth | Verified Limits / Quotas | License & Class | Commercial Use |
|---|---|---|---|---|---|
| **Open Food Facts** | `https://world.openfoodfacts.org/api/v2/product/{code}.json` (`in.openfoodfacts.org` for India) | Custom `User-Agent` | ~15–30 prod req/min per IP (no bulk API scraping) | **Class B** — ODbL 1.0 / DbCL / CC-BY-SA | Permitted with attribution; adapted datasets require ODbL share-alike |
| **Open Beauty Facts** | `https://world.openbeautyfacts.org/api/v2/product/{code}.json` | Custom `User-Agent` | ~15–30 req/min per IP | **Class B** — ODbL 1.0 / DbCL / CC-BY-SA | Permitted with attribution |
| **Open Products Facts** | `https://world.openproductsfacts.org/api/v2/product/{code}.json` | Custom `User-Agent` | ~15–30 req/min per IP | **Class B** — ODbL 1.0 / DbCL / CC-BY-SA | Permitted with attribution |
| **Open Pet Food Facts** | `https://world.openpetfoodfacts.org/api/v2/product/{code}.json` | Custom `User-Agent` | ~15–30 req/min per IP | **Class B** — ODbL 1.0 / DbCL / CC-BY-SA | Permitted with attribution |
| **openFDA Drug NDC** | `https://api.fda.gov/drug/ndc.json` | Optional `api_key` | 1,000/day keyless; 120,000/day with free key (240/min) | **Class A** — U.S. Federal Public Domain | Permitted; non-clinical disclaimer preserved |
| **NIH DailyMed** | `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json` | None | Fair-use pacing (~0.5s recommended) | **Class A** — U.S. Federal Public Domain | Permitted; non-clinical disclaimer preserved |
| **Wikidata (P3962)** | `https://query.wikidata.org/sparql` | Custom `User-Agent` | 60s query timeout, ~5 concurrent requests/IP | **Class A** — CC0 1.0 Public Domain | Permitted |
| **Open Library** | `https://openlibrary.org/api/books?bibkeys=ISBN:...` | Custom `User-Agent` | 1 req/s (3 req/s with `User-Agent`) | **Class D** — Public-good non-bulk API policy | Disabled by default (`BARCODE_ENABLE_OPEN_LIBRARY=true` opt-in) |
| **Google Books API v1** | `https://www.googleapis.com/books/v1/volumes?q=isbn:...` | `key` required | ~1,000/day free quota | **Class D** — Google Books ToS restricts paid apps without agreement | Disabled unless `GOOGLE_BOOKS_COMMERCIAL_APPROVED=true` |
| **UPCitemdb** | `.../prod/trial/lookup` or `.../prod/v1/lookup` | Trial keyless / Paid `user_key` | Trial: 100/day (6/min); Paid DEV/PRO higher | **Class C / E** — Trial is evaluation-only | Disabled unless `UPCITEMDB_API_KEY` or explicit trial opt-in |
| **Barcode Lookup v3** | `https://api.barcodelookup.com/v3/products` | `?key=...` required | 100/min; 5,000–500,000/mo paid | **Class E** — Paid Commercial ($99/mo+) | Permitted with paid key (`BARCODE_LOOKUP_API_KEY`) |
| **EAN-Search** | `https://api.ean-search.org/api` | `?token=...` required | 100–300,000/mo paid | **Class E** — Paid Commercial (€19/mo+) | Permitted with paid token (`EAN_SEARCH_API_KEY`) |
| **Go-UPC v1** | `https://go-upc.com/api/v1/code/{code}` | `Authorization: Bearer` | 2 req/sec; 5,000–450,000/mo paid (404s exempt) | **Class E** — Paid Commercial ($74.95/mo+) | Permitted with paid key (`GO_UPC_API_KEY`) |
| **OpenGTINDB** | `https://opengtindb.org` | UserID | Read-only degraded mode | **Class C** — GNU FDL | Not enabled automatically |
| **Verified by GS1** | `https://www.gs1.org/services/verified-by-gs1` | Enterprise MO API | ~30/day web spot checks; MO contract for API | **Class F** — Enterprise GS1 MO license | Requires GS1 India / US Data Hub contract |
| **GS1 GEPIR / Brocade.io / Datakick / Outpan** | — | — | Retired / Stalled | **Class G** — Discontinued / Unmaintained | Do not query |

---

## 3. Database Migration & Deployment (`128_universal_barcode_database_engine.sql`)

Apply [128_universal_barcode_database_engine.sql](file:///d:/Projects/Quiker-Ecosystem/Quiker-ERP/supabase/migrations/128_universal_barcode_database_engine.sql) after Migrations `124`–`127` are applied.

### Read-Only Preflight Verification SQL

```sql
SELECT
  to_regclass('public.stores') IS NOT NULL AS has_stores,
  to_regclass('public.products') IS NOT NULL AS has_products,
  to_regclass('public.product_barcodes') IS NOT NULL AS has_product_barcodes,
  to_regclass('public.catalogue_products') IS NOT NULL AS has_catalogue_products,
  to_regclass('public.catalogue_product_barcodes') IS NOT NULL AS has_catalogue_product_barcodes;
```

### Post-Migration Verification SQL

```sql
SELECT source_code, license_class, commercial_allowed, status
FROM public.product_sources
ORDER BY license_class, source_code;

SELECT provider_id, enabled, priority, per_minute_limit, daily_limit
FROM public.api_provider_configs
ORDER BY priority;
```

---

## 4. Backend API Endpoints

All routes are mounted under both `/api/v1` and `/api` and require Bearer JWT authentication + RBAC authorization:

| Method | Path | Roles | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/barcode/:code` | Owner, Admin, Manager, Cashier, Inventory Staff, Packer | Look up barcode (Org Inventory -> Global Catalog -> Cache -> Eligible External APIs) |
| `POST` | `/api/v1/barcode/lookup` | Owner, Admin, Manager, Cashier, Inventory Staff, Packer | Structured lookup with optional `industry`, `category`, `format_hint`, `bypass_cache` |
| `GET` | `/api/v1/products/barcode/:code` | Owner, Admin, Manager, Cashier, Inventory Staff | Unified barcode resolution under `/products` |
| `GET` | `/api/v1/products/search` | Owner, Admin, Manager, Cashier, Inventory Staff | Combined store product search |
| `POST` | `/api/v1/barcode/manual-registration` | Owner, Admin, Manager, Inventory Staff | Manual unknown barcode registration + optional batch + optional catalogue submission |
| `GET` | `/api/v1/barcode/history` | Owner, Admin, Manager, Cashier, Inventory Staff | Store-scoped barcode lookup audit log |
| `GET` | `/api/v1/barcode/unknown` | Owner, Admin, Manager, Inventory Staff | Store-scoped queue of unmatched barcodes |
| `GET` | `/api/v1/barcode/providers` | Owner, Admin, Manager | Provider compatibility matrix & runtime status |
| `GET` | `/api/v1/integrations` & `/integrations/status` | Owner, Admin, Super Admin | Admin Integration Dashboard KPI telemetry, provider health & quota view |
| `PATCH` | `/api/v1/integrations/providers/:providerId` | Owner, Admin, Super Admin | Enable or disable individual barcode providers safely |
