# ⚡ Quicker Store — Inventory, POS & Quick-Commerce ERP

> **Store Partner Platform (`quickerstore`)** • *Part of the Quicker Quick-Commerce Ecosystem*
> **Repository:** [`https://github.com/Umesh-Temburwar/quicker-store-Inventory-POS`](https://github.com/Umesh-Temburwar/quicker-store-Inventory-POS)

[![Version](https://img.shields.io/badge/Version-2.0.0--QuickerStore-emerald)](https://github.com/Umesh-Temburwar/quicker-store-Inventory-POS)
[![React](https://img.shields.io/badge/React-19-blue)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6)](https://www.typescriptlang.org/)
[![Express](https://img.shields.io/badge/Backend-Express%20API-000000)](./server)
[![Supabase](https://img.shields.io/badge/Database-Supabase%20PostgreSQL-3ECF8E)](https://supabase.com/)
[![Tests](https://img.shields.io/badge/Vitest-76%20Tests%20Passing-brightgreen)](#-testing--verification)

**Quicker Store** is a full-stack **Inventory Management, Counter POS Billing, FEFO Batch & Expiry Tracking, Retail ERP, and Quick-Commerce Order Fulfillment** platform built with React, TypeScript, Vite, Tailwind CSS, Node.js/Express, Supabase PostgreSQL, and Capacitor Android.

---

## 📑 Table of Contents

- [Core Capabilities](#-core-capabilities)
- [Quiker Retail V1](#-quiker-retail-v1)
- [Technology Stack](#-technology-stack)
- [System Architecture](#-system-architecture)
- [Repository Layout](#-repository-layout)
- [Installation & Local Setup](#-installation--local-setup)
- [Environment Configuration](#-environment-configuration)
- [Testing & Verification](#-testing--verification)
- [Deployment](#-deployment)
- [Documentation](#-documentation)

---

## 🚀 Core Capabilities

### 1. Inventory Management & Catalogue Separation
- **Master Catalogue vs. Live Stock:** Separates catalogue products (`public.products`, including PackSense India barcode imports) from physical store stock (`stock_quantity > 0`) and batch lots.
- **Fast Mobile-First Stock Controls:** Status filters (`In Stock`, `Low Stock`, `Expiring`, `Out of Stock`, `All`), brand filter bottom sheet, cascading category chips, and instant search by name or barcode.
- **Barcode Scanning & Stock-In:** Camera (`@zxing/browser`) and hardware/USB barcode scanning with synthetic audio beep feedback, quick stock-in/out steppers, and new product registration.
- **Supplier PDF, Tally XML & Labels:** OCR/PDF supplier bill parsing (`pdfjs-dist` + `tesseract.js`), TallyPrime XML export, and printable A4/thermal barcode label generation (`jsPDF`).
- **Catalog Media & Merchandising Sync:** Manage category images, product images, brand master logos (`BrandLogoManagerModal`), and promotional banners (`PromotionalBannersModal`) synchronized via Supabase Realtime.

### 2. Counter POS Billing & FEFO Deduction
- **2-Tab Mobile Counter UI:** `1. Products` (search, barcode scan, brand sheet, category row, loose-weight/gram calculator, ₹0 price guard) and `2. Bill` with a sticky live bill summary bar.
- **FEFO (First-Expired-First-Out):** Sales automatically deduct from earliest-expiring active batches while excluding expired stock.
- **Multi-Mode Checkout & Receipts:** Supports **Cash**, **Online UPI / QR**, **Udhar (Credit)**, and **Split** payments, with printable/downloadable PDF invoices and cash memos.

### 3. FEFO Batch, Expiry & Spoilage Tracking
- **Batch-Wise Lot Tracking (`public.batches`):** Tracks manufacturing date, expiry date, remaining quantity, and cost per lot.
- **Expiry Dashboard & Reorder Needs:** Flags expired, expiring today/tomorrow/3-day items, supports write-offs (`DamageTracker`), customer & supplier returns (`ReturnsTracker`, `SupplierReturnModal`), and WhatsApp reorder/expiry alerts.

### 4. Quick-Commerce Online Orders & Dispatch (`server/` + `EcommerceOrdersView`)
- **Live Order Alarm & Lifecycle:** Incoming customer orders trigger a counter speaker alarm chime and advance through `PLACED → CONFIRMED → PREPARING → RIDER_ASSIGNED → OUT_FOR_DELIVERY → DELIVERED` (plus cancellation/failed delivery handling).
- **Store Controls & Rider Dispatch:** Store open/closed switch, live delivery ETA promise sync, FEFO picking checklist, slip printing, 1-tap Call/WhatsApp, rider assignment (`AssignRiderModal`), and Leaflet GPS delivery route view (`DeliveryNavigationModal`).

### 5. Retail ERP, Udhar Khata & Financial Reports
- **Udhar Khata (`KhataBook`):** Tracks customer credit balances, partial repayments, and 1-tap WhatsApp payment reminders.
- **Daily Sales, Expenses & Profit/Loss:** Operating/capital expense tracking (`ExpenseTracker`), invoice ledger (`DailySalesTracker`), and Profit & Loss analytics (`ProfitReport`) with PDF and native `.xlsx` / CSV exports.

### 6. Role-Based Access Control (RBAC) & Store Isolation
- **Store Owner & Worker Accounts:** Owners can create and manage store-scoped Worker IDs/usernames/passwords (`WorkerManagerModal` + `public.store_workers`), assign roles (`Cashier`, `Manager`, `Admin`, `inventory_staff`, `packer`, `delivery_boy`), and toggle granular per-module permissions (`pos`, `inventory_view`, `inventory_edit`, `online_orders`, `khata`, `expenses`, `reports`).
- **Strict UI & Route Enforcement:** Workers only see permitted navigation links and actions; Settings, Photo Database, Store toggles, cost prices, and Owner bills are hidden from unauthorized worker accounts.
- **Counter Security Gate:** Master numeric passcode lock (SHA-256) and optional WebAuthn biometric/fingerprint unlock (`MasterSecurityModal`) with inactivity auto-lock.
- **Multi-Store Architecture Readiness:** Phase 85 & Phase 87 SQL schemas include `public.stores`, `store_id` scoping on tenant-owned tables, and RLS policies preparing the platform for multi-store expansion while operating the active store safely.

---

## 🛒 Quiker Retail V1

Quiker Retail V1 narrows the platform to **branded, manufacturer-barcoded Grocery,
Dairy, Supermarket, Packaged Food and FMCG** retail — the products that commonly
carry manufacturer EAN / UPC / GTIN barcodes. Automobile, electronics, clothing,
jewellery, pharmacy, manufacturing, restaurant POS and full ERP/accounting remain
out of scope for V1 while the architecture stays extensible.

- **25 Retail V1 business presets** across 5 groups (Grocery and Daily Needs, FMCG
  and Beverages, Specialty Retail, Online and Dark Store, Other Retail).
- **Centralised category registry** — 11 primary categories + custom, with
  subcategories and English / Hindi / Marathi names.
- **Shared global product master catalogue**, strictly separate from business
  inventory, with **multiple barcodes per product** (stored as TEXT) and **GTIN
  check-digit validation**.
- **Barcode lookup** (business inventory → global catalogue, exact match only) and
  a **moderated catalogue submission** workflow.
- **State-wise database routing readiness** — 28 states + 8 UTs, single shared
  database today, shard-ready for the future.

Everything is **additive and non-destructive**: all existing products (46,000+),
stock, batches, invoices, sales, Udhar Khata and reports are preserved.

**Full Retail V1 documentation:**

- [Quiker Retail V1 Report](./QUIKER_RETAIL_V1_REPORT.md) — final implementation report
- [Database Migration Runbook](./docs/retail-v1/DATABASE_MIGRATION_RUNBOOK.md) — safe backup, execution, verification & rollback for Phases 98/99
- [Scope](./docs/retail-v1/QUIKER_RETAIL_V1_SCOPE.md)
- [Business Onboarding](./docs/retail-v1/BUSINESS_ONBOARDING.md)
- [Product Category Master](./docs/retail-v1/PRODUCT_CATEGORY_MASTER.md)
- [Barcode Catalogue Guide](./docs/retail-v1/BARCODE_CATALOGUE_GUIDE.md)
- [Database Routing Guide](./docs/retail-v1/DATABASE_ROUTING_GUIDE.md)
- [Test Report](./docs/retail-v1/TEST_REPORT.md)

---

## 🛠️ Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend (`quicker-store-frontend`)** | React 19, TypeScript, Vite 8, Tailwind CSS 3, Lucide React, Recharts, Leaflet, `@zxing/browser`, `jsPDF`, `pdfjs-dist`, `tesseract.js` |
| **Mobile Wrapper** | Capacitor 8 Android (`@capacitor/android`, App, Camera, Filesystem, Share, SplashScreen, StatusBar, Network, Keyboard) |
| **Shared Backend (`quicker-store-backend`)** | Node.js, Express 4, TypeScript, Zod, Helmet, `express-rate-limit`, `@supabase/supabase-js` |
| **Database & Realtime** | Supabase PostgreSQL, Supabase Auth, Supabase Storage, Supabase Realtime, Row Level Security (RLS), PL/pgSQL RPCs |
| **Testing & Tooling** | Vitest, Supertest, `oxlint`, `tsc` |

---

## 🏛️ System Architecture

```
┌──────────────────────────────────┐       HTTPS / REST + JWT       ┌──────────────────────────────────┐
│      Quicker Store Frontend      │ ◄────────────────────────────► │   Shared Express API (server/)   │
│  React + Vite + Tailwind + PWA   │                                │   /api/v1 (POS, E-Com, Rider,    │
│    + Capacitor Android Wrapper   │                                │   Super Admin, Notifications)      │
└────────────────┬─────────────────┘                                └────────────────┬─────────────────┘
                 │                                                                   │
                 │ Supabase Auth + Scoped Queries + Realtime                         │ Service Role / Validated RPCs
                 ▼                                                                   ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                              Supabase PostgreSQL + Auth + Storage + Realtime                         │
│  stores • profiles • store_workers • products • product_barcodes • batches • sales • sale_items      │
│  stock_movements • ecommerce_orders • delivery_zones • riders • audit_logs • store_banners • brands  │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 📁 Repository Layout

```text
quicker-store-Inventory-POS/
├── src/                        # React + TypeScript Store Partner frontend
│   ├── components/             # POS, Inventory, Online Orders, Auth, Khata, Reports, Settings
│   ├── config/                 # Centralized platform branding & app version config
│   ├── context/                # AuthContext, StoreContext, LanguageContext, ThemeContext
│   ├── lib/                    # Permissions, security, PDF/Excel exports, barcode & Supabase helpers
│   └── services/               # Worker auth, store profile, banners, online orders, realtime sync
├── server/                     # Shared Express.js TypeScript backend (quicker-store-backend)
│   └── src/                    # Controllers, routes, services, Zod schemas, Vitest tests
├── supabase/                   # Versioned additive PostgreSQL migrations & rollback scripts
├── android/                    # Capacitor Android native project
├── docs/                       # Architecture, API contracts, OpenAPI spec, deployment & handoff docs
├── public/                     # PWA manifest, service worker, icons, downloadable assets
├── vercel.json                 # Vercel SPA + /api/* & /health proxy configuration
└── capacitor.config.ts         # Capacitor runtime configuration
```

---

## 💻 Installation & Local Setup

### Prerequisites
- **Node.js** 18+ (20+ recommended) and **npm**
- A **Supabase** project with migrations applied from `supabase/*.sql`

### 1. Clone the Repository
```bash
git clone https://github.com/Umesh-Temburwar/quicker-store-Inventory-POS.git
cd quicker-store-Inventory-POS
```

### 2. Install Dependencies
```bash
# Install frontend dependencies
npm install

# Install backend dependencies
npm --prefix server install
```

### 3. Configure Environment Files
```bash
cp .env.example .env
cp server/.env.example server/.env
```
Fill in your Supabase project URL, keys, and `DELIVERY_OTP_SECRET` (never commit `.env` files).

### 4. Run Development Servers
```bash
# Start frontend (Vite dev server)
npm run dev

# Start shared backend API (in a separate terminal)
npm run server:dev
```

---

## 🔐 Environment Configuration

### Frontend (`.env`)
See [`.env.example`](./.env.example):
- `VITE_BACKEND_URL` — Shared Express backend root URL
- `VITE_API_BASE_URL` — Shared Express `/api/v1` base URL
- `VITE_SUPABASE_URL` — Supabase project URL
- `VITE_SUPABASE_ANON_KEY` / `VITE_SUPABASE_PUBLISHABLE_KEY` — Public client key
- `VITE_ENABLE_GUEST_MODE` / `VITE_ENABLE_REGISTRATION` — Keep `false` in production

### Backend (`server/.env`)
See [`server/.env.example`](./server/.env.example):
- `PORT`, `NODE_ENV`
- `CLIENT_URL`, `APP_URL`, `CUSTOMER_APP_URL`, `RIDER_APP_URL`, `SUPER_ADMIN_APP_URL`, `CORS_ORIGINS`
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server-only)
- `DELIVERY_OTP_SECRET` — 64-char hex secret (`openssl rand -hex 32`)
- `ALLOW_DEV_AUTH` — Must remain `false` in production

---

## 🧪 Testing & Verification

```bash
# Frontend TypeScript check
npm run typecheck

# Frontend lint check
npm run lint

# Frontend production build
npm run build

# Backend TypeScript check & production build
npm run server:build

# Backend Vitest unit & integration suite
npm run server:test
```

---

## 🌐 Deployment

### Frontend — Vercel
- **Build Command:** `vite build` (`vercel.json`)
- **Output Directory:** `dist`
- **Production Branch:** `main`
- `vercel.json` rewrites `/api/(.*)` and `/health` to the deployed Render backend and falls back SPA routes to `/index.html`.
- Ensure the GitHub integration in Vercel points to `Umesh-Temburwar/quicker-store-Inventory-POS`.

### Backend — Render
- **Root Directory:** `server`
- **Build Command:** `npm install && npm run build`
- **Start Command:** `npm start` (`node dist/index.js`)
- Configure all variables from `server/.env.example` in **Render Dashboard → Environment** with `ALLOW_DEV_AUTH=false`.

### Android — Capacitor
```bash
npm run cap:sync
npm run cap:open
```
> Keep `appId` (`com.yogeshwari.dairyinventory`) unchanged to preserve existing Android signing/package continuity while displaying **Quicker Store** as the app name.

---

## 📚 Documentation

- [`docs/FOUR_APP_ARCHITECTURE.md`](./docs/FOUR_APP_ARCHITECTURE.md) — Ecosystem boundaries across Quicker apps
- [`docs/SHARED_API_CONTRACT.md`](./docs/SHARED_API_CONTRACT.md) & [`docs/openapi.json`](./docs/openapi.json) — Backend REST API specification
- [`docs/DATABASE_SCHEMA.md`](./docs/DATABASE_SCHEMA.md) — PostgreSQL tables, RPCs & RLS overview
- [`docs/DEPLOYMENT_GUIDE.md`](./docs/DEPLOYMENT_GUIDE.md) — Rollout sequence & environment checklist
- [`docs/ROLE_PERMISSION_MATRIX.md`](./docs/ROLE_PERMISSION_MATRIX.md) — RBAC role and permission definitions
- [`docs/retail-v1/`](./docs/retail-v1/) — Quiker Retail V1 scope, onboarding, category master, barcode catalogue, database routing, test report & [database migration runbook](./docs/retail-v1/DATABASE_MIGRATION_RUNBOOK.md)

---

## 📄 License

MIT License • **Quicker Store** (`https://github.com/Umesh-Temburwar/quicker-store-Inventory-POS`)
