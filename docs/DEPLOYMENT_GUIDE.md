# Quicker Ecosystem Deployment & Environment Guide

## Ecosystem Applications & Known URLs

| App | Repo Name | Deployment Target | URL Status |
| :--- | :--- | :--- | :--- |
| **Quicker Store** (Inventory & POS) | `quicker-store-Inventory-POS` | Vercel + Capacitor Android | Deployed (`https://quicker-store.vercel.app`) |
| **Quicker Backend** (`server/`) | `quicker-backend` | Render | Currently deployed (`https://yogeshwari-dairy-shop-inventory-system.onrender.com`) |
| **Quicker** (Customer Shopping App) | `quicker-customer` | Vercel | Pending deployment (use placeholder until live) |
| **Quicker Partner** (Rider App) | `quicker-partner` | Vercel / Capacitor | Not yet developed (use placeholder until live) |
| **Quicker Control** (Super Admin) | `quicker-control` | Vercel | Not yet developed (use placeholder until live) |

## Render Environment Variables (`quicker-backend`)

Configure these in **Render Dashboard -> Service -> Environment** (never commit values to Git; see [server/.env.example](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/server/.env.example)):

| Variable | Configuration Instruction |
| :--- | :--- |
| `NODE_ENV` | `production` |
| `PORT` | `5000` (or Render-injected `PORT`) |
| `ALLOW_DEV_AUTH` | **`false`** (strictly disable `dev-token-*` & `@dairy.local` bypasses in production) |
| `SUPABASE_URL` | Existing Supabase project URL (preserved) |
| `SUPABASE_ANON_KEY` | Existing Supabase anon key (preserved) |
| `SUPABASE_SERVICE_ROLE_KEY` | Existing Supabase service role key (server-side only; NEVER in frontend bundles) |
| `DELIVERY_OTP_SECRET` | Generate 64-char random hex via `openssl rand -hex 32` |
| `CLIENT_URL` / `APP_URL` | Actual Store Partner Vercel URL (`https://yogeshwari-dairy-shop.vercel.app`) |
| `CUSTOMER_APP_URL` | Set once `quicker-customer` is deployed (leave unset until live URL exists) |
| `RIDER_APP_URL` | Set once `quicker-partner` is deployed (leave unset until live URL exists) |
| `SUPER_ADMIN_APP_URL` | Set once `quicker-control` is deployed (leave unset until live URL exists) |
| `CORS_ORIGINS` | Optional comma-separated additional verified origins |

## Safe Rollout Sequence (Supabase -> Render -> Vercel)

1. **Backup Supabase Database:** Create a full snapshot / `pg_dump` backup before running SQL.
2. **Test Migration in Isolation First:** Verify [85_phase85_quick_commerce_ecosystem.sql](file:///d:/Projects/Yogeshwari%20Dairy%20Shop%20Inventory%20System/supabase/85_phase85_quick_commerce_ecosystem.sql) on a staging PostgreSQL / branch instance.
3. **Run Additive Migration on Live Supabase:** Only after backup + approval; verify tables, indexes, functions, and RLS policies.
4. **Update Render Environment & Deploy `server/`:** Set `ALLOW_DEV_AUTH=false` and `DELIVERY_OTP_SECRET`, deploy `feat/quick-commerce-store-partner` -> `main`, verify `/health` returns `platform: "Quicker"`, `active_store.id: "YOGESHWARI_MAIN"`.
5. **Deploy Store Partner Frontend (`src/`) to Vercel / Android APK.**
