# Quiker ERP — Production Deployment Guide

> **Safety Rule:** Obtain explicit approval before pushing to GitHub, deploying to Render/Vercel, or running production SQL. Do NOT overwrite existing `.env` files.

## Sequence: Supabase → GitHub → Render → Vercel → Smoke Test

### Step 1 — Supabase Database
1. Take a fresh backup in Supabase Dashboard → **Database → Backups**.
2. Follow [QUIKER_DATABASE_SETUP_GUIDE.md](database/QUIKER_DATABASE_SETUP_GUIDE.md) to run pending migrations in order (`116 → 117 → 119 → 120 → 121 → 122 → 123 → 124`).
3. Confirm post-migration verification SQL returns expected values (`active_geo_triggers = 2`, `legacy_mh_triggers_removed = 0`).

### Step 2 — GitHub Push (After Approval)
1. Confirm working tree clean of secrets (`git status`, `git diff`).
2. Leave `scripts/setup.ps1` user edit untouched if unintended to commit, or decide explicitly.
3. Push `feat/quiker-multi-business-onboarding` (or merge via PR into your production branch). Never force-push.

### Step 3 — Render Backend (`Quiker-ERP/server`)
- **Root Directory:** `server`
- **Build Command:** `npm ci && npm run build`
- **Start Command:** `npm start` (`node dist/index.js`)
- **Health Check Path:** `/health` (also serves `/api/health`)
- **Required Env Vars** (from `server/.env.example`):
  - `NODE_ENV=production`
  - `PORT=5000` (Render sets automatically)
  - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
  - `CLIENT_URL`, `APP_URL`, `CUSTOMER_APP_URL`, `RIDER_APP_URL`, `SUPER_ADMIN_APP_URL`, `CORS_ORIGINS`
  - `DELIVERY_OTP_SECRET` (`openssl rand -hex 32`)
  - `ALLOW_DEV_AUTH=false`

### Step 4 — Vercel Frontend (`Quiker-ERP`)
- **Build Command:** `vite build` (configured in `vercel.json`)
- **Output Directory:** `dist`
- **SPA Routing & API Proxy:** Handled by `vercel.json` (`/api/(.*)` and `/health` rewrite to Render; `/(.*)` → `/index.html`).
- **Cache Headers (already in `vercel.json`):**
  - `/assets/(.*)` → `public, max-age=31536000, immutable`
  - `/`, `/index.html`, `/sw.js` → `no-cache, no-store, must-revalidate`
- **Required Env Vars** (from `.env.example`, NEVER put `service_role` here):
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY` (and/or `VITE_SUPABASE_PUBLISHABLE_KEY`)
  - `VITE_BACKEND_URL` & `VITE_API_BASE_URL`
  - `VITE_ENABLE_GUEST_MODE=false`
  - `VITE_ENABLE_REGISTRATION` (`true` only after Phase 98+ SQL is live)

### Step 5 — Post-Deploy Smoke Tests
1. `GET https://<render-host>/health` → `200 OK`.
2. Hard refresh Vercel app (`Ctrl+Shift+R`): verify instant load, zero white blank screen, zero console errors.
3. Verify Owner login, Worker login, wrong-password inline error, Settings 7 groups + search + Save bar + unsaved guard, Inventory → Out of Stock (`17,991` stable + Load 50 More), and non-MH cross-state block.
4. Confirm CORS allows production Vercel URL and blocks arbitrary unknown origins.
