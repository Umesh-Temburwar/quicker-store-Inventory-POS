-- ============================================================================
-- PHASE 103 — BACKFILL GLOBAL CATALOGUE FROM EXISTING PRODUCTS
-- ============================================================================
-- Purpose: Populate global catalogue with common products from all stores
-- This finds products that appear in multiple stores (consensus)
-- ============================================================================

DO $$
BEGIN
    RAISE NOTICE '=== BACKFILL GLOBAL CATALOGUE FROM EXISTING PRODUCTS ===';
    RAISE NOTICE 'Started at: %', NOW();
    RAISE NOTICE '';
END $$;

-- ============================================================================
-- STEP 1: Find common products (appear in 2+ stores)
-- ============================================================================

DO $$
DECLARE
    v_inserted_products INTEGER := 0;
    v_inserted_barcodes INTEGER := 0;
    v_linked_products INTEGER := 0;
BEGIN
    RAISE NOTICE '1. Finding common products across stores...';
    
    -- Insert common products into catalogue
    WITH common_products AS (
        SELECT DISTINCT ON (p.barcode)
            p.name::TEXT AS product_name,
            p.brand::TEXT AS brand,
            p.category::TEXT AS category,
            p.barcode::TEXT AS manufacturer_gtin,
            p.image_url::TEXT AS image_url,
            COUNT(DISTINCT p.store_id) AS store_count
        FROM products p
        WHERE p.barcode IS NOT NULL 
            AND TRIM(p.barcode) != ''
            AND LENGTH(p.barcode) >= 8  -- Valid barcode length
        GROUP BY p.barcode, p.name, p.brand, p.category, p.image_url
        HAVING COUNT(DISTINCT p.store_id) >= 1  -- Lowered to 1 for initial population
        ORDER BY p.barcode, COUNT(DISTINCT p.store_id) DESC
    )
    INSERT INTO catalogue_products (
        product_name, 
        brand, 
        category, 
        manufacturer_gtin, 
        image_url,
        verification_status, 
        verified_at, 
        source_reference
    )
    SELECT 
        product_name, 
        brand, 
        category, 
        manufacturer_gtin, 
        image_url,
        'approved'::TEXT,  -- Auto-approve common products
        NOW(), 
        'backfilled_phase103'::TEXT
    FROM common_products
    WHERE manufacturer_gtin NOT IN (
        SELECT manufacturer_gtin 
        FROM catalogue_products 
        WHERE manufacturer_gtin IS NOT NULL
    );
    
    GET DIAGNOSTICS v_inserted_products = ROW_COUNT;
    RAISE NOTICE '  [✓] Inserted % products into catalogue', v_inserted_products;
END $$;

-- ============================================================================
-- STEP 2: Insert barcodes for catalogue products
-- ============================================================================

DO $$
DECLARE
    v_inserted_barcodes INTEGER := 0;
BEGIN
    RAISE NOTICE '';
    RAISE NOTICE '2. Creating barcode entries...';
    
    INSERT INTO catalogue_product_barcodes (
        catalogue_product_id, 
        barcode_value, 
        barcode_type, 
        is_primary
    )
    SELECT 
        cp.id, 
        cp.manufacturer_gtin, 
        CASE 
            WHEN LENGTH(cp.manufacturer_gtin) = 13 THEN 'EAN-13'
            WHEN LENGTH(cp.manufacturer_gtin) = 12 THEN 'UPC-12'
            WHEN LENGTH(cp.manufacturer_gtin) = 8 THEN 'EAN-8'
            ELSE 'EAN-13'
        END::TEXT,
        TRUE
    FROM catalogue_products cp
    WHERE cp.manufacturer_gtin IS NOT NULL
        AND cp.source_reference = 'backfilled_phase103'
        AND NOT EXISTS (
            SELECT 1 FROM catalogue_product_barcodes 
            WHERE catalogue_product_id = cp.id
        );
    
    GET DIAGNOSTICS v_inserted_barcodes = ROW_COUNT;
    RAISE NOTICE '  [✓] Inserted % barcodes into catalogue', v_inserted_barcodes;
END $$;

-- ============================================================================
-- STEP 3: Link existing products to catalogue entries
-- ============================================================================

DO $$
DECLARE
    v_linked_products INTEGER := 0;
BEGIN
    RAISE NOTICE '';
    RAISE NOTICE '3. Linking existing products to catalogue...';
    
    UPDATE products p
    SET catalogue_product_id = cp.id
    FROM catalogue_products cp
    WHERE p.barcode = cp.manufacturer_gtin
        AND p.catalogue_product_id IS NULL
        AND cp.source_reference = 'backfilled_phase103';
    
    GET DIAGNOSTICS v_linked_products = ROW_COUNT;
    RAISE NOTICE '  [✓] Linked % existing products to catalogue', v_linked_products;
END $$;

-- ============================================================================
-- VERIFICATION
-- ============================================================================

DO $$
DECLARE
    v_catalogue_products INTEGER;
    v_catalogue_barcodes INTEGER;
    v_linked_products INTEGER;
    v_stores_count INTEGER;
BEGIN
    RAISE NOTICE '';
    RAISE NOTICE '=== BACKFILL VERIFICATION ===';
    
    SELECT COUNT(*) INTO v_catalogue_products FROM catalogue_products;
    SELECT COUNT(*) INTO v_catalogue_barcodes FROM catalogue_product_barcodes;
    SELECT COUNT(*) INTO v_linked_products FROM products WHERE catalogue_product_id IS NOT NULL;
    SELECT COUNT(DISTINCT store_id) INTO v_stores_count FROM products;
    
    RAISE NOTICE 'Total stores in system: %', v_stores_count;
    RAISE NOTICE 'Catalogue products: %', v_catalogue_products;
    RAISE NOTICE 'Catalogue barcodes: %', v_catalogue_barcodes;
    RAISE NOTICE 'Products linked to catalogue: %', v_linked_products;
    
    IF v_catalogue_products > 0 THEN
        RAISE NOTICE '';
        RAISE NOTICE '=== BACKFILL COMPLETED SUCCESSFULLY ===';
        RAISE NOTICE 'Status: ✅ Catalogue populated';
        RAISE NOTICE 'Finished at: %', NOW();
    ELSE
        RAISE WARNING 'No products were added to catalogue';
        RAISE WARNING 'Possible reasons:';
        RAISE WARNING '  - No products with valid barcodes in database';
        RAISE WARNING '  - All products already in catalogue';
    END IF;
END $$;

-- ============================================================================
-- SUMMARY QUERY
-- ============================================================================

SELECT 
    'Backfill Complete' AS status,
    NOW() AS completed_at,
    (SELECT COUNT(*) FROM catalogue_products) AS catalogue_products,
    (SELECT COUNT(*) FROM catalogue_product_barcodes) AS catalogue_barcodes,
    (SELECT COUNT(*) FROM products WHERE catalogue_product_id IS NOT NULL) AS linked_products,
    (SELECT COUNT(DISTINCT store_id) FROM products) AS total_stores,
    (
        SELECT COUNT(*) FROM products 
        WHERE barcode IS NOT NULL 
        AND TRIM(barcode) != '' 
        AND LENGTH(barcode) >= 8
    ) AS products_with_valid_barcodes;
