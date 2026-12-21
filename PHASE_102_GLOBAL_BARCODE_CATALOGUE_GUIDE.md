# PHASE 102 GLOBAL SHARED BARCODE CATALOGUE — IMPLEMENTATION GUIDE

**Version:** 1.0  
**Last Updated:** January 2025  
**Target Audience:** Developers, Database Administrators, System Integrators

---

## Table of Contents

1. [Overview](#overview)
2. [Architecture](#architecture)
3. [Database Schema](#database-schema)
4. [RLS Security Model](#rls-security-model)
5. [Lookup Flow](#lookup-flow)
6. [SQL Execution Guide](#sql-execution-guide)
7. [Frontend Integration](#frontend-integration)
8. [Testing Guide](#testing-guide)
9. [Troubleshooting](#troubleshooting)
10. [Backfill Strategy](#backfill-strategy)

---

## Overview

### Problem Statement
Old registered accounts can successfully scan manufacturer barcodes to retrieve product information, while newly registered accounts scanning the identical barcode receive "Product Not Found" errors.

### Root Cause
- **Tenant Isolation via RLS**: The `products` and `product_barcodes` tables enforce Row Level Security policies that filter by `store_id`
- **Empty Inventory**: New accounts have no products in their inventory yet
- **Underutilized Global Catalogue**: The existing `product_catalogue` table was queried 4th in priority instead of being prioritized
- **No Cross-Account Discovery**: RLS prevents seeing products from other accounts, breaking manufacturer barcode lookups

### Solution
Phase 102 implements a **Global Shared Product Catalogue** accessible to all authenticated users while preserving strict tenant isolation for inventory, pricing, and business data.

**Key Benefits:**
- ✅ New accounts can discover products via manufacturer barcodes
- ✅ Cross-account consistency for product metadata (name, brand, category)
- ✅ Preserves tenant isolation for sensitive data (prices, stock, sales)
- ✅ Single unified lookup function (reduces database round-trips)
- ✅ Proper RLS enforcement (authenticated users see only approved products)

---

## Architecture

### High-Level Design

```
┌─────────────────────────────────────────────────────────────────┐
│                     QUIKER ERP FRONTEND                         │
│                  (React + TypeScript)                           │
└─────────────────────────────────────────────────────────────────┘
                              │
                              │ Scan Barcode
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│              barcodeService.ts                                  │
│   searchProductByBarcodeOnline(rawBarcode: string)             │
└─────────────────────────────────────────────────────────────────┘
                              │
                              │ Call fn_lookup_global_product()
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                   SUPABASE DATABASE                             │
│                                                                 │
│  ┌────────────────────────────────────────────────────────┐   │
│  │  fn_lookup_global_product(p_barcode, p_store_id)       │   │
│  │  RETURNS: product_id, product_name, barcode, source    │   │
│  └────────────────────────────────────────────────────────┘   │
│                                                                 │
│  Priority #1: Check Tenant Inventory                           │
│  ┌─────────────────────┐  ┌─────────────────────┐             │
│  │ product_barcodes    │  │ products            │             │
│  │ (store_id filter)   │  │ (store_id filter)   │             │
│  └─────────────────────┘  └─────────────────────┘             │
│            │                        │                           │
│            └────────┬───────────────┘                           │
│                     │ IF NOT FOUND                              │
│                     ▼                                           │
│  Priority #2: Check Global Catalogue                           │
│  ┌────────────────────────────────────────────┐               │
│  │ catalogue_product_barcodes                 │               │
│  │ (verification_status = 'approved')         │               │
│  │ JOIN catalogue_products                    │               │
│  └────────────────────────────────────────────┘               │
│                     │                                           │
│                     ▼                                           │
│            RETURN RESULT                                        │
└─────────────────────────────────────────────────────────────────┘
```

### Data Flow

1. **User scans barcode** in frontend (Billing Counter, Scanner page)
2. **Frontend calls** `searchProductByBarcodeOnline()` in `barcodeService.ts`
3. **Service calls** `fn_lookup_global_product()` RPC with barcode value
4. **Database function** searches in priority order:
   - Tenant's `product_barcodes` table (own inventory)
   - Tenant's `products` table (own inventory)
   - Global `catalogue_product_barcodes` (shared approved products)
   - Global `catalogue_products` by GTIN (shared approved products)
5. **Result returned** with source indicator (`'product_barcodes'`, `'products'`, `'catalogue'`)
6. **Frontend displays** product details with appropriate UI (stock = 0 for catalogue products)

---

## Database Schema

### Table: `catalogue_products`
Global product master data accessible to all authenticated users.

```sql
CREATE TABLE catalogue_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_name TEXT NOT NULL,
  brand TEXT,
  category TEXT,
  manufacturer_gtin TEXT UNIQUE, -- EAN-13, UPC-12, etc.
  image_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  verification_status TEXT DEFAULT 'pending' CHECK (verification_status IN ('pending', 'approved', 'rejected')),
  verified_at TIMESTAMPTZ,
  source_reference TEXT -- e.g., 'submitted_by_user_123' or 'imported_from_gs1'
);

CREATE INDEX idx_catalogue_products_verification_status 
ON catalogue_products(verification_status);
```

**Key Fields:**
- `manufacturer_gtin`: Global Trade Item Number (UNIQUE constraint prevents duplicates)
- `verification_status`: Only `'approved'` products visible to regular users
- `source_reference`: Audit trail for data origin

### Table: `catalogue_product_barcodes`
Multiple barcodes per product (EAN-13, UPC-12, regional variants).

```sql
CREATE TABLE catalogue_product_barcodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  catalogue_product_id UUID NOT NULL REFERENCES catalogue_products(id) ON DELETE CASCADE,
  barcode_value TEXT NOT NULL UNIQUE, -- Actual scanned barcode
  barcode_type TEXT DEFAULT 'EAN-13' CHECK (barcode_type IN ('EAN-13', 'UPC-12', 'EAN-8', 'CODE-128', 'QR')),
  is_primary BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_catalogue_product_barcodes_barcode 
ON catalogue_product_barcodes(barcode_value);
```

**Key Fields:**
- `barcode_value`: Actual barcode string (UNIQUE constraint prevents duplicate barcodes)
- `is_primary`: Indicates main barcode for product
- `barcode_type`: Supports multiple barcode formats

### Table: `catalogue_categories`
Shared product taxonomy for consistent categorization.

```sql
CREATE TABLE catalogue_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_name TEXT NOT NULL UNIQUE,
  parent_category_id UUID REFERENCES catalogue_categories(id) ON DELETE SET NULL,
  icon TEXT, -- Icon name or URL
  sort_order INTEGER DEFAULT 0,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
```

**Purpose:** Hierarchical category structure (e.g., Beverages → Soft Drinks → Cola)

### Table: `catalogue_moderation_queue`
User-submitted products pending admin approval.

```sql
CREATE TABLE catalogue_moderation_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_name TEXT NOT NULL,
  brand TEXT,
  category TEXT,
  manufacturer_gtin TEXT,
  barcode_value TEXT NOT NULL,
  image_url TEXT,
  submitted_by UUID REFERENCES auth.users(id),
  submitted_at TIMESTAMPTZ DEFAULT NOW(),
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by UUID REFERENCES auth.users(id),
  reviewed_at TIMESTAMPTZ,
  rejection_reason TEXT
);

CREATE INDEX idx_moderation_queue_status ON catalogue_moderation_queue(status);
CREATE INDEX idx_moderation_queue_submitted_by ON catalogue_moderation_queue(submitted_by);
```

**Workflow:**
1. User submits new product via frontend form
2. Entry created in moderation queue with `status = 'pending'`
3. Admin reviews submission
4. If approved → product created in `catalogue_products`, status updated
5. If rejected → rejection reason recorded, user notified

### Column Added: `products.catalogue_product_id`
Links tenant products to global catalogue entries.

```sql
ALTER TABLE products 
ADD COLUMN catalogue_product_id UUID REFERENCES catalogue_products(id) ON DELETE SET NULL;

CREATE INDEX idx_products_catalogue_product_id 
ON products(catalogue_product_id);
```

**Purpose:**
- Associates tenant's product with global catalogue entry
- Enables future sync features (e.g., update product name when catalogue changes)
- Supports analytics (e.g., most popular catalogue products)

---

## RLS Security Model

### Design Principles

1. **Read-Only for Regular Users**: Global catalogue is **read-only** for authenticated users
2. **Approved Products Only**: Regular users see only products with `verification_status = 'approved'`
3. **Admin Full Access**: Store owners/admins can INSERT, UPDATE, DELETE via `is_store_owner()` check
4. **Tenant Isolation Preserved**: Catalogue exposes only public metadata (name, brand, image), NOT sensitive data (prices, stock, sales)

### RLS Policies

#### Policy: `authenticated_users_select_approved`
```sql
CREATE POLICY authenticated_users_select_approved 
ON catalogue_products 
FOR SELECT 
USING (
  auth.role() = 'authenticated' 
  AND verification_status = 'approved'
);
```
**Effect:** Any logged-in user can read approved products (but not pending/rejected)

#### Policy: `authenticated_users_select_barcodes`
```sql
CREATE POLICY authenticated_users_select_barcodes 
ON catalogue_product_barcodes 
FOR SELECT 
USING (
  auth.role() = 'authenticated' 
  AND EXISTS (
    SELECT 1 FROM catalogue_products 
    WHERE id = catalogue_product_barcodes.catalogue_product_id 
    AND verification_status = 'approved'
  )
);
```
**Effect:** Users can only see barcodes for approved products

#### Policy: `admin_full_access`
```sql
CREATE POLICY admin_full_access 
ON catalogue_products 
FOR ALL 
USING (is_store_owner()) 
WITH CHECK (is_store_owner());
```
**Effect:** Admins (store owners) have full CRUD access

### Testing RLS

**Test as Regular User:**
```sql
SET ROLE authenticated;
SELECT * FROM catalogue_products; -- Should see only approved products
INSERT INTO catalogue_products (product_name) VALUES ('Test'); -- Should FAIL
```

**Test as Admin:**
```sql
-- Assumes is_store_owner() returns TRUE for your user
SELECT * FROM catalogue_products; -- Should see ALL products (pending, approved, rejected)
INSERT INTO catalogue_products (product_name, verification_status) 
VALUES ('Test Product', 'approved'); -- Should SUCCEED
```

---

## Lookup Flow

### Function: `fn_lookup_global_product(p_barcode TEXT, p_store_id UUID)`

**Purpose:** Unified barcode lookup searching both tenant inventory and global catalogue in correct priority order.

**Parameters:**
- `p_barcode`: Barcode string to search (e.g., `'890610501822'`)
- `p_store_id`: Optional store ID (if NULL, uses `auth.uid()` context via RLS)

**Returns:** Table with columns:
- `product_id`: UUID of product
- `product_name`: Display name
- `barcode`: Matched barcode value
- `brand`: Product brand (may be NULL)
- `category`: Product category
- `unit`: Unit of measurement
- `purchase_price`: Cost (0 for catalogue products)
- `selling_price`: Price (0 for catalogue products)
- `stock_quantity`: Current stock (0 for catalogue products)
- `min_stock_alert`: Reorder threshold
- `shelf_life_days`: Expiry tracking
- `image_url`: Product image URL
- `is_active`: Active status
- `created_at`: Creation timestamp
- `source`: Where result came from (`'product_barcodes'`, `'products'`, `'catalogue'`, `'catalogue_barcode'`)

### Lookup Priority

```sql
-- PRIORITY 1: Tenant's product_barcodes table (own inventory with explicit barcodes)
SELECT ... FROM product_barcodes pb 
JOIN products p ON p.id = pb.product_id 
WHERE pb.barcode IN (...barcode variants...) 
AND p.store_id = p_store_id;

-- PRIORITY 2: Tenant's products table (own inventory with barcode in products row)
SELECT ... FROM products p 
WHERE p.barcode IN (...barcode variants...) 
AND p.store_id = p_store_id;

-- PRIORITY 3: Global catalogue_product_barcodes (shared approved products)
SELECT ... FROM catalogue_product_barcodes cpb 
JOIN catalogue_products cp ON cp.id = cpb.catalogue_product_id 
WHERE cpb.barcode_value IN (...barcode variants...) 
AND cp.verification_status = 'approved';

-- PRIORITY 4: Global catalogue_products by GTIN (shared approved products)
SELECT ... FROM catalogue_products cp 
WHERE cp.manufacturer_gtin IN (...barcode variants...) 
AND cp.verification_status = 'approved';
```

**Rationale:**
1. **Tenant inventory first**: Preserves existing products, respects custom pricing
2. **Global catalogue second**: Enables cross-account discovery for new accounts
3. **Approved products only**: Security enforcement (users don't see pending submissions)

### Barcode Variants

The function generates multiple barcode candidates to handle leading zeros:

```sql
-- Input: '890610501822'
-- Candidates: ['890610501822', '0890610501822', '00890610501822', '89061050182']
```

This handles UPC-12 ↔ EAN-13 conversions automatically.

---

## SQL Execution Guide

### Prerequisites

1. **Database Access**: PostgreSQL superuser or owner of `public` schema
2. **Backup**: Create database backup before running migrations
3. **Migration Files**: Located in `Quiker-ERP/supabase/migrations/`
4. **Supabase CLI** (optional): For managed Supabase projects

### Method 1: Supabase CLI (Recommended for Supabase projects)

```bash
cd Quiker-ERP

# 1. Link to your Supabase project
supabase link --project-ref YOUR_PROJECT_REF

# 2. Apply migration
supabase db push

# 3. Verify
supabase db diff
```

### Method 2: psql Command Line

```bash
cd Quiker-ERP

# 1. Apply main migration
psql -U postgres -d quiker_erp -f supabase/migrations/102_phase102_global_shared_barcode_catalogue.sql

# 2. Verify migration
psql -U postgres -d quiker_erp -f supabase/migrations/102_phase102_global_shared_barcode_catalogue_verification.sql

# 3. Check output for any failures
# Expected: All checks show [✓] symbols
```

### Method 3: Supabase Dashboard SQL Editor

1. Open Supabase Dashboard → SQL Editor
2. Copy contents of `102_phase102_global_shared_barcode_catalogue.sql`
3. Paste and click **Run**
4. Check for errors in output panel
5. Repeat with verification script

### Verification Checklist

After running migration, verify:

```sql
-- Check tables exist
SELECT table_name FROM information_schema.tables 
WHERE table_schema = 'public' 
AND table_name LIKE 'catalogue_%';
-- Expected: 4 rows (catalogue_products, catalogue_product_barcodes, catalogue_categories, catalogue_moderation_queue)

-- Check column added
SELECT column_name FROM information_schema.columns 
WHERE table_name = 'products' AND column_name = 'catalogue_product_id';
-- Expected: 1 row

-- Check functions exist
SELECT proname FROM pg_proc WHERE proname LIKE 'fn_lookup%' OR proname LIKE 'fn_submit%';
-- Expected: 2 rows (fn_lookup_global_product, fn_submit_product_for_approval)

-- Check RLS enabled
SELECT relname, relrowsecurity FROM pg_class 
WHERE relname LIKE 'catalogue_%' AND relkind = 'r';
-- Expected: All rows show relrowsecurity = TRUE

-- Test lookup function
SELECT * FROM fn_lookup_global_product('TEST_BARCODE_123', NULL);
-- Expected: Empty result (no error)
```

### Rollback Procedure

If migration causes issues:

```bash
# Run rollback script
psql -U postgres -d quiker_erp -f supabase/migrations/102_phase102_global_shared_barcode_catalogue_rollback.sql

# Verify rollback
psql -U postgres -d quiker_erp -c "SELECT table_name FROM information_schema.tables WHERE table_name LIKE 'catalogue_%';"
# Expected: 0 rows (all catalogue tables removed)
```

**Warning:** Rollback will:
- ✅ Remove all catalogue tables and data
- ✅ Unlink products from catalogue (set `catalogue_product_id` to NULL)
- ✅ Restore products table to pre-migration state
- ⚠️ Lose any user submissions in moderation queue
- ⚠️ Reintroduce original bug (cross-account lookup failures)

---

## Frontend Integration

### File: `src/lib/barcodeService.ts`

**Function:** `searchProductByBarcodeOnline(rawBarcode: string)`

**Changes Made:**
1. **Priority #1**: Call `fn_lookup_global_product()` RPC first
2. **Fallback Methods**: Retained legacy queries for backward compatibility
3. **Source Identification**: Result includes `source` field indicating origin
4. **Stock Handling**: Sets `stock_quantity: 0` for catalogue products

### Code Example

```typescript
// PHASE 102 — Unified Global Catalogue Lookup
const { data: lookupData, error: lookupErr } = await supabase.rpc(
  'fn_lookup_global_product',
  { 
    p_barcode: clean,
    p_store_id: null // Let RLS handle store context
  }
);

if (!lookupErr && lookupData && lookupData.length > 0) {
  const row = lookupData[0];
  const isFromCatalogue = row.source === 'catalogue' || row.source === 'catalogue_barcode';
  
  const prod: Product = {
    id: row.product_id,
    name: row.product_name,
    stock_quantity: isFromCatalogue ? 0 : Number(row.stock_quantity || 0), // Catalogue has zero stock
    // ... other fields
  };

  return {
    found: true,
    product: prod,
    source: isFromCatalogue ? 'catalogue' : row.source
  };
}
```

### Result Object

```typescript
interface BarcodeSearchResult {
  found: boolean;
  product: Product | null;
  barcode: string;
  source: 'product_barcodes' | 'products' | 'rpc' | 'local' | 'catalogue';
  validation?: BarcodeValidationResult;
}
```

**Source Meanings:**
- `'product_barcodes'`: Found in tenant's explicit barcode table (own inventory)
- `'products'`: Found in tenant's products table (own inventory)
- `'catalogue'`: Found in global catalogue (shared product, not in tenant inventory)
- `'rpc'`: Found via legacy RPC function
- `'local'`: Not found (offline cache or no match)

### UI Considerations

**When `source === 'catalogue'` and `stock_quantity === 0`:**
- Display product details (name, brand, image)
- Show badge: **"From Global Catalogue"**
- Show button: **"Add to My Inventory"** (future enhancement)
- Disable direct purchase (no stock)
- Allow adding purchase order or setting initial price

**Example UI:**
```tsx
{result.source === 'catalogue' && (
  <div className="bg-blue-50 border border-blue-200 rounded p-3 mt-2">
    <p className="text-sm text-blue-800">
      ℹ️ This product is from the Global Catalogue. 
      <button className="underline ml-2">Add to My Inventory</button>
    </p>
  </div>
)}
```

---

## Testing Guide

### Test Environment Setup

**Requirements:**
- Two isolated Supabase accounts:
  - **Old Account**: `old_user@example.com` (has existing products)
  - **New Account**: `new_user@example.com` (empty products table)
- Sample manufacturer barcode: `890610501822`
- Local dev server running (`npm run dev`)

### Test Case 1: Old Account Regression Test

**Goal:** Ensure existing functionality not broken

**Steps:**
1. Login as `old_user@example.com`
2. Navigate to Billing Counter
3. Scan barcode `890610501822`
4. **Expected:**
   - Product found
   - Source: `'product_barcodes'` or `'products'`
   - Stock quantity: Actual inventory count (not 0)
   - Purchase/selling price: Tenant-specific values
   - "Add to Cart" button enabled

**Verification:**
```sql
-- As old account user
SELECT * FROM products WHERE barcode = '890610501822';
-- Should return at least 1 row
```

### Test Case 2: New Account Catalogue Lookup

**Goal:** Verify cross-account product discovery

**Steps:**
1. Login as `new_user@example.com`
2. Navigate to Billing Counter
3. Scan same barcode `890610501822`
4. **Expected BEFORE Migration:**
   - "Product Not Found" error
5. **Expected AFTER Migration:**
   - Product found
   - Source: `'catalogue'`
   - Stock quantity: **0** (not in tenant inventory)
   - Product name, brand, image match old account's product
   - "Add to My Inventory" button visible (if implemented)

**Verification:**
```sql
-- As new account user
SELECT * FROM products WHERE barcode = '890610501822';
-- Should return 0 rows (empty inventory)

-- But global lookup should work:
SELECT * FROM fn_lookup_global_product('890610501822', NULL);
-- Should return 1 row from catalogue
```

### Test Case 3: RLS Verification

**Goal:** Confirm security policies working correctly

**Steps:**
1. Login as regular user (not admin)
2. Open browser DevTools → Network tab
3. Scan barcode
4. Inspect Supabase RPC call response
5. **Expected:**
   - Only approved products returned
   - No pending/rejected products visible
   - No error 403 (Forbidden) or RLS denial

**Verification:**
```sql
-- As regular user (via psql with SET ROLE)
SET ROLE authenticated;
SET request.jwt.claims TO '{"sub": "USER_UUID"}';

SELECT verification_status, COUNT(*) 
FROM catalogue_products 
GROUP BY verification_status;
-- Should show only 'approved' rows (0 for pending/rejected)
```

### Test Case 4: Admin Full Access

**Goal:** Verify admin can manage catalogue

**Steps:**
1. Login as store owner/admin account
2. Navigate to Admin Dashboard (future enhancement: Catalogue Management)
3. Attempt to INSERT new product
4. **Expected:**
   - INSERT succeeds
   - Product visible in moderation queue or directly in catalogue
   - Regular users see product only after `verification_status = 'approved'`

**Verification:**
```sql
-- As admin user
INSERT INTO catalogue_products (
  product_name, brand, manufacturer_gtin, verification_status
) VALUES (
  'Test Product', 'Test Brand', '1234567890123', 'approved'
);
-- Should succeed without RLS denial

-- As regular user
SELECT * FROM catalogue_products WHERE product_name = 'Test Product';
-- Should return 1 row (approved products visible)
```

### Performance Testing

**Goal:** Ensure lookup remains fast

**Method:**
1. Open browser DevTools → Network tab
2. Clear cache
3. Scan barcode 10 times
4. Record response times
5. **Expected:**
   - P50 (median): < 200ms
   - P95: < 500ms
   - P99: < 1000ms
   - No timeout errors

**Database Query Time:**
```sql
EXPLAIN ANALYZE SELECT * FROM fn_lookup_global_product('890610501822', NULL);
-- Check "Execution Time" in output
-- Should be < 50ms with indexes
```

---

## Troubleshooting

### Issue 1: "Product Not Found" Still Occurs After Migration

**Possible Causes:**
1. Migration not applied to database
2. Function `fn_lookup_global_product()` doesn't exist
3. Global catalogue is empty (no approved products)
4. RLS policies blocking access

**Diagnosis:**
```sql
-- Check if function exists
SELECT proname FROM pg_proc WHERE proname = 'fn_lookup_global_product';
-- Expected: 1 row

-- Check catalogue has data
SELECT COUNT(*) FROM catalogue_products WHERE verification_status = 'approved';
-- If 0, catalogue is empty (need backfill or manual data entry)

-- Test function directly
SELECT * FROM fn_lookup_global_product('890610501822', NULL);
-- If error, check error message
```

**Solution:**
- If function missing: Re-run migration script
- If catalogue empty: Run backfill migration or manually insert products
- If RLS error: Verify user is authenticated (`SELECT auth.uid();` returns UUID)

### Issue 2: "RLS Policy Violation" Error

**Error Message:**
```
new row violates row-level security policy for table "catalogue_products"
```

**Possible Causes:**
1. User not authenticated
2. User not authorized as admin/owner
3. RLS policies misconfigured

**Diagnosis:**
```sql
-- Check if user is authenticated
SELECT auth.role(); -- Should return 'authenticated'
SELECT auth.uid();  -- Should return user UUID

-- Check if user is store owner
SELECT is_store_owner(); -- Should return TRUE for admin users

-- Check RLS policies exist
SELECT * FROM pg_policies WHERE tablename = 'catalogue_products';
-- Expected: At least 2 policies (authenticated_users_select_approved, admin_full_access)
```

**Solution:**
- Ensure user is logged in (`supabase.auth.getSession()` returns valid session)
- For admin operations, verify `is_store_owner()` function exists and returns TRUE
- If policies missing, re-run migration script

### Issue 3: Slow Barcode Lookups (> 1 second)

**Possible Causes:**
1. Missing indexes
2. Too many rows in catalogue tables
3. Network latency

**Diagnosis:**
```sql
-- Check indexes exist
SELECT indexname FROM pg_indexes WHERE tablename LIKE 'catalogue%';
-- Expected: idx_catalogue_product_barcodes_barcode, idx_catalogue_products_verification_status

-- Check table sizes
SELECT 
  schemaname, tablename, 
  pg_size_pretty(pg_total_relation_size(schemaname||'.'||tablename)) AS size
FROM pg_tables 
WHERE tablename LIKE 'catalogue%';

-- Profile query
EXPLAIN ANALYZE SELECT * FROM fn_lookup_global_product('890610501822', NULL);
-- Look for "Seq Scan" (bad) vs "Index Scan" (good)
```

**Solution:**
- If indexes missing: Re-run migration script
- If table too large: Consider partitioning or archiving old data
- If network latency: Check Supabase region, consider edge functions

### Issue 4: Duplicate Barcodes Error

**Error Message:**
```
duplicate key value violates unique constraint "catalogue_product_barcodes_barcode_value_key"
```

**Possible Causes:**
1. Barcode already exists in catalogue
2. Attempting to insert same barcode twice

**Diagnosis:**
```sql
-- Check if barcode exists
SELECT cpb.barcode_value, cp.product_name 
FROM catalogue_product_barcodes cpb 
JOIN catalogue_products cp ON cp.id = cpb.catalogue_product_id 
WHERE cpb.barcode_value = '890610501822';
```

**Solution:**
- Use `ON CONFLICT DO NOTHING` or `ON CONFLICT UPDATE` in INSERT
- Check existing barcode before inserting new entry
- Consider linking to existing catalogue product instead of creating new one

---

## Backfill Strategy

### Goal
Populate global catalogue with existing products from established accounts to benefit new users.

### Approach

**Step 1: Identify Common Products**

```sql
-- Find products with same barcode across multiple stores
SELECT 
  p.barcode,
  p.name AS product_name,
  p.brand,
  p.category,
  COUNT(DISTINCT p.store_id) AS store_count,
  MODE() WITHIN GROUP (ORDER BY p.name) AS most_common_name,
  MODE() WITHIN GROUP (ORDER BY p.brand) AS most_common_brand
FROM products p
WHERE p.barcode IS NOT NULL 
  AND LENGTH(p.barcode) >= 8  -- Valid barcode length
GROUP BY p.barcode, p.name, p.brand, p.category
HAVING COUNT(DISTINCT p.store_id) >= 3  -- Appears in at least 3 stores
ORDER BY store_count DESC
LIMIT 100;
```

**Step 2: Insert into Global Catalogue**

```sql
-- Backfill common products (run as admin/service-role)
INSERT INTO catalogue_products (
  product_name,
  brand,
  category,
  manufacturer_gtin,
  verification_status,
  verified_at,
  source_reference
)
SELECT DISTINCT ON (p.barcode)
  p.name AS product_name,
  p.brand,
  p.category,
  p.barcode AS manufacturer_gtin,
  'approved' AS verification_status,  -- Auto-approve common products
  NOW() AS verified_at,
  'backfilled_from_existing_products' AS source_reference
FROM products p
WHERE p.barcode IS NOT NULL 
  AND LENGTH(p.barcode) >= 8
  AND p.barcode NOT IN (SELECT manufacturer_gtin FROM catalogue_products WHERE manufacturer_gtin IS NOT NULL)
GROUP BY p.barcode, p.name, p.brand, p.category
HAVING COUNT(DISTINCT p.store_id) >= 3  -- Consensus from multiple stores
ORDER BY p.barcode, COUNT(DISTINCT p.store_id) DESC;  -- Most common version wins

-- Insert barcodes
INSERT INTO catalogue_product_barcodes (
  catalogue_product_id,
  barcode_value,
  barcode_type,
  is_primary
)
SELECT 
  cp.id AS catalogue_product_id,
  cp.manufacturer_gtin AS barcode_value,
  'EAN-13' AS barcode_type,  -- Adjust based on barcode format
  TRUE AS is_primary
FROM catalogue_products cp
WHERE cp.manufacturer_gtin IS NOT NULL
  AND cp.id NOT IN (SELECT catalogue_product_id FROM catalogue_product_barcodes);
```

**Step 3: Link Existing Products**

```sql
-- Link tenant products to catalogue entries
UPDATE products p
SET catalogue_product_id = cp.id
FROM catalogue_products cp
WHERE p.barcode = cp.manufacturer_gtin
  AND p.catalogue_product_id IS NULL;

-- Verify linkage
SELECT 
  COUNT(*) AS total_products,
  COUNT(catalogue_product_id) AS linked_products,
  ROUND(100.0 * COUNT(catalogue_product_id) / COUNT(*), 2) AS linkage_percentage
FROM products;
```

**Step 4: Verify Backfill**

```sql
-- Check catalogue population
SELECT 
  verification_status,
  COUNT(*) AS product_count
FROM catalogue_products
GROUP BY verification_status;

-- Check barcode coverage
SELECT COUNT(*) AS barcode_count FROM catalogue_product_barcodes;

-- Test lookup
SELECT * FROM fn_lookup_global_product('890610501822', NULL);
```

### Backfill Script

Create `Quiker-ERP/supabase/migrations/103_backfill_global_catalogue.sql`:

```sql
-- ============================================================================
-- PHASE 102 — BACKFILL GLOBAL CATALOGUE FROM EXISTING PRODUCTS
-- ============================================================================

DO $$
DECLARE
  v_inserted_products INTEGER;
  v_inserted_barcodes INTEGER;
  v_linked_products INTEGER;
BEGIN
  RAISE NOTICE '=== GLOBAL CATALOGUE BACKFILL STARTED ===';
  
  -- Step 1: Insert common products
  WITH common_products AS (
    SELECT DISTINCT ON (p.barcode)
      p.name AS product_name,
      p.brand,
      p.category,
      p.barcode AS manufacturer_gtin,
      p.image_url
    FROM products p
    WHERE p.barcode IS NOT NULL 
      AND LENGTH(p.barcode) >= 8
      AND p.barcode NOT IN (SELECT manufacturer_gtin FROM catalogue_products WHERE manufacturer_gtin IS NOT NULL)
    GROUP BY p.barcode, p.name, p.brand, p.category, p.image_url
    HAVING COUNT(DISTINCT p.store_id) >= 2  -- Lowered threshold for initial backfill
    ORDER BY p.barcode, COUNT(DISTINCT p.store_id) DESC
  )
  INSERT INTO catalogue_products (
    product_name, brand, category, manufacturer_gtin, image_url,
    verification_status, verified_at, source_reference
  )
  SELECT 
    product_name, brand, category, manufacturer_gtin, image_url,
    'approved', NOW(), 'backfilled_phase102'
  FROM common_products;
  
  GET DIAGNOSTICS v_inserted_products = ROW_COUNT;
  RAISE NOTICE 'Inserted % products into catalogue', v_inserted_products;
  
  -- Step 2: Insert barcodes
  INSERT INTO catalogue_product_barcodes (
    catalogue_product_id, barcode_value, barcode_type, is_primary
  )
  SELECT 
    cp.id, cp.manufacturer_gtin, 'EAN-13', TRUE
  FROM catalogue_products cp
  WHERE cp.manufacturer_gtin IS NOT NULL
    AND cp.source_reference = 'backfilled_phase102'
    AND NOT EXISTS (
      SELECT 1 FROM catalogue_product_barcodes 
      WHERE catalogue_product_id = cp.id
    );
  
  GET DIAGNOSTICS v_inserted_barcodes = ROW_COUNT;
  RAISE NOTICE 'Inserted % barcodes into catalogue', v_inserted_barcodes;
  
  -- Step 3: Link existing products
  UPDATE products p
  SET catalogue_product_id = cp.id
  FROM catalogue_products cp
  WHERE p.barcode = cp.manufacturer_gtin
    AND p.catalogue_product_id IS NULL;
  
  GET DIAGNOSTICS v_linked_products = ROW_COUNT;
  RAISE NOTICE 'Linked % existing products to catalogue', v_linked_products;
  
  RAISE NOTICE '=== BACKFILL COMPLETED ===';
END $$;

-- Verification
SELECT 
  'Backfill Complete' AS status,
  (SELECT COUNT(*) FROM catalogue_products) AS catalogue_products,
  (SELECT COUNT(*) FROM catalogue_product_barcodes) AS catalogue_barcodes,
  (SELECT COUNT(*) FROM products WHERE catalogue_product_id IS NOT NULL) AS linked_products;
```

---

## Summary

Phase 102 delivers a **production-ready global shared barcode catalogue** that:

✅ Fixes cross-account product lookup failures  
✅ Preserves tenant isolation for sensitive data  
✅ Provides unified lookup function (single database round-trip)  
✅ Enforces proper RLS security (authenticated users, approved products only)  
✅ Supports future enhancements (user submissions, moderation workflow, analytics)  

**Next Steps:**
1. Execute SQL migrations in Supabase
2. Run verification script
3. Test with two isolated accounts
4. Consider backfill migration for existing products
5. Implement "Add to My Inventory" UI workflow

**Questions or Issues?**
- Review troubleshooting section
- Check Supabase logs for RLS denials
- Verify function execution with `EXPLAIN ANALYZE`
- Test RLS policies with `SET ROLE authenticated`

---

**END OF GUIDE**
