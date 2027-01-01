# QUIKER ERP — Automotive Spare Parts Barcode Identification Module

**Migration:** `supabase/migrations/129_automotive_spare_parts_barcode_module.sql`  
**Backend Routes:** `/api/v1/automotive/*`  
**Frontend View:** `src/components/Automotive/AutomotivePartsView.tsx` (`activeView = 'automotive-parts'`)

---

## 1. Supported Automotive Categories (All 16)

1. `Motorcycle Spare Parts`
2. `Scooter Spare Parts`
3. `Bike Accessories`
4. `Car Spare Parts`
5. `Truck & Bus Parts`
6. `Tractor & Agricultural Vehicle Parts`
7. `Engine Components`
8. `Brake Systems`
9. `Clutch Components`
10. `Filters & Bearings`
11. `Batteries`
12. `Tyres & Tubes`
13. `Electrical Components`
14. `Lubricants`
15. `Body Parts`
16. `OEM & Aftermarket Accessories`

---

## 2. Verified FREE vs PAID vs Reference-Only Data Sources Matrix

| Source | Classification | Official Base Endpoint | Auth | Free Quota / Rate Limits | Commercial Usage | Attribution / Redistribution | Actual Scope & Limitations |
|---|---|---|---|---|---|---|---|
| **QUIKER Automotive Catalog & Store Inventory** (`quiker_auto_catalog`) | **A — Free & Internal** | `internal://supabase` | Authenticated Tenant JWT | Unlimited indexed PostgreSQL queries | Yes | Internal tenant isolation + verified shared reference | Supports barcode, normalized OEM number, MPN, cross-reference & verified vehicle fitment |
| **NHTSA vPIC API** (`nhtsa_vpic`) | **A — Free Open Public API** | `https://vpic.nhtsa.dot.gov/api/vehicles` | None (keyless) | No hard daily quota; recommended ~1,000–2,000 req/min smooth; large bulk off-peak | Yes (U.S. Gov Public Open Data) | U.S. DOT NHTSA attribution recommended; public domain data | **Vehicle/VIN/Make/Model & NHTSA equipment/safety parts registry ONLY (`isPartsBarcodeDatabase: false`). Does NOT provide retail spare-parts barcode lookups.** |
| **Open Products Facts** (`open_products_facts`) | **B — Free with Attribution** | `https://world.openproductsfacts.org/api/v2/product/{barcode}.json` | None (`User-Agent` required) | ~20 req/min soft policy | Yes (ODbL 1.0) | Mandatory attribution under ODbL 1.0; image rights vary (CC-BY-SA / fair use) | Sparse spare-parts coverage; mostly consumer packaged lubricants/accessories; no OEM fitment tables |
| **Wikidata SPARQL** (`wikidata`) | **A — Free Open Structured Data** | `https://query.wikidata.org/sparql` | None (`User-Agent` required) | 60s query timeout, ~5 concurrent req/IP | Yes (CC0 1.0 Public Domain) | CC0 public domain (attribution appreciated) | Entity/GTIN (`wdt:P3962`) & manufacturer reference; minimal Indian aftermarket SKU coverage |
| **UPCitemdb** (`upcitemdb`) | **C/E — Evaluation Free / Paid Commercial** | `https://api.upcitemdb.com/prod/trial/lookup` (Trial) / `/prod/v1/lookup` (Paid) | Trial: None / Paid: `user_key` | Trial: strictly `100/day`, `6/min` | **Trial is evaluation-only; commercial requires paid DEV/PRO plan** | Per UPCitemdb commercial license | Packaged retail lubricants/batteries/accessories only; no vehicle compatibility matrix |
| **EAN-Search** (`ean_search`) | **E — Paid Commercial API** | `https://api.ean-search.org/api` | API token | Paid subscription required (`€19/mo+`) | Paid plan only | Per EAN-Search license | General retail GTIN metadata only; no Indian OEM EPC cross-references |
| **Autorox API** (`autorox_api`) | **E — Commercial Partner API (Dormant Adapter)** | Configured via `AUTOROX_API_BASE_URL` | `AUTOROX_API_KEY` | Custom partner quote (`SparesCatalog` 500k+ / `VehicleCatalog` 25k+) | Commercial contract required | Commercial Partner Terms | **No free public API.** `AutoroxAdapter` stays inactive (`executed: false`) until commercial credentials are configured |
| **TecDoc / TecAlliance** (`tecdoc_web_service`) | **E — Commercial EPC License (Dormant Adapter)** | Configured via `TECDOC_SERVICE_URL` | `TECDOC_API_KEY` + `TECDOC_PROVIDER_ID` | Annual commercial license + IP/provider contract | Commercial contract required | Strict TecAlliance data redistribution rules | **No free public API.** `TecDocAdapter` stays inactive (`executed: false`) until commercial credentials are configured |
| **Indian OEM Catalogs** (`indian_oem_reference`: Hero MotoCorp, Honda, Bajaj, TVS, Royal Enfield, Suzuki, Yamaha, Maruti Suzuki, Tata Motors, Mahindra) | **F — Proprietary Reference Only** | `internal://oem-reference` | Authorized dealer portals only | **Zero official free public REST APIs** | Proprietary manufacturer IP | Unauthorized scraping disabled | Seeded as manufacturer taxonomy + shop/distributor PDF/manual entries (`status: reference_only`) |

---

## 3. PostgreSQL Schema (`supabase/migrations/129_automotive_spare_parts_barcode_module.sql`)

All 11 automotive tables created additively and linked cleanly to `public.products(id)`, `public.catalogue_products(id)`, and `public.stores(id)`:

- `public.automotive_data_sources`
- `public.automotive_brands`
- `public.automotive_manufacturers`
- `public.automotive_vehicle_models`
- `public.automotive_vehicle_variants`
- `public.automotive_parts` (`product_id -> public.products(id)`, `catalogue_product_id -> public.catalogue_products(id)`)
- `public.automotive_part_barcodes`
- `public.automotive_oem_numbers`
- `public.automotive_cross_references`
- `public.automotive_vehicle_fitments`
- `public.automotive_part_images`

### Preflight Verification Query (Read-Only)
```sql
SELECT
  to_regclass('public.stores') AS stores_ok,
  to_regclass('public.products') AS products_ok,
  to_regclass('public.catalogue_products') AS catalogue_ok,
  to_regclass('public.automotive_parts') AS auto_parts_existing;
```

### Post-Migration Verification Query (Read-Only)
```sql
SELECT source_code, is_free_api, commercial_allowed, status
FROM public.automotive_data_sources
ORDER BY source_code;

SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public' AND tablename LIKE 'automotive_%'
ORDER BY tablename;
```

---

## 4. API Endpoints (`/api/v1/automotive/*`)

- `GET /api/v1/automotive/sources` — Live capabilities + configured status for free vs paid providers, all 16 categories & manufacturer directory.
- `GET /api/v1/automotive/manufacturers` — Automotive categories & reference manufacturer list.
- `POST /api/v1/automotive/lookup` — 12-step barcode / OEM / MPN / manufacturer / keyword lookup engine.
- `GET /api/v1/automotive/barcode/:code` — Direct barcode lookup.
- `GET /api/v1/automotive/search?q=&oem=&mpn=&manufacturer=&category=` — Multi-field automotive search.
- `POST /api/v1/automotive/parts` — Manual registration of automotive part, OEM/MPN, cross-references, compatible vehicles, supplier, and optional shop pricing/stock (`products` link).
- `GET /api/v1/automotive/vin/:vin` — Free NHTSA vPIC `DecodeVinValues` vehicle decoder (`isPartsBarcodeDatabase: false`).
- `GET /api/v1/automotive/vehicles/:make/models?year=` — Free NHTSA vPIC `GetModelsForMake` / `GetModelsForMakeYear`.
- `GET /api/v1/automotive/nhtsa-parts?type=&manufacturer=` — Free NHTSA vPIC `GetParts` manufacturer safety equipment registry.
