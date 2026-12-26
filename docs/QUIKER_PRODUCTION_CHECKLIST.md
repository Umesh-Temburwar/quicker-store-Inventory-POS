# Quiker ERP — Production Readiness Checklist

Branch: `feat/quiker-multi-business-onboarding`  
Latest Code Verification: **113 / 113 automated tests passing** (`76` server + `37` frontend; see final report)

## Database (Supabase — Manual)
- [ ] Confirm fresh backup / PITR snapshot in Supabase Dashboard.
- [ ] Confirm execution status of migrations `116`, `117`, `119`, `120`, `121`, `122`.
- [ ] Execute `123` → **`124`** (never run `123` alone without `124`; never run `118` alone without `119`).
- [ ] Run Section B post-migration check of `124` (`active_geo_triggers = 2`, `legacy_mh_triggers_removed = 0`, all GS1 test vectors true/false as expected).
- [ ] Run Section B 8-bucket quarantine report (`123`) after `124` and selectively approve only legitimate rows with `fn_review_quarantined_catalogue_item`.
- [ ] Run `EXPLAIN (ANALYZE, BUFFERS)` query from `docs/database/QUIKER_DATABASE_SETUP_GUIDE.md` and record real latency.
- [ ] Verify isolated accounts: MH owner, new MH owner, MH worker, GJ owner, KA owner, unknown-state store, inactive workspace.

## Backend (Render)
- [ ] Confirm `NODE_ENV=production`, `ALLOW_DEV_AUTH=false`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DELIVERY_OTP_SECRET` (random 64-hex), and strict `CLIENT_URL`/`APP_URL`/`CORS_ORIGINS` are configured.
- [ ] Confirm `/health` and `/api/health` return `200 OK` (`status: "healthy"`).
- [ ] Verify `npm run build` (`tsc`) and `npm start` (`node dist/index.js`).

## Frontend (Vercel)
- [ ] Confirm `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (never `service_role`!), `VITE_API_BASE_URL`, `VITE_BACKEND_URL`, and `VITE_ENABLE_REGISTRATION` flags.
- [ ] Confirm `vercel.json` serves `no-cache, no-store, must-revalidate` for `/`, `/index.html`, and `/sw.js`, and `immutable` cache for `/assets/*`.
- [ ] Hard-refresh live site (`Ctrl+Shift+R`) after deploy; verify zero white blank screen, zero console exceptions, and fast load.

## Security & Dependencies (Open Items)
- [ ] Review root `npm audit --omit=dev` (`4 vulnerabilities: 1 low, 2 high, 1 critical` in transitive `node_modules/tar` build tooling). Plan non-breaking patch update when ready.
- [ ] Review `server/` `npm audit --omit=dev` (`4 vulnerabilities: 1 moderate, 1 high, 2 critical`, including `zod@3.x` → `4.x` breaking upgrade). Test thoroughly before upgrading.
- [ ] Confirm `.env` / `.env.local` / `server/.env` are NOT committed in Git.

## Product & Compliance (Honest Remaining Work)
- [ ] Wire `calculateInvoiceTotals` + `fn_allocate_next_invoice_number` + `fn_record_sale_tax_snapshot` into live `BillingCounter.tsx` checkout after SQL `121` is verified live.
- [ ] Complete native-speaker review of `hi` (79/100 keys), `mr` (79/100 keys), and 7 regional starter packs (10/100 keys each) before removing **Beta** labels.
- [ ] Complete qualified accountant / statutory GST & legal review of Terms/Privacy/GST invoice templates.
- [ ] Install Playwright & add E2E suite (or complete manual QA at `320px–1920px` across all 4 themes and Owner/Worker roles).
- [ ] Do not build/release Android APK until web & SQL checks pass cleanly.
