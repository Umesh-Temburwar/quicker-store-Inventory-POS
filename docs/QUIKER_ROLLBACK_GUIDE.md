# Quiker ERP — Rollback Guide

## 1. Frontend (Vercel)
1. Open Vercel Dashboard → **Deployments**.
2. Select the last known-good production deployment → **⋯ → Promote to Production** (instant rollback).
3. Because `vercel.json` disables caching on `/`, `/index.html`, and `/sw.js`, users receive the rolled-back build on next refresh.
4. In Git (only after explicit approval, non-destructive): `git revert <bad-commit>` rather than force-pushing.

## 2. Backend (Render)
1. Open Render Dashboard → **Service → Events / Deploys**.
2. Select the last healthy deploy → **Rollback to this deploy**.
3. Confirm `GET /health` returns `200 OK` and CORS headers match active frontend URLs.

## 3. Database (Supabase PostgreSQL)
- **Preferred for major issues:** Supabase Dashboard → **Database → Backups** → restore pre-migration snapshot/PITR.
- **Surgical migration rollback** (each SQL file `119`–`124` has a commented `SAFE ROLLBACK` block):
  - **SQL `124`:** drops `trg_auto_publish_catalogue_by_scope`, `trg_auto_sync_store_product_by_state`, `fn_admin_publish_catalogue_product`, `fn_review_quarantined_catalogue_item` (6-arg), and `fn_is_restricted_gs1_gtin`. Newly added columns (`publish_scope`, `target_country_code`, `target_state_code`, `national_scope_authorized_*`) are nullable/defaulted and safe to retain.
  - **SQL `123`:** drops MH auto-publish triggers and added composite indexes.
  - **SQL `122`:** drops `trg_sync_store_location_codes` and `source = 'phase122_maharashtra_sync'` mappings.
  - **SQL `121`:** drops snapshot/sequence/language/device/version/audit/gtin RPCs and `invoice_sequences` (nullable columns on `sales`/`sale_items`/`profiles`/`business_settings` remain safe).
  - **SQL `119`:** removes `phase119_verified_gtin_sync` rows and added indexes; re-apply Phase `113` only if explicitly reverting RLS hardening.
