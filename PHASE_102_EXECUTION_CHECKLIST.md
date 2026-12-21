# PHASE 102 — EXECUTION CHECKLIST

**Migration:** Global Shared Barcode Catalogue  
**Status:** ✅ CODE COMPLETE — Ready for Deployment  
**Priority:** HIGH (Fixes critical cross-account product lookup bug)

---

## 📋 Pre-Deployment Checklist

### 1. Code Verification ✅
- [x] TypeScript compilation: 0 errors
- [x] Build successful: 2.99s
- [x] Migration files created
- [x] Verification script created
- [x] Rollback script created
- [x] Frontend code updated (`barcodeService.ts`)

### 2. Documentation ✅
- [x] Implementation report created
- [x] Technical guide created
- [x] Execution checklist created

### 3. Prerequisites
- [ ] Database backup created
- [ ] Supabase admin access confirmed
- [ ] Test accounts prepared:
  - [ ] Old account with existing products
  - [ ] New account with empty inventory
- [ ] Sample barcode identified (e.g., `890610501822`)

---

## 🚀 Deployment Steps

### STEP 1: Database Backup (CRITICAL)
```bash
# Option A: Supabase CLI
supabase db dump -f backup_before_phase102.sql

# Option B: Direct PostgreSQL
pg_dump -U postgres -d quiker_erp > backup_before_phase102.sql
```

**Verify backup:**
```bash
ls -lh backup_before_phase102.sql
# Should show file size > 0
```

---

### STEP 2: Apply Migration

**Method A: Supabase CLI (Recommended)**
```bash
cd Quiker-ERP
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

**Method B: psql Command Line**
```bash
cd Quiker-ERP
psql -U postgres -d quiker_erp -f supabase/migrations/102_phase102_global_shared_barcode_catalogue.sql
```

**Method C: Supabase Dashboard**
1. Open Supabase Dashboard → SQL Editor
2. Copy contents of `102_phase102_global_shared_barcode_catalogue.sql`
3. Paste and click **Run**
4. Check for errors in output

**Expected Output:**
```
=== PHASE 102 GLOBAL SHARED BARCODE CATALOGUE ===
✓ Table "catalogue_products" created
✓ Table "catalogue_product_barcodes" created
✓ Table "catalogue_categories" created
✓ Table "catalogue_moderation_queue" created
✓ Column "products.catalogue_product_id" added
✓ Indexes created
✓ Function "fn_lookup_global_product" created
✓ Function "fn_submit_product_for_approval" created
✓ RLS policies enabled
=== MIGRATION COMPLETED SUCCESSFULLY ===
```

---

### STEP 3: Run Verification

```bash
psql -U postgres -d quiker_erp -f supabase/migrations/102_phase102_global_shared_barcode_catalogue_verification.sql
```

**Expected Output:**
```
=== PHASE 102 VERIFICATION STARTED ===
1. Verifying table existence...
  [✓] catalogue_products table exists
  [✓] catalogue_product_barcodes table exists
  [✓] catalogue_categories table exists
  [✓] catalogue_moderation_queue table exists
2. Verifying critical columns...
  [✓] products.catalogue_product_id column exists
  [✓] catalogue_products.verification_status column exists
  [✓] catalogue_products.manufacturer_gtin column exists
3. Verifying indexes...
  [✓] idx_catalogue_product_barcodes_barcode index exists
  [✓] idx_products_catalogue_product_id index exists
  [✓] idx_moderation_queue_status index exists
4. Verifying constraints...
  [✓] catalogue_products.manufacturer_gtin UNIQUE constraint
  [✓] catalogue_product_barcodes.barcode_value UNIQUE constraint
  [✓] products.catalogue_product_id FOREIGN KEY constraint
5. Verifying functions...
  [✓] fn_lookup_global_product function exists
  [✓] fn_submit_product_for_approval function exists
6. Verifying RLS policies...
  [✓] RLS enabled on catalogue_products
  [✓] RLS enabled on catalogue_product_barcodes
  [✓] authenticated_users_select_approved policy exists
  [✓] admin_full_access policy exists
7. Verifying data integrity...
  [ℹ] catalogue_products row count: 0
  [ℹ] catalogue_product_barcodes row count: 0
  [ℹ] catalogue_categories row count: 0
  [ℹ] catalogue_moderation_queue row count: 0
  [ℹ] products linked to catalogue: 0
8. Testing function execution...
  [✓] fn_lookup_global_product executes without error
=== PHASE 102 VERIFICATION COMPLETED SUCCESSFULLY ===
```

**⚠️ If ANY check shows [✗], STOP and investigate before proceeding.**

---

### STEP 4: Deploy Frontend

```bash
cd Quiker-ERP

# 1. Pull latest code (barcodeService.ts already updated)
git pull origin main

# 2. Install dependencies (if needed)
npm install

# 3. Build for production
npm run build

# 4. Deploy to hosting
# Option A: Vercel
vercel --prod

# Option B: Netlify
netlify deploy --prod

# Option C: Custom hosting
# Upload contents of dist/ folder to web server
```

**Verify build output:**
- No TypeScript errors
- Build completes successfully
- dist/ folder contains index.html and assets

---

### STEP 5: Testing

#### TEST 1: Old Account Regression Test

**Goal:** Ensure existing functionality not broken

1. Login as old account with existing products
2. Navigate to Billing Counter
3. Scan known barcode (e.g., `890610501822`)
4. **Expected:**
   - ✅ Product found
   - ✅ Source: `product_barcodes` or `products`
   - ✅ Stock quantity > 0 (actual inventory)
   - ✅ Purchase/selling prices display correctly
   - ✅ "Add to Cart" button enabled

**If FAIL:** Check browser console for errors, verify user logged in

---

#### TEST 2: New Account Catalogue Lookup

**Goal:** Verify cross-account product discovery

1. Login as new account (empty inventory)
2. Navigate to Billing Counter
3. Scan same barcode from TEST 1
4. **Expected BEFORE Migration:**
   - ❌ "Product Not Found" error
5. **Expected AFTER Migration:**
   - ⚠️ "Product Not Found" initially (catalogue empty)
   - ✅ After backfill: Product found from catalogue
   - ✅ Source: `catalogue`
   - ✅ Stock quantity: **0** (not in tenant inventory)
   - ✅ Product name/brand/image matches old account

**If FAIL (after backfill):**
- Check catalogue has data: `SELECT COUNT(*) FROM catalogue_products;`
- Check RLS: Verify user is authenticated
- Check function: `SELECT * FROM fn_lookup_global_product('BARCODE', NULL);`

---

#### TEST 3: RLS Security Test

**Goal:** Confirm regular users cannot see unapproved products

1. As admin, insert test product:
```sql
INSERT INTO catalogue_products (
  product_name, brand, manufacturer_gtin, verification_status
) VALUES (
  'Test Security Product', 'Test Brand', '9999999999999', 'pending'
);
```

2. Login as regular user (not admin)
3. Try to scan barcode `9999999999999`
4. **Expected:**
   - ❌ Product NOT found (pending products hidden by RLS)

5. Update to approved:
```sql
UPDATE catalogue_products 
SET verification_status = 'approved' 
WHERE manufacturer_gtin = '9999999999999';
```

6. Scan same barcode again
7. **Expected:**
   - ✅ Product found (now approved)

**If FAIL:** Check RLS policies exist, verify user authenticated

---

#### TEST 4: Performance Test

**Goal:** Ensure lookup remains fast

1. Open browser DevTools → Network tab
2. Clear cache
3. Scan barcode 10 times
4. Record response times for `fn_lookup_global_product` RPC call
5. **Expected:**
   - Median (P50): < 200ms
   - 95th percentile (P95): < 500ms
   - 99th percentile (P99): < 1000ms
   - No timeout errors

**If FAIL:** 
- Check indexes exist: `SELECT indexname FROM pg_indexes WHERE tablename LIKE 'catalogue%';`
- Profile query: `EXPLAIN ANALYZE SELECT * FROM fn_lookup_global_product('BARCODE', NULL);`
- Consider database region latency

---

## 📊 Post-Deployment Monitoring

### Metrics to Track

**Day 1:**
- ✅ No errors in Supabase logs
- ✅ No 403 (RLS denial) errors
- ✅ Old accounts still find products (no regression)
- ✅ New accounts receive graceful "Product Not Found" (until backfill)

**Week 1:**
- ✅ Backfill migration executed (if decided)
- ✅ New accounts successfully find catalogue products
- ✅ No duplicate barcode errors
- ✅ Performance remains acceptable (< 500ms lookups)

**Month 1:**
- ✅ User submissions workflow implemented (future)
- ✅ Catalogue grows via user contributions
- ✅ Admin moderation dashboard operational (future)

### Database Queries for Monitoring

```sql
-- Check catalogue growth
SELECT 
  DATE(created_at) AS date,
  COUNT(*) AS new_products
FROM catalogue_products
GROUP BY DATE(created_at)
ORDER BY date DESC
LIMIT 7;

-- Check barcode lookup usage (requires logging)
-- Enable pg_stat_statements extension first
SELECT calls, total_exec_time, mean_exec_time
FROM pg_stat_statements
WHERE query LIKE '%fn_lookup_global_product%'
ORDER BY calls DESC;

-- Check RLS denial errors (Supabase logs)
-- Dashboard → Logs → Filter by "row-level security"

-- Check product linkage rate
SELECT 
  COUNT(*) AS total_products,
  COUNT(catalogue_product_id) AS linked_products,
  ROUND(100.0 * COUNT(catalogue_product_id) / NULLIF(COUNT(*), 0), 2) AS linkage_percentage
FROM products;
```

---

## 🔄 Optional: Backfill Existing Products

**Goal:** Populate catalogue with common products from established accounts

**When:** After Phase 102 deployed and tested, before promoting to production

**Script:** Create `103_backfill_global_catalogue.sql` (see PHASE_102_GLOBAL_BARCODE_CATALOGUE_GUIDE.md → Backfill Strategy)

**Execution:**
```bash
psql -U postgres -d quiker_erp -f supabase/migrations/103_backfill_global_catalogue.sql
```

**Verify:**
```sql
SELECT 
  (SELECT COUNT(*) FROM catalogue_products) AS catalogue_products,
  (SELECT COUNT(*) FROM catalogue_product_barcodes) AS catalogue_barcodes,
  (SELECT COUNT(*) FROM products WHERE catalogue_product_id IS NOT NULL) AS linked_products;
```

**Expected:**
- `catalogue_products` > 0 (products inserted)
- `catalogue_barcodes` > 0 (barcodes inserted)
- `linked_products` > 0 (existing products linked)

---

## ⚠️ Rollback Procedure

**When to rollback:**
- Migration verification fails
- Critical functionality broken
- Performance degradation > 2x baseline
- RLS policies causing widespread access issues

**How to rollback:**
```bash
# CAUTION: This will drop all catalogue tables and data
psql -U postgres -d quiker_erp -f supabase/migrations/102_phase102_global_shared_barcode_catalogue_rollback.sql
```

**After rollback:**
1. Original bug returns (cross-account lookup failures)
2. Frontend code still functional (falls back to legacy methods)
3. No data loss in `products` table (only `catalogue_product_id` set to NULL)
4. User submissions lost (if any were made)

**Restore from backup (if needed):**
```bash
psql -U postgres -d quiker_erp < backup_before_phase102.sql
```

---

## 📁 File Inventory

### SQL Files (in `Quiker-ERP/supabase/migrations/`)
- ✅ `102_phase102_global_shared_barcode_catalogue.sql` (main migration)
- ✅ `102_phase102_global_shared_barcode_catalogue_verification.sql` (verification)
- ✅ `102_phase102_global_shared_barcode_catalogue_rollback.sql` (rollback)

### TypeScript Files (in `Quiker-ERP/src/`)
- ✅ `lib/barcodeService.ts` (updated with global catalogue lookup)

### Documentation (in `Quiker-ERP/`)
- ✅ `PHASE_102_IMPLEMENTATION_REPORT.md` (executive summary)
- ✅ `PHASE_102_GLOBAL_BARCODE_CATALOGUE_GUIDE.md` (technical guide)
- ✅ `PHASE_102_EXECUTION_CHECKLIST.md` (this file)

### Backups (to be created)
- ⏳ `backup_before_phase102.sql` (database backup)

---

## ✅ Deployment Sign-Off

| Task | Status | Date | Notes |
|------|--------|------|-------|
| Database backup created | ⏳ | | |
| Migration applied | ⏳ | | |
| Verification passed | ⏳ | | |
| Frontend deployed | ⏳ | | |
| Old account tested | ⏳ | | |
| New account tested | ⏳ | | |
| RLS security verified | ⏳ | | |
| Performance acceptable | ⏳ | | |
| Monitoring configured | ⏳ | | |
| Team notified | ⏳ | | |

---

## 🎯 Success Criteria

Phase 102 is considered **SUCCESSFULLY DEPLOYED** when:

1. ✅ All verification checks pass (8/8)
2. ✅ Old accounts find products (no regression)
3. ✅ New accounts receive graceful "Product Not Found" (before backfill)
4. ✅ After backfill: New accounts find catalogue products
5. ✅ Stock quantity = 0 for catalogue products
6. ✅ RLS prevents unauthorized access
7. ✅ No TypeScript/console errors
8. ✅ Performance < 500ms per lookup

---

## 📞 Support Contacts

**Technical Issues:**
- Review troubleshooting section in `PHASE_102_GLOBAL_BARCODE_CATALOGUE_GUIDE.md`
- Check Supabase logs: Dashboard → Logs → Filter by error level
- Check browser console: DevTools → Console tab

**Database Issues:**
- Verify migration applied: `SELECT * FROM pg_tables WHERE tablename LIKE 'catalogue_%';`
- Check RLS policies: `SELECT * FROM pg_policies WHERE tablename = 'catalogue_products';`
- Test function: `SELECT * FROM fn_lookup_global_product('TEST_BARCODE', NULL);`

**Frontend Issues:**
- Check build successful: `npm run build` (should show 0 errors)
- Verify file updated: `git diff src/lib/barcodeService.ts`
- Check browser network tab: RPC call to `fn_lookup_global_product` should return 200 OK

---

**STATUS: ✅ READY FOR DEPLOYMENT**

**Last Updated:** January 2025  
**Prepared By:** Kiro AI Development Environment
