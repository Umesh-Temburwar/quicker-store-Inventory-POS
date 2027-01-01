# QUIKER ERP — Complete Universal Barcode Database Integration Audit

**Audit Date:** 2027-01-01  
**Repository:** `d:\Projects\Quiker-Ecosystem\Quiker-ERP` (`feat/quiker-multi-business-onboarding`, `HEAD = a0a882c`)  
**Scope:** Backend Express API, Provider Adapters, PostgreSQL / Supabase Migrations (Phase 102–129), Environment Configuration, Frontend Scanning & POS/Inventory Flows, Automotive Module, and Automated + Live Probes.  
**Audit Policy:** Read-only code, SQL, environment presence (`SET`/`UNSET` only — zero secrets exposed), automated tests, and non-destructive HTTP checks.

---

## Executive Answer: Why Barcode Lookups Currently Show "Not Available"

**No — NOT all barcode databases are actively working end-to-end in QUIKER.**  
While **13 external barcode adapters**, **1 internal catalog adapter**, and **3 automotive adapters** exist in backend TypeScript code, **only 2 external APIs (`Open Food Facts` and `NHTSA vPIC`) returned verified live positive payloads during direct backend HTTP probes**, several providers are **disabled, unconfigured/paid, reference-only, or discontinued**, and **3 critical runtime blockers break live frontend-to-backend lookups right now**:

1. **Production Backend Missing (`HTTP 404 ROUTE_NOT_FOUND`):** Live checks on `https://yogeshwari-dairy-shop-inventory-system.onrender.com/api/v1/barcode/providers` and `/api/v1/automotive/sources` returned **`404 ROUTE_NOT_FOUND`**. Commits `a3212d1` (Phase 128), `61548e7` (Phase 129), `e26b553`, and `a0a882c` exist only locally on `feat/quiker-multi-business-onboarding` and have **never been pushed/deployed to Render or Vercel**.
2. **Broken Express Role Resolution (`authMiddleware.ts:93-105` -> HTTP `403` Silently Masked as "Not Found"):** When the browser calls `/api/v1/barcode/lookup` locally, `server/src/middleware/authMiddleware.ts` verifies the user JWT via `supabaseClient.auth.getUser(token)` (`line 83`), then queries `public.profiles` using `supabaseClient` **without forwarding the user's JWT or using a service role** (`line 94`). Under RLS-hardened `public.profiles`, that query fails/returns empty, so `line 103` silently assigns `role: 'customer'`. `barcodeRoutes.ts:56` (`requireRole('admin', 'owner', 'manager', 'cashier', ...)`) rejects `'customer'` with **HTTP `403`**, and `src/lib/barcodeService.ts:497` (`if (!res.ok) return { found: false }`) swallows the `403` error and renders **"not found / not available"**.
3. **Missing `SUPABASE_SERVICE_ROLE_KEY` in `server/.env` (`server/src/config/supabase.ts:16-24`):** `SUPABASE_SERVICE_ROLE_KEY` is **UNSET** in `server/.env`. Therefore `supabaseAdmin` silently falls back to `supabaseClient` (anonymous `anonKey`). In live local runs, backend queries to `catalogue_products` (`HTTP 401`, `42501`), `products`, `product_barcodes`, and inserts to `api_response_cache`, `barcode_lookup_logs`, `barcode_unknown_queue`, `product_source_records`, and `automotive_parts` fail under RLS and are swallowed by `try { ... } catch {}`.

---

## 1. Summary Counts (23 Audited Sources across Phase 128 + Phase 129)

| Metric | Count | Details |
|---|---:|---|
| **Total providers discovered** | **23** | 18 in Phase 128 (`providerRegistry.ts` + SQL `product_sources`) + 5 automotive entries in Phase 129 (`automotiveBarcodeLookupService.ts` + SQL `automotive_data_sources`) |
| **Working live HTTP adapters verified with positive hit (`IMPLEMENTED & VERIFIED`)** | **2** | `open_food_facts` (HTTP 200 `"Nutella"`), `nhtsa_vpic` (HTTP 200 `"HONDA Accord 2003"` — VIN/vehicle specs only, NOT spare-part barcodes) |
| **Implemented adapters reachable over HTTP, live miss on probe codes (`IMPLEMENTED BUT NOT VERIFIED`)** | **6** | `open_beauty_facts`, `open_products_facts`, `open_pet_food_facts`, `wikidata`, `openfda_ndc`, `dailymed` (all unit-tested with mocked `fetch`; live positive hit not yet proven) |
| **Partially implemented / runtime-blocked (`PARTIALLY IMPLEMENTED`)** | **2** | `internal_catalog` (frontend RPC works; Express backend blocked by `authMiddleware` + missing `SUPABASE_SERVICE_ROLE_KEY`), `quiker_auto_catalog` (works in-memory tests; live DB blocked by missing `SUPABASE_SERVICE_ROLE_KEY`) |
| **Disabled by default (`DISABLED`)** | **2** | `open_library` (`BARCODE_ENABLE_OPEN_LIBRARY` unset, non-commercial), `google_books` (`GOOGLE_BOOKS_API_KEY` & `GOOGLE_BOOKS_COMMERCIAL_APPROVED` unset) |
| **Paid / commercial license required (`PAID / LICENSE REQUIRED`)** | **7** | `upcitemdb` (`UPCITEMDB_API_KEY` unset; evaluation-only 100/day trial), `barcode_lookup`, `ean_search`, `go_upc`, `verified_by_gs1`, `autorox_api`, `tecdoc_web_service` |
| **Configuration-only in SQL/matrix without adapter (`CONFIGURED ONLY`)** | **1** | `opengtindb` (plus `verified_by_gs1` & `indian_oem_reference` have no HTTP adapters) |
| **Missing / non-API (`NOT IMPLEMENTED`)** | **1** | `indian_oem_reference` (Hero, Honda, Bajaj, TVS, Royal Enfield, Suzuki, Yamaha, Maruti, Tata, Mahindra — proprietary catalogs with zero official free public APIs) |
| **Discontinued / unavailable (`DISCONTINUED / UNAVAILABLE`)** | **2** | `gepir` (retired by GS1), `brocade_io` (stalled/unmaintained) |

---

## 2. Complete Provider Comparison Table

> **Note on "Test Result":** Existing automated tests (`server/src/__tests__/universal_barcode_engine.test.ts` and `automotive_barcode_module.test.ts`) stub `global.fetch` with mocks (`vi.stubGlobal`). Live HTTP results below come from non-destructive CLI probes executed directly against the adapters (`audit_probe.ts`).

| Provider | API Adapter | Real API Call | Auth | Status | Category Support | Test Result |
|---|---|---|---|---|---|---|
| **Internal QUIKER Catalog** (`internal_catalog`) | Yes (`lookupOrganizationInventory`, `lookupGlobalCatalogue` in `barcodeLookupService.ts:154-396`) & Frontend RPC `fn_lookup_global_product` (`src/lib/barcodeService.ts:171`) | Yes (Supabase PostgREST/RPC) | JWT (`auth.uid()`) / `SUPABASE_SERVICE_ROLE_KEY` (UNSET in `server/.env`) | **PARTIALLY IMPLEMENTED** | All categories (Store + State Shared Catalogue) | Mocked/unit pass; frontend RPC works in browser; backend Express lookup **BLOCKED** (missing `SUPABASE_SERVICE_ROLE_KEY` & `authMiddleware` role bug) |
| **Open Food Facts** (`open_food_facts`) | Yes (`OpenFoodFactsAdapter` in `openFactsAdapter.ts:144`) | Yes (`https://world.openfoodfacts.org/api/v2/product/{code}.json`, `in.openfoodfacts.org` for IN) | None (custom `User-Agent`) | **IMPLEMENTED & VERIFIED** | `grocery`, `food`, `dairy`, `restaurant`, `general_retail`, `wholesale` | Unit mocked PASS; **Live probe `3017620422003` -> HTTP 200 `"Nutella"`** |
| **Open Beauty Facts** (`open_beauty_facts`) | Yes (`OpenBeautyFactsAdapter` in `openFactsAdapter.ts`) | Yes (`https://world.openbeautyfacts.org/api/v2/product/{code}.json`) | None (custom `User-Agent`) | **IMPLEMENTED BUT NOT VERIFIED** | `cosmetics`, `pharma`, `general_retail` | Unit code exists; Live probe `3600541145757` -> HTTP 404 (not in DB) |
| **Open Products Facts** (`open_products_facts`) | Yes (`OpenProductsFactsAdapter` in `openFactsAdapter.ts`) | Yes (`https://world.openproductsfacts.org/api/v2/product/{code}.json`) | None (custom `User-Agent`) | **IMPLEMENTED BUT NOT VERIFIED** | `household`, `electronics`, `hardware`, `clothing`, `stationery`, `toys`, `sports`, `agriculture`, `industrial`, `auto_parts`, `wholesale`, `general_retail` | Mocked unit PASS; Live probe `3256540001305` -> HTTP 404 |
| **Open Pet Food Facts** (`open_pet_food_facts`) | Yes (`OpenPetFoodFactsAdapter` in `openFactsAdapter.ts`) | Yes (`https://world.openpetfoodfacts.org/api/v2/product/{code}.json`) | None (custom `User-Agent`) | **IMPLEMENTED BUT NOT VERIFIED** | `pet_food`, `grocery` | Unit code exists; Live probe `7613035116481` -> HTTP 404 |
| **Wikidata GTIN (`P3962`)** (`wikidata`) | Yes (`WikidataAdapter` in `wikidataAdapter.ts:8-81`) | Yes (`https://query.wikidata.org/sparql`) | None (custom `User-Agent`) | **IMPLEMENTED BUT NOT VERIFIED** | `books`, `electronics`, `auto_parts`, `hardware`, `clothing`, `toys`, `sports`, `agriculture`, `industrial`, `grocery`, `general_retail` | Mocked unit PASS; Live probe `3017620422003` -> HTTP 200 (0 bindings) |
| **openFDA NDC** (`openfda_ndc`) | Yes (`OpenFdaNdcAdapter` in `pharmaAdapters.ts:36-132`) | Yes (`https://api.fda.gov/drug/ndc.json`) | Optional `OPENFDA_API_KEY` (UNSET -> 1,000/day keyless) | **IMPLEMENTED BUT NOT VERIFIED** | `pharma` (only triggered on NDC-like 12/13-digit prefix `3...`/`03...` or `pharma` hint) | Mocked unit PASS; Live probe `030069421030` -> HTTP 404 (`found: false`) |
| **DailyMed** (`dailymed`) | Yes (`DailyMedAdapter` in `pharmaAdapters.ts:134-188`) | Yes (`https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json`) | None | **IMPLEMENTED BUT NOT VERIFIED** | `pharma` (only triggered on NDC prefix or `pharma` hint) | Unit code exists; Live probe `030069421030` -> HTTP 200 empty (`found: false`) |
| **Open Library** (`open_library`) | Yes (`OpenLibraryAdapter` in `booksAdapters.ts:1-69`) | Yes (`https://openlibrary.org/api/books`) | `BARCODE_ENABLE_OPEN_LIBRARY=true` required (UNSET) | **DISABLED** | `books`, `stationery` | Disabled by default (`non_commercial_restricted`, `commercialAllowed: false`) |
| **Google Books** (`google_books`) | Yes (`GoogleBooksAdapter` in `booksAdapters.ts:71-144`) | Yes (`https://www.googleapis.com/books/v1/volumes`) | `GOOGLE_BOOKS_API_KEY` UNSET & `GOOGLE_BOOKS_COMMERCIAL_APPROVED` UNSET | **DISABLED** | `books`, `stationery` | Skipped in tests (`API credentials not configured`) |
| **UPCitemdb** (`upcitemdb`) | Yes (`UPCitemdbAdapter` in `commercialAdapters.ts:1-66`) | Yes (`/prod/trial/lookup` or `/prod/v1/lookup`) | `UPCITEMDB_API_KEY` UNSET, `UPCITEMDB_ENABLE_TRIAL` UNSET | **PAID / LICENSE REQUIRED** | `general_retail`, `electronics`, `hardware`, `auto_parts`, `clothing`, `toys`, `sports`, `stationery` | Skipped unless opted in; free trial restricted to evaluation (100/day, 6/min) |
| **Barcode Lookup v3** (`barcode_lookup`) | Yes (`BarcodeLookupAdapter` in `commercialAdapters.ts:68-120`) | Yes (`https://api.barcodelookup.com/v3/products`) | `BARCODE_LOOKUP_API_KEY` UNSET | **PAID / LICENSE REQUIRED** | `general_retail`, `electronics`, `hardware`, `auto_parts`, `clothing`, `books`, `toys`, `sports`, `cosmetics`, `industrial` | Not live-tested (requires paid subscription `$99/mo+`) |
| **EAN-Search** (`ean_search`) | Yes (`EANSearchAdapter` in `commercialAdapters.ts:122-171`) | Yes (`https://api.ean-search.org/api`) | `EAN_SEARCH_API_KEY` UNSET | **PAID / LICENSE REQUIRED** | `general_retail`, `electronics`, `hardware`, `auto_parts`, `books`, `industrial` | Not live-tested (no permanent free API tier, `€19/mo+`) |
| **Go-UPC v1** (`go_upc`) | Yes (`GoUPCAdapter` in `commercialAdapters.ts:173-226`) | Yes (`https://go-upc.com/api/v1/code/{code}`) | `GO_UPC_API_KEY` UNSET | **PAID / LICENSE REQUIRED** | `general_retail`, `electronics`, `hardware`, `auto_parts`, `clothing`, `books`, `toys`, `sports` | Not live-tested (requires paid subscription `$74.95/mo+`) |
| **OpenGTINDB** (`opengtindb`) | No adapter class | No HTTP client implemented | UserID required (no key env var implemented) | **CONFIGURED ONLY** | `general_retail` (`providerRegistry.ts:363-381`, SQL `product_sources`) | Read-only degraded; not executed in lookup |
| **Verified by GS1** (`verified_by_gs1`) | No adapter class | No HTTP client implemented | GS1 MO Enterprise License required | **PAID / LICENSE REQUIRED** | `general_retail`, `grocery`, `pharma` (`providerRegistry.ts:382-400`) | Matrix metadata only; public web portal capped at manual lookups |
| **GS1 GEPIR** (`gepir`) | No adapter class | Blocked (never called) | N/A | **DISCONTINUED / UNAVAILABLE** | None (`providerRegistry.ts:401-419`) | Retired by GS1; replaced by Verified by GS1 |
| **Brocade.io** (`brocade_io`) | No adapter class | Blocked (never called) | N/A | **DISCONTINUED / UNAVAILABLE** | None (`providerRegistry.ts:420-437`) | Stalled/unmaintained; disabled |
| **QUIKER Automotive Catalog** (`quiker_auto_catalog`) | Yes (`AutomotiveBarcodeLookupService` in `automotiveBarcodeLookupService.ts`) | Supabase / in-memory fallback (`inMemoryParts`) | `SUPABASE_SERVICE_ROLE_KEY` UNSET in `server/.env` | **PARTIALLY IMPLEMENTED** | All 16 automotive categories | In-memory + Supertest API tests PASS (`7/7`); live Supabase DB queries blocked without service key & Render deploy |
| **NHTSA vPIC** (`nhtsa_vpic`) | Yes (`nhtsaVpicAdapter.ts:34-127`) | Yes (`https://vpic.nhtsa.dot.gov/api/vehicles/...`) | None (keyless U.S. DOT open data) | **IMPLEMENTED & VERIFIED** | Vehicle VIN / Make / Model / Safety Equipment (`isPartsBarcodeDatabase: false`) | Mocked unit PASS; **Live probe VIN `1HGCM82633A004352` -> `HONDA Accord 2003`** |
| **Autorox API** (`autorox_api`) | Scaffold (`AutoroxAdapter` in `commercialAutoAdapters.ts:21-106`) | Yes when env set (`{baseUrl}/spares/lookup`) | `AUTOROX_API_KEY` & `AUTOROX_API_BASE_URL` UNSET | **PAID / LICENSE REQUIRED** | Car/Indian spares (`500k+`), Vehicle fitment | Dormant (`executed: false` in live mode; mocked unit PASS) |
| **TecDoc / TecAlliance** (`tecdoc_web_service`) | Scaffold (`TecDocAdapter` in `commercialAutoAdapters.ts:112-200`) | Yes when env set (`POST {serviceUrl}`) | `TECDOC_API_KEY`, `TECDOC_PROVIDER_ID`, `TECDOC_SERVICE_URL` UNSET | **PAID / LICENSE REQUIRED** | Automotive EPC spares, OEM, Barcode, Fitment | Dormant (`executed: false`) |
| **Indian OEM Reference Catalogs** (`indian_oem_reference`) | Reference list only (`REFERENCE_INDIAN_OEM_MANUFACTURERS`, `automotiveBarcodeLookupService.ts:56-72`) | None (no official free REST APIs exist) | Proprietary manufacturer portals | **NOT IMPLEMENTED** | Hero, Honda, Bajaj, TVS, Royal Enfield, Suzuki, Yamaha, Maruti Suzuki, Tata, Mahindra | Seeded taxonomy only; unauthorized scraping blocked |

---

## 3. Detailed Provider Technical Verification (Timeout, Retry, Cache, Attribution)

### Shared Policy Engine (`server/src/services/barcode/adapters/baseAdapter.ts:199-344`)
- **HTTP Timeout:** Uses `AbortController` defaulting to `4500ms` (`getTimeoutMs()`, `line 73`), overridable via `BARCODE_PROVIDER_TIMEOUT_MS`.
- **Retries:** Exponential backoff `150ms * 2^attempt`, `maxRetries = 1` on `5xx`, network errors, or timeouts (`lines 229, 288-292`). Wikidata overrides `maxRetries: 0` (`wikidataAdapter.ts:44`).
- **Rate Limiter (`server/src/services/barcode/rateLimiter.ts:36-160`):** Enforces per-minute, daily, monthly, and `Retry-After` cooldown windows **in memory only** (`this.store = new Map()`). Resets completely on every server restart; **never reads or writes `public.api_rate_limits`**.
- **Circuit Breaker (`server/src/services/barcode/circuitBreaker.ts`):** Opens per-provider circuit after repeated retryable failures (`UNAVAILABLE`/`TIMEOUT`), checked inside `checkAvailability()` (`baseAdapter.ts:121`).
- **Caching (`server/src/services/barcode/cacheStore.ts:8-142`):** Dual LRU memory (`maxEntries = 2000`, inflight request deduplication) + PostgreSQL `api_response_cache`. *Live DB persistence silently fails without `SUPABASE_SERVICE_ROLE_KEY`.*
- **Attribution & Licensing (`providerRegistry.ts` & `barcodeLookupService.ts:550-575`):** Preserves `source`, `source_url`, `source_license`, and separate `product_source_records` rows so incompatible licenses (e.g., ODbL vs proprietary) are kept separated.
- **Matching & Variant Safety (`matchingEngine.ts:80-216`):** Detects pack-size conflicts (`extractPackSize`: e.g., `500 ml` vs `1 L` produces `conflictingRecords` rather than merging) and computes `calculateSourceConfidence()`.

---

## 4. Automotive Spare Parts Audit (Section 3 Requirements)

| Requirement | Actual Status in Codebase | Reference & Caveat |
|---|---|---|
| **EAN / UPC / GTIN** | Implemented (`AutomotiveBarcodeLookupService.lookupAutomotivePart` + GTIN parser) | `server/src/services/automotive/automotiveBarcodeLookupService.ts:255-395` |
| **OEM Part Number & Normalization** | Implemented (`normalizePartOrOemNumber`: `17220-5R0-008` == `172205R0008`), dedicated `automotive_oem_numbers` table | `automotiveBarcodeLookupService.ts:17-19`, `129_automotive_spare_parts_barcode_module.sql:232-243` |
| **Manufacturer Part Number (MPN) & Cross-References** | Implemented (`normalized_part_number`, `automotive_cross_references` table & UI builder) | `129_automotive_spare_parts_barcode_module.sql:245-256` |
| **Brand & Manufacturer** | Implemented (`automotive_brands`, `automotive_manufacturers` seeded with 21 OEM/aftermarket/tyre/lube/tractor makers) | `129_automotive_spare_parts_barcode_module.sql:87-125` |
| **Vehicle Make, Model, Year, Engine Variant, Fitment** | Implemented in schema (`automotive_vehicle_models`, `automotive_vehicle_variants`, `automotive_vehicle_fitments`) + NHTSA vPIC VIN/Make/Model endpoints + Manual UI builder | Free NHTSA vPIC covers **vehicle identification only** (`isPartsBarcodeDatabase: false`). Free external barcode APIs (`Open Products Facts`, `Wikidata`) return `compatible_vehicles: []` and almost no OEM spare-part barcode coverage |
| **Product Images & Supplier Info** | Implemented (`automotive_part_images`, `image_url`, `supplier_name`, purchase/selling price, opening stock in `POST /api/v1/automotive/parts`) | Live PostgreSQL writes blocked while `SUPABASE_SERVICE_ROLE_KEY` is UNSET |

**Verdict on Automotive Coverage:** Free public APIs do **NOT** provide a working aftermarket spare-parts barcode + vehicle fitment EPC database. QUIKER properly avoids fabricating fitments (`compatible_vehicles: []`), provides free VIN decoding via NHTSA vPIC, provides dormant commercial adapters (`AutoroxAdapter`, `TecDocAdapter`), and relies on store/distributor manual entry (`POST /api/v1/automotive/parts`) until a commercial EPC license is supplied.

---

## 5. End-to-End Barcode Flow Trace & Broken Connections

Tracing the real path when a user scans or types a barcode in Quiker ERP:

1. **Scanner Capture:**
   - Camera / ML Kit / Photo / Manual / USB-BT HID -> `BarcodeScannerModal.tsx`, `ContinuousPosScannerModal.tsx`, `BillingCounter.tsx`, `BarcodeStockInModal.tsx`, `ProductList.tsx`.
   - Client-side validation (`validateBarcode`, `normalizeBarcodeInput`, `getBarcodeCandidates`) in `src/lib/barcodeService.ts`.
2. **Client-Side Internal Catalog Lookup (`src/lib/barcodeService.ts:171-395`):**
   - Calls Supabase RPC `fn_lookup_global_product` using the user's authenticated Supabase JWT (searches store `product_barcodes` -> `products` -> state-approved `catalogue_product_barcodes` -> `catalogue_products`), then legacy fallbacks (`product_barcodes`, `products`, `fn_search_product_by_barcode`, `product_catalogue`, partial `ilike`).
   - *Works today directly via Supabase RLS* for items already in store inventory or state shared catalogue.
3. **External Universal Engine Fallback (`src/lib/barcodeService.ts:426-567`):**
   - Calls `POST ${getApiBaseUrl()}/barcode/lookup`.
   - **BROKEN #1 (Production):** In production (`apiBase.ts:2,12`), `getApiBaseUrl()` targets `https://yogeshwari-dairy-shop-inventory-system.onrender.com/api/v1`, which returns **`404 ROUTE_NOT_FOUND`** because Phases 128–129 are not deployed.
   - **BROKEN #2 (Local Dev Without `VITE_BACKEND_URL`):** `vite.config.ts:11` defaults `/api` proxy target to the same Render URL unless `VITE_BACKEND_URL=http://localhost:5000` is set in `.env` (currently `VITE_BACKEND_URL` IS set locally).
   - **BROKEN #3 (Silent HTTP 403 Due to `authMiddleware.ts:93-105`):** Even when hitting `localhost:5000`, `authMiddleware` queries `public.profiles` via unauthenticated `supabaseClient`, fails RLS, downgrades `req.user.role` to `'customer'`, and triggers **HTTP `403`** on `/barcode/lookup` and `/automotive/*`. `barcodeService.ts:497` swallows non-`ok` HTTP responses and returns `{ found: false }`.
   - **BROKEN #4 (Backend Service Role Missing):** `server/.env` lacks `SUPABASE_SERVICE_ROLE_KEY`, so backend `supabaseAdmin` runs as `anon` and fails all RLS-protected DB lookups/cache writes/log writes (`api_response_cache`, `catalogue_products`, `product_source_records`, `barcode_lookup_logs`, `barcode_unknown_queue`, `automotive_parts`).
   - **BROKEN #5 (Client Timeout Mismatch):** `barcodeService.ts:479` aborts `/barcode/lookup` after **`5500ms`**, while external provider fan-out uses **`4500ms` per attempt × 2 retries (~9s)**; slow providers cause silent client abort -> `{ found: false }`.
   - **BROKEN #6 (Missing Industry/Store Context):** `searchProductByBarcodeOnline` (`barcodeService.ts:427`) calls `lookupBarcodeViaUniversalEngine(clean)` with **no `{ industry, category, storeId }`**, forcing fallback industry detection to `'general_retail'`.
4. **POS Billing Handling of External Matches:**
   - In `BillingCounter.tsx:903-926` and `ContinuousPosScannerModal.tsx:414-427`, external/catalogue results (`selling_price = 0`, `stock_quantity = 0`) cannot be added directly to a bill (correct financial behavior), but `ContinuousPosScannerModal.tsx:415-421` labels `ext-*` results with the generic message `"is out of stock (0 available)"` rather than identifying an external database match ready for quick Stock-In registration.

---

## 6. Database & Migration Audit (Phase 128 & 129)

Live PostgREST table probe (`task-2665`, read-only with anon key against `ENV.SUPABASE_URL`):
- **Tables Verified Present in Live Supabase DB:**
  - `public.product_sources` -> `HTTP 200 | []` (RLS enabled for `authenticated`)
  - `public.api_provider_configs` -> `HTTP 200 | []`
  - `public.api_response_cache` -> `HTTP 200 | []`
  - `public.barcode_lookup_logs` -> `HTTP 200 | []`
  - `public.barcode_unknown_queue` -> `HTTP 200 | []`
  - `public.automotive_parts` -> `HTTP 200 | []`
  - `public.automotive_data_sources` -> `HTTP 200 | []`
  - `public.catalogue_products` -> `HTTP 401` (`42501` privilege/RLS protected from anon)
- **Live Data Verification Status:** **`BLOCKED`** — `SUPABASE_SERVICE_ROLE_KEY` is UNSET in `server/.env`, so row counts and seeded contents inside `product_sources`, `api_provider_configs`, `automotive_data_sources`, `catalogue_products`, and `api_response_cache` could not be audited via service role.
- **Unused / Unwired SQL Tables & Config Gaps Found:**
  1. `public.api_rate_limits` (Migration 128:265-280): **Zero references in `server/src/`**; rate limits remain volatile in-memory only (`rateLimiter.ts`).
  2. `public.product_brands` & `public.product_images` (Migration 128:102-135): **Zero references in `server/src/`**; external lookups never populate them.
  3. `public.product_sources` (Migration 128:143-190): **Never queried by backend services**; backend reads hardcoded `PROVIDER_METADATA_MATRIX` (`providerRegistry.ts`).
  4. `public.api_provider_configs` (Migration 128:227-263): `toggleProviderConfig` writes updates (`barcodeLookupService.ts:1188`), **but server startup & `checkAvailability()` never load persisted flags from `api_provider_configs`**, so dashboard toggles reset on server restart!
  5. `public.catalogue_products` / `barcode_lookup_logs` / `barcode_unknown_queue` / `api_response_cache`: Code writes/reads via `supabaseAdmin`, which **silently fails when `SUPABASE_SERVICE_ROLE_KEY` is unset**.

---

## 7. Security & Licensing Findings

1. **`authMiddleware.ts:94` Profile RLS Bypass Failure (High/Functional + Auth Integrity):** Must never use unauthenticated `supabaseClient` to query `public.profiles`; requires per-request user JWT client (`Authorization: Bearer <token>`) or `supabaseAdmin` (with `SUPABASE_SERVICE_ROLE_KEY`), failing loudly (`503`) on DB misconfiguration rather than silently coercing roles to `'customer'`.
2. **`Open Library` & `Google Books` License Compliance:** Correctly disabled by default (`commercialAllowed: false`) so non-commercial book APIs are not hit silently in commercial SaaS traffic.
3. **`UPCitemdb` Trial Guard:** Correctly disabled by default unless `UPCITEMDB_API_KEY` or explicit `UPCITEMDB_ENABLE_TRIAL=true` is configured.
4. **No Secret Leakage:** `server/.env` contains no committed/exposed provider keys; `.gitignore` and git secret scan (`git grep`) confirmed zero leaked keys in tracked files.
5. **Commercial OEM / EPC Protection:** Autorox, TecDoc, Verified by GS1, and Indian OEM catalogs remain strictly dormant / reference-only with zero unauthorized scraping or fabricated outputs.

---

## 8. Prioritized Remediation Roadmap (Pending Approval)

1. **P0 — Fix `authMiddleware.ts` Role Resolution & Fail-Loud Handling:** Pass user JWT or use `supabaseAdmin` when resolving `public.profiles` role in `server/src/middleware/authMiddleware.ts:93-105`, and stop silently treating backend `401`/`403`/`5xx` as `{ found: false }` in `src/lib/barcodeService.ts:497`.
2. **P0 — Provision `SUPABASE_SERVICE_ROLE_KEY`:** Configure `SUPABASE_SERVICE_ROLE_KEY` in `server/.env` (local) and Render Environment Variables (production) so `supabaseAdmin` can read/write `catalogue_products`, `product_source_records`, `api_response_cache`, `barcode_lookup_logs`, `barcode_unknown_queue`, and `automotive_parts`.
3. **P0 — Deploy Backend & Frontend:** Push verified fixes to GitHub and deploy Render (`server/`) + Vercel (`src/`) so `/api/v1/barcode/*` and `/api/v1/automotive/*` are live instead of returning `404`.
4. **P1 — Fix Timeout & Store Context Forwarding:** Increase `lookupBarcodeViaUniversalEngine` client timeout in `src/lib/barcodeService.ts:479` from `5500ms` to `>= 9000ms` (or cap backend parallel wait budget cleanly at `4500ms`), and forward active `industry` + `storeId` from `searchProductByBarcodeOnline` & scanners.
5. **P1 — Persist Provider Toggles & Rate Limits in DB:** Load `api_provider_configs` on backend boot / lookup (`providerRegistry` hydration) and optionally persist `api_rate_limits`, `product_brands`, and `product_images` so SQL 128 tables are genuinely active.
6. **P2 — Commercial / Indian Barcode Coverage Expansion:** Indian FMCG barcodes have sparse coverage in Open Food Facts / Open Products Facts / Wikidata; evaluate commercial API keys (`EAN-Search` / `Barcode Lookup` / `Go-UPC`, or `Autorox` / `TecDoc` for auto parts) or bulk Indian dataset curation into `catalogue_products` for production stores.
