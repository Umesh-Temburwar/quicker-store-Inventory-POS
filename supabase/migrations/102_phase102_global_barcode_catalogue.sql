-- ============================================================================
-- PHASE 102 — FRESH INSTALLATION (DROPS EXISTING TABLES)
-- ============================================================================
-- WARNING: This will DROP existing catalogue tables
-- Only run this if you want to start fresh
-- ============================================================================

DO $$
BEGIN
    RAISE NOTICE '=== PHASE 102 FRESH INSTALLATION ===';
    RAISE NOTICE 'WARNING: Dropping existing catalogue tables...';
    RAISE NOTICE '';
END $$;

-- Drop existing tables (CASCADE removes dependencies)
DROP TABLE IF EXISTS catalogue_moderation_queue CASCADE;
DROP TABLE IF EXISTS catalogue_product_barcodes CASCADE;
DROP TABLE IF EXISTS catalogue_products CASCADE;
DROP TABLE IF EXISTS catalogue_categories CASCADE;

-- Drop existing functions
DROP FUNCTION IF EXISTS fn_lookup_global_product(TEXT, UUID);
DROP FUNCTION IF EXISTS fn_submit_product_for_approval(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID);

-- Drop column from products table
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'products' 
        AND column_name = 'catalogue_product_id'
    ) THEN
        ALTER TABLE products DROP COLUMN catalogue_product_id;
        RAISE NOTICE '[✓] Dropped catalogue_product_id column from products';
    END IF;
END $$;

DO $$
BEGIN
    RAISE NOTICE '[✓] Cleanup completed';
    RAISE NOTICE '';
    RAISE NOTICE '=== NOW CREATING FRESH TABLES ===';
    RAISE NOTICE '';
END $$;

-- ============================================================================
-- CREATE TABLES
-- ============================================================================

-- Table: catalogue_products (Global product metadata)
CREATE TABLE catalogue_products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_name TEXT NOT NULL,
    brand TEXT,
    category TEXT,
    manufacturer_gtin TEXT,
    image_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    verification_status TEXT DEFAULT 'pending' CHECK (verification_status IN ('pending', 'approved', 'rejected')),
    verified_at TIMESTAMPTZ,
    source_reference TEXT
);

-- Table: catalogue_product_barcodes (Multiple barcodes per product)
CREATE TABLE catalogue_product_barcodes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    catalogue_product_id UUID NOT NULL REFERENCES catalogue_products(id) ON DELETE CASCADE,
    barcode_value TEXT NOT NULL,
    barcode_type TEXT DEFAULT 'EAN-13' CHECK (barcode_type IN ('EAN-13', 'UPC-12', 'EAN-8', 'CODE-128', 'QR')),
    is_primary BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Table: catalogue_categories (Shared taxonomy)
CREATE TABLE catalogue_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_name TEXT NOT NULL UNIQUE,
    parent_category_id UUID REFERENCES catalogue_categories(id) ON DELETE SET NULL,
    icon TEXT,
    sort_order INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Table: catalogue_moderation_queue (User submissions)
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

-- Add column to products table
ALTER TABLE products ADD COLUMN catalogue_product_id UUID REFERENCES catalogue_products(id) ON DELETE SET NULL;

DO $$
BEGIN
    RAISE NOTICE '[✓] All tables created';
END $$;

-- ============================================================================
-- CREATE CONSTRAINTS
-- ============================================================================

ALTER TABLE catalogue_products 
ADD CONSTRAINT catalogue_products_manufacturer_gtin_key 
UNIQUE (manufacturer_gtin);

ALTER TABLE catalogue_product_barcodes 
ADD CONSTRAINT catalogue_product_barcodes_barcode_value_key 
UNIQUE (barcode_value);

DO $$
BEGIN
    RAISE NOTICE '[✓] Constraints added';
END $$;

-- ============================================================================
-- CREATE INDEXES
-- ============================================================================

CREATE INDEX idx_catalogue_product_barcodes_barcode 
ON catalogue_product_barcodes(barcode_value);

CREATE INDEX idx_catalogue_products_verification_status 
ON catalogue_products(verification_status);

CREATE INDEX idx_products_catalogue_product_id 
ON products(catalogue_product_id);

CREATE INDEX idx_moderation_queue_status 
ON catalogue_moderation_queue(status);

CREATE INDEX idx_moderation_queue_submitted_by 
ON catalogue_moderation_queue(submitted_by);

DO $$
BEGIN
    RAISE NOTICE '[✓] Indexes created';
END $$;

-- ============================================================================
-- CREATE FUNCTIONS
-- ============================================================================

CREATE OR REPLACE FUNCTION fn_lookup_global_product(
    p_barcode TEXT,
    p_store_id UUID DEFAULT NULL
)
RETURNS TABLE (
    product_id UUID,
    product_name TEXT,
    barcode TEXT,
    brand TEXT,
    category TEXT,
    unit TEXT,
    purchase_price NUMERIC,
    selling_price NUMERIC,
    stock_quantity NUMERIC,
    min_stock_alert NUMERIC,
    shelf_life_days INTEGER,
    image_url TEXT,
    is_active BOOLEAN,
    created_at TIMESTAMPTZ,
    source TEXT
) AS $$
DECLARE
    v_store_id UUID;
    v_barcode_clean TEXT;
    v_barcodes TEXT[];
BEGIN
    v_store_id := COALESCE(p_store_id, auth.uid());
    v_barcode_clean := TRIM(p_barcode);
    
    v_barcodes := ARRAY[
        v_barcode_clean,
        '0' || v_barcode_clean,
        '00' || v_barcode_clean,
        LTRIM(v_barcode_clean, '0')
    ];
    
    -- PRIORITY 1: Tenant's product_barcodes
    RETURN QUERY
    SELECT 
        p.id, 
        p.name::TEXT, 
        pb.barcode::TEXT, 
        p.brand::TEXT, 
        p.category::TEXT, 
        p.unit::TEXT,
        p.purchase_price, 
        p.selling_price, 
        p.stock_quantity, 
        p.min_stock_alert,
        p.shelf_life_days, 
        p.image_url::TEXT, 
        p.is_active, 
        p.created_at,
        'product_barcodes'::TEXT
    FROM product_barcodes pb
    JOIN products p ON p.id = pb.product_id
    WHERE pb.barcode = ANY(v_barcodes)
      AND (v_store_id IS NULL OR p.store_id = v_store_id)
    LIMIT 1;
    
    IF FOUND THEN RETURN; END IF;
    
    -- PRIORITY 2: Tenant's products
    RETURN QUERY
    SELECT 
        p.id, 
        p.name::TEXT, 
        p.barcode::TEXT, 
        p.brand::TEXT, 
        p.category::TEXT, 
        p.unit::TEXT,
        p.purchase_price, 
        p.selling_price, 
        p.stock_quantity, 
        p.min_stock_alert,
        p.shelf_life_days, 
        p.image_url::TEXT, 
        p.is_active, 
        p.created_at,
        'products'::TEXT
    FROM products p
    WHERE p.barcode = ANY(v_barcodes)
      AND (v_store_id IS NULL OR p.store_id = v_store_id)
    LIMIT 1;
    
    IF FOUND THEN RETURN; END IF;
    
    -- PRIORITY 3: Global catalogue_product_barcodes
    RETURN QUERY
    SELECT 
        cp.id, 
        cp.product_name::TEXT, 
        cpb.barcode_value::TEXT, 
        cp.brand::TEXT, 
        cp.category::TEXT, 
        'Piece'::TEXT AS unit,
        0::NUMERIC AS purchase_price, 
        0::NUMERIC AS selling_price, 
        0::NUMERIC AS stock_quantity,
        5::NUMERIC AS min_stock_alert,
        7::INTEGER AS shelf_life_days,
        cp.image_url::TEXT, 
        TRUE AS is_active, 
        cp.created_at,
        'catalogue_barcode'::TEXT
    FROM catalogue_product_barcodes cpb
    JOIN catalogue_products cp ON cp.id = cpb.catalogue_product_id
    WHERE cpb.barcode_value = ANY(v_barcodes)
      AND cp.verification_status = 'approved'
    LIMIT 1;
    
    IF FOUND THEN RETURN; END IF;
    
    -- PRIORITY 4: Global catalogue_products by GTIN
    RETURN QUERY
    SELECT 
        cp.id, 
        cp.product_name::TEXT, 
        cp.manufacturer_gtin::TEXT, 
        cp.brand::TEXT, 
        cp.category::TEXT,
        'Piece'::TEXT AS unit,
        0::NUMERIC AS purchase_price,
        0::NUMERIC AS selling_price,
        0::NUMERIC AS stock_quantity,
        5::NUMERIC AS min_stock_alert,
        7::INTEGER AS shelf_life_days,
        cp.image_url::TEXT, 
        TRUE AS is_active, 
        cp.created_at,
        'catalogue'::TEXT
    FROM catalogue_products cp
    WHERE cp.manufacturer_gtin = ANY(v_barcodes)
      AND cp.verification_status = 'approved'
    LIMIT 1;
    
    RETURN;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION fn_submit_product_for_approval(
    p_product_name TEXT,
    p_brand TEXT,
    p_category TEXT,
    p_manufacturer_gtin TEXT,
    p_barcode_value TEXT,
    p_image_url TEXT DEFAULT NULL,
    p_source_reference TEXT DEFAULT NULL,
    p_submitted_by UUID DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_submission_id UUID;
    v_user_id UUID;
BEGIN
    v_user_id := COALESCE(p_submitted_by, auth.uid());
    
    INSERT INTO catalogue_moderation_queue (
        product_name, brand, category, manufacturer_gtin, 
        barcode_value, image_url, submitted_by, status
    ) VALUES (
        p_product_name, p_brand, p_category, p_manufacturer_gtin,
        p_barcode_value, p_image_url, v_user_id, 'pending'
    )
    RETURNING id INTO v_submission_id;
    
    RETURN v_submission_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DO $$
BEGIN
    RAISE NOTICE '[✓] Functions created';
END $$;

-- ============================================================================
-- ENABLE RLS
-- ============================================================================

ALTER TABLE catalogue_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalogue_product_barcodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalogue_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalogue_moderation_queue ENABLE ROW LEVEL SECURITY;

-- Drop existing policies (safe)
DROP POLICY IF EXISTS authenticated_users_select_approved ON catalogue_products;
DROP POLICY IF EXISTS authenticated_users_select_barcodes ON catalogue_product_barcodes;
DROP POLICY IF EXISTS authenticated_users_select_categories ON catalogue_categories;
DROP POLICY IF EXISTS admin_full_access ON catalogue_products;
DROP POLICY IF EXISTS admin_full_access_barcodes ON catalogue_product_barcodes;
DROP POLICY IF EXISTS admin_full_access_categories ON catalogue_categories;
DROP POLICY IF EXISTS admin_full_access_moderation ON catalogue_moderation_queue;

-- Create policies
CREATE POLICY authenticated_users_select_approved 
ON catalogue_products FOR SELECT 
USING (auth.role() = 'authenticated' AND verification_status = 'approved');

CREATE POLICY authenticated_users_select_barcodes 
ON catalogue_product_barcodes FOR SELECT 
USING (
    auth.role() = 'authenticated' 
    AND EXISTS (
        SELECT 1 FROM catalogue_products 
        WHERE id = catalogue_product_barcodes.catalogue_product_id 
        AND verification_status = 'approved'
    )
);

CREATE POLICY authenticated_users_select_categories 
ON catalogue_categories FOR SELECT 
USING (auth.role() = 'authenticated' AND is_active = TRUE);

CREATE POLICY admin_full_access 
ON catalogue_products FOR ALL 
USING (is_store_owner()) 
WITH CHECK (is_store_owner());

CREATE POLICY admin_full_access_barcodes 
ON catalogue_product_barcodes FOR ALL 
USING (is_store_owner()) 
WITH CHECK (is_store_owner());

CREATE POLICY admin_full_access_categories 
ON catalogue_categories FOR ALL 
USING (is_store_owner()) 
WITH CHECK (is_store_owner());

CREATE POLICY admin_full_access_moderation 
ON catalogue_moderation_queue FOR ALL 
USING (is_store_owner()) 
WITH CHECK (is_store_owner());

DO $$
BEGIN
    RAISE NOTICE '[✓] RLS policies created';
END $$;

-- ============================================================================
-- VERIFICATION
-- ============================================================================

DO $$
BEGIN
    RAISE NOTICE '';
    RAISE NOTICE '=== VERIFICATION ===';
    RAISE NOTICE 'Tables: %', (SELECT COUNT(*) FROM information_schema.tables WHERE table_name LIKE 'catalogue_%');
    RAISE NOTICE 'Functions: %', (SELECT COUNT(*) FROM pg_proc WHERE proname LIKE 'fn_%catalogue%' OR proname LIKE 'fn_lookup_global%' OR proname LIKE 'fn_submit%');
    RAISE NOTICE 'Policies: %', (SELECT COUNT(*) FROM pg_policies WHERE tablename LIKE 'catalogue_%');
    RAISE NOTICE 'Indexes: %', (SELECT COUNT(*) FROM pg_indexes WHERE indexname LIKE '%catalogue%');
    
    PERFORM fn_lookup_global_product('TEST', NULL);
    RAISE NOTICE 'Function test: [✓] PASSED';
    
    RAISE NOTICE '';
    RAISE NOTICE '=== PHASE 102 FRESH INSTALLATION COMPLETED ===';
    RAISE NOTICE 'Status: ✅ READY FOR USE';
END $$;

SELECT 
    'Phase 102 Fresh Installation' AS operation,
    NOW() AS completed_at,
    (SELECT COUNT(*) FROM catalogue_products) AS products,
    (SELECT COUNT(*) FROM catalogue_product_barcodes) AS barcodes;
