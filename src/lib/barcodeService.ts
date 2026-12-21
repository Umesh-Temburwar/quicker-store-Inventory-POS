/**
 * Yogeshwari Dairy Shop ERP - Barcode Lookup & Resolution Service
 * 
 * Provides robust barcode lookup with:
 * - Leading zero normalization (e.g. '890610501822' <-> '0890610501822')
 * - Direct Supabase table queries on `product_barcodes` and `products`
 * - Fallback to RPC function `fn_search_product_by_barcode`
 * - Consistent mapping to `Product` model
 */

import { supabase } from './supabase';
import {
  PRODUCT_BARCODE_SELECT_COLS,
  PRODUCT_CATALOGUE_SELECT_COLS
} from './supabaseColumns';
import { Product, ProductCategory, ProductUnit } from '../types';
import { validateBarcode, BarcodeValidationResult } from '../utils/barcodeChecksum';

export interface BarcodeSearchResult {
  found: boolean;
  product: Product | null;
  barcode: string;
  source: 'product_barcodes' | 'products' | 'rpc' | 'local' | 'catalogue';
  validation?: BarcodeValidationResult;
}

/**
 * Generate variations of a barcode to handle leading zero differences
 * e.g., '890610501822' -> ['890610501822', '0890610501822']
 */
export function getBarcodeCandidates(rawBarcode: string): string[] {
  const clean = rawBarcode.trim();
  if (!clean) return [];

  const candidates = new Set<string>();
  candidates.add(clean);

  // If it doesn't start with 0, add version with leading 0 (EAN-13 from UPC-12)
  if (!clean.startsWith('0')) {
    candidates.add('0' + clean);
    candidates.add('00' + clean);
  }

  // Version with leading zeros stripped
  const noZero = clean.replace(/^0+/, '');
  if (noZero) {
    candidates.add(noZero);
    candidates.add('0' + noZero);
  }

  return Array.from(candidates);
}

/**
 * Lookup product across all barcode tables in Supabase
 * PHASE 102: Prioritizes Global Shared Catalogue for cross-account product discovery
 */
export async function searchProductByBarcodeOnline(rawBarcode: string): Promise<BarcodeSearchResult> {
  const clean = rawBarcode.trim();
  if (!clean || !supabase) {
    return { found: false, product: null, barcode: clean, source: 'local' };
  }

  const candidates = getBarcodeCandidates(clean);

  // ============================================================================
  // PHASE 102 — UNIFIED GLOBAL CATALOGUE LOOKUP (PRIORITY #1)
  // ============================================================================
  // This RPC function searches BOTH tenant inventory AND global catalogue
  // in the correct priority order while respecting RLS policies:
  // 1. Tenant's product_barcodes (own inventory)
  // 2. Tenant's products table (own inventory)
  // 3. Global catalogue_product_barcodes (shared approved products)
  // 4. Global catalogue_products (shared approved products)
  //
  // Benefits:
  // - Single database round-trip instead of multiple fallback queries
  // - Automatic RLS enforcement (authenticated users see only approved catalogue)
  // - Cross-account product discovery (new accounts can find manufacturer barcodes)
  // - Preserves tenant isolation (own inventory checked first)
  // ============================================================================
  try {
    const { data: lookupData, error: lookupErr } = await supabase.rpc(
      'fn_lookup_global_product',
      { 
        p_barcode: clean,
        p_store_id: null // Let RLS handle store context automatically
      }
    );

    if (!lookupErr && lookupData && lookupData.length > 0) {
      const row = lookupData[0];
      
      // Determine if result came from tenant inventory or global catalogue
      const isFromCatalogue = row.source === 'catalogue' || row.source === 'catalogue_barcode';
      const isTenantInventory = row.source === 'product_barcodes' || row.source === 'products';
      
      const prod: Product = {
        id: row.product_id,
        name: row.product_name,
        category: (row.category as ProductCategory) || 'Bakery & Extras',
        unit: (row.unit as ProductUnit) || 'Piece',
        brand: row.brand || undefined,
        purchase_price: Number(row.purchase_price || 0),
        selling_price: Number(row.selling_price || 0),
        stock_quantity: isFromCatalogue ? 0 : Number(row.stock_quantity || 0), // Catalogue has zero stock
        min_stock_alert: Number(row.min_stock_alert || 5),
        shelf_life_days: Number(row.shelf_life_days || 7),
        barcode: row.barcode || clean,
        image_url: row.image_url || undefined,
        is_active: row.is_active ?? true,
        created_at: row.created_at || new Date().toISOString()
      };

      return {
        found: true,
        product: prod,
        barcode: row.barcode || clean,
        source: isFromCatalogue ? 'catalogue' : (isTenantInventory ? row.source as any : 'rpc'),
        validation: validateBarcode(row.barcode || clean)
      };
    }
  } catch (err) {
    console.warn('[BarcodeService] fn_lookup_global_product error:', err);
    // Continue to legacy fallback methods if RPC fails
  }

  // ============================================================================
  // LEGACY FALLBACK METHODS (PHASE 101 AND EARLIER)
  // ============================================================================
  // These are retained for backward compatibility and emergency fallback
  // If Migration 102 hasn't been applied yet, these will still work
  // ============================================================================

  // 1. Direct query on public.product_barcodes joining products
  try {
    const { data, error } = await supabase
      .from('product_barcodes')
      .select(`
        barcode,
        product_id,
        products (
          id,
          name,
          category,
          unit,
          purchase_price,
          selling_price,
          stock_quantity,
          min_stock_alert,
          shelf_life_days,
          brand,
          barcode,
          image_url,
          is_active,
          created_at
        )
      `)
      .in('barcode', candidates)
      .limit(1);

    if (!error && data && data.length > 0) {
      const match = data[0];
      const p = match.products as any;
      if (p) {
        const prod: Product = {
          id: p.id,
          name: p.name,
          category: (p.category as ProductCategory) || 'Bakery & Extras',
          unit: (p.unit as ProductUnit) || 'Piece',
          purchase_price: Number(p.purchase_price || 0),
          selling_price: Number(p.selling_price || 0),
          stock_quantity: Number(p.stock_quantity || 0),
          min_stock_alert: Number(p.min_stock_alert || 5),
          shelf_life_days: Number(p.shelf_life_days || 7),
          brand: p.brand || undefined,
          barcode: match.barcode || p.barcode || clean,
          image_url: p.image_url || undefined,
          is_active: p.is_active ?? true,
          created_at: p.created_at || new Date().toISOString()
        };
        return { found: true, product: prod, barcode: match.barcode, source: 'product_barcodes' };
      }
    }
  } catch (err) {
    console.warn('[BarcodeService] product_barcodes lookup error:', err);
  }

  // 2. Direct query on public.products table (explicit slim columns)
  try {
    const { data: pData, error: pErr } = await supabase
      .from('products')
      .select(PRODUCT_BARCODE_SELECT_COLS)
      .in('barcode', candidates)
      .limit(1);

    if (!pErr && pData && pData.length > 0) {
      const p = pData[0];
      const prod: Product = {
        id: p.id,
        name: p.name,
        category: (p.category as ProductCategory) || 'Bakery & Extras',
        unit: (p.unit as ProductUnit) || 'Piece',
        purchase_price: Number(p.purchase_price || 0),
        selling_price: Number(p.selling_price || 0),
        stock_quantity: Number(p.stock_quantity || 0),
        min_stock_alert: Number(p.min_stock_alert || 5),
        shelf_life_days: Number(p.shelf_life_days || 7),
        brand: p.brand || undefined,
        barcode: p.barcode || clean,
        image_url: p.image_url || undefined,
        is_active: p.is_active ?? true,
        created_at: p.created_at || new Date().toISOString()
      };
      return { found: true, product: prod, barcode: p.barcode || clean, source: 'products' };
    }
  } catch (err) {
    console.warn('[BarcodeService] products table lookup error:', err);
  }

  // 3. Call legacy RPC fn_search_product_by_barcode
  try {
    const { data: rpcData, error: rpcErr } = await supabase.rpc(
      'fn_search_product_by_barcode',
      { p_barcode: clean }
    );

    if (!rpcErr && rpcData && rpcData.length > 0 && rpcData[0].found) {
      const row = rpcData[0];
      const prod: Product = {
        id: row.product_id,
        name: row.product_name,
        category: (row.category as ProductCategory) || 'Bakery & Extras',
        unit: (row.unit as ProductUnit) || 'Piece',
        brand: row.brand || undefined,
        purchase_price: Number(row.purchase_price || 0),
        selling_price: Number(row.selling_price || 0),
        stock_quantity: Number(row.current_stock || 0),
        min_stock_alert: 5,
        barcode: row.barcode || clean,
        image_url: row.image_url || undefined,
        is_active: true,
        created_at: new Date().toISOString()
      };
      return { found: true, product: prod, barcode: row.barcode || clean, source: 'rpc' };
    }
  } catch (err) {
    console.warn('[BarcodeService] RPC lookup fallback error:', err);
  }

  // 4. Direct lookup in legacy product_catalogue table (explicit columns)
  try {
    const { data: catData, error: catErr } = await supabase
      .from('product_catalogue')
      .select(PRODUCT_CATALOGUE_SELECT_COLS)
      .in('barcode', candidates)
      .limit(1);

    if (!catErr && catData && catData.length > 0) {
      const c = catData[0];
      const prod: Product = {
        id: c.id,
        name: c.product_name,
        category: (c.category as ProductCategory) || 'Bakery & Extras',
        unit: (c.quantity_unit as ProductUnit) || 'Piece',
        purchase_price: 0,
        selling_price: Number(c.selling_price || c.mrp || 0),
        stock_quantity: 0, // CATALOGUE HAS ZERO STOCK BY DEFINITION
        min_stock_alert: 5,
        brand: c.brand || undefined,
        barcode: c.barcode || clean,
        image_url: c.image_url || undefined,
        is_active: true,
        created_at: c.created_at || new Date().toISOString()
      };
      return {
        found: true,
        product: prod,
        barcode: c.barcode || clean,
        source: 'catalogue',
        validation: validateBarcode(clean)
      };
    }
  } catch (err) {
    console.warn('[BarcodeService] product_catalogue table lookup error:', err);
  }

  // 5. Partial match on barcode substring or product name (for torn/damaged labels)
  if (clean.length >= 4) {
    try {
      const { data: partData, error: partErr } = await supabase
        .from('products')
        .select(PRODUCT_BARCODE_SELECT_COLS)
        .or(`barcode.ilike.%${clean}%,name.ilike.%${clean}%`)
        .limit(1);

      if (!partErr && partData && partData.length > 0) {
        const p = partData[0];
        const prod: Product = {
          id: p.id,
          name: p.name,
          category: (p.category as ProductCategory) || 'Bakery & Extras',
          unit: (p.unit as ProductUnit) || 'Piece',
          purchase_price: Number(p.purchase_price || 0),
          selling_price: Number(p.selling_price || 0),
          stock_quantity: Number(p.stock_quantity || 0),
          min_stock_alert: Number(p.min_stock_alert || 5),
          shelf_life_days: Number(p.shelf_life_days || 7),
          brand: p.brand || undefined,
          barcode: p.barcode || clean,
          image_url: p.image_url || undefined,
          is_active: p.is_active ?? true,
          created_at: p.created_at || new Date().toISOString()
        };
        return {
          found: true,
          product: prod,
          barcode: p.barcode || clean,
          source: 'products',
          validation: validateBarcode(p.barcode || clean)
        };
      }
    } catch (err) {
      console.warn('[BarcodeService] partial search fallback error:', err);
    }
  }

  return {
    found: false,
    product: null,
    barcode: clean,
    source: 'local',
    validation: validateBarcode(clean)
  };
}
