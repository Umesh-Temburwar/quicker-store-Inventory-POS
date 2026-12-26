import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BarcodeReArmTracker,
  buildPosCartScopeKey,
  clearScopedPosDraftCart,
  computePosCartSummary,
  hasActivePosCartForStore,
  isSameNormalizedBarcode,
  readScopedPosDraftCart,
  resolveProductPosStockAndPrice,
  writeScopedPosDraftCart,
} from '../utils/posScannerUtils';
import type { Product, ProductBatch, SaleItem } from '../types';

const makeMockLocalStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
};

describe('Continuous POS Barcode Scanner & Slide-to-Billing (Phase 128 Workflow)', () => {
  beforeEach(() => {
    const ls = makeMockLocalStorage();
    vi.stubGlobal('window', { localStorage: ls });
    vi.stubGlobal('localStorage', ls);
  });

  it('suppresses stationary duplicate scans while re-arming cleanly when barcode leaves and re-enters', () => {
    const tracker = new BarcodeReArmTracker({
      reArmAbsenceMs: 900,
      reArmMissedFrames: 4,
      minSameBarcodeCooldownMs: 1200,
    });

    // Scan 1: accepted immediately
    expect(tracker.evaluateDetection('8901030865275', 1000).accepted).toBe(true);
    // Stationary frames while held in front of camera -> suppressed!
    expect(tracker.evaluateDetection('8901030865275', 1150).reason).toBe('stationary_duplicate');
    expect(tracker.evaluateDetection('8901030865275', 1350).reason).toBe('stationary_duplicate');
    expect(tracker.evaluateDetection('08901030865275', 1600).reason).toBe('stationary_duplicate');

    // Different product barcode presented immediately -> accepted with zero wait!
    expect(tracker.evaluateDetection('049000042566', 1650).accepted).toBe(true);

    // Move product away from frame (missed frames) -> re-arms cleanly
    for (let i = 0; i < 4; i++) {
      tracker.markFrameWithoutBarcode(2700 + i * 100);
    }
    // Scan Amul Milk 2nd and 3rd times intentionally -> accepted!
    expect(tracker.evaluateDetection('8901030865275', 3100).accepted).toBe(true);
    expect(tracker.evaluateDetection('8901030865275', 3250).reason).toBe('stationary_duplicate');
    // Leave again for >= 900ms & cooldown >= 1200ms
    expect(tracker.evaluateDetection('8901030865275', 4500).accepted).toBe(true);
  });

  it('normalizes barcode variations identically for duplicate & lookup safety', () => {
    expect(isSameNormalizedBarcode('049000042566', '0049000042566')).toBe(true);
    expect(isSameNormalizedBarcode('890-1030-865275', '8901030865275')).toBe(true);
    expect(isSameNormalizedBarcode('8901030865275', '8901262010016')).toBe(false);
  });

  it('computes unique product count, total units, discounts, and GST totals authoritatively', () => {
    const cart: SaleItem[] = [
      {
        id: '1',
        product_id: 'p1',
        product_name: 'Amul Milk 500ml',
        quantity: 2,
        unit: 'Packet (500ml)',
        unit_price: 28,
        purchase_cost: 25,
        discount: 0,
        total_price: 56,
      },
      {
        id: '2',
        product_id: 'p2',
        product_name: 'Parle Biscuits',
        quantity: 3,
        unit: 'Piece',
        unit_price: 10,
        purchase_cost: 8,
        discount: 0,
        total_price: 30,
      },
      {
        id: '3',
        product_id: 'p3',
        product_name: 'Amul Butter 100g',
        quantity: 1,
        unit: 'Piece',
        unit_price: 60,
        purchase_cost: 52,
        discount: 0,
        total_price: 60,
      },
    ];

    const summary = computePosCartSummary({
      cart,
      billDiscount: 6,
      businessSettings: null,
      businessStateName: 'Maharashtra',
    });

    expect(summary.uniqueProducts).toBe(3);
    expect(summary.totalUnits).toBe(6);
    expect(summary.subtotal).toBe(146);
    expect(summary.totalDiscount).toBe(6);
    expect(summary.isGstRegistered).toBe(false);
    expect(summary.netPayable).toBe(140);

    // With GST enabled (exclusive 5% in Maharashtra intra-state)
    const gstSummary = computePosCartSummary({
      cart,
      billDiscount: 6,
      businessSettings: {
        primary_business_type: 'dairy_shop',
        inventory_modules: {},
        business_modules: {},
        billing_preferences: {},
        regional_settings: {},
        tax_settings: {
          gst_registered: true,
          pricing_mode: 'exclusive',
          default_gst_rate: 5,
        } as any,
      },
      businessStateName: 'Maharashtra',
    });
    expect(gstSummary.isGstRegistered).toBe(true);
    expect(gstSummary.taxableValue).toBe(140);
    // Uses exact line-level proportional discount + tax rounding from calculateInvoiceTotals()
    expect(gstSummary.cgst).toBe(3.51);
    expect(gstSummary.sgst).toBe(3.5);
    expect(gstSummary.igst).toBe(0);
    expect(gstSummary.totalTax).toBe(7.01);
    expect(gstSummary.netPayable).toBe(147.01);
  });

  it('respects FEFO non-expired batch stock & prevents expired/zero-stock billing', () => {
    const product: Product = {
      id: 'p-milk',
      name: 'Fresh Milk',
      category: 'Milk',
      unit: 'Litre',
      purchase_price: 40,
      selling_price: 55,
      stock_quantity: 10,
      min_stock_alert: 2,
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
    };

    const pastDate = '2020-01-01';
    const futureDate = '2099-12-31';

    const expiredOnlyBatches: ProductBatch[] = [
      {
        id: 'b-old',
        product_id: 'p-milk',
        product_name: 'Fresh Milk',
        batch_no: 'LOT-OLD',
        mfg_date: '2019-12-01',
        expiry_date: pastDate,
        qty_received: 5,
        qty_remaining: 5,
        purchase_price: 40,
        created_at: '2019-12-01T00:00:00Z',
      },
    ];

    expect(resolveProductPosStockAndPrice(product, expiredOnlyBatches)).toMatchObject({
      availableStock: 0,
      hasExpiredOnly: true,
    });

    const mixedBatches: ProductBatch[] = [
      ...expiredOnlyBatches,
      {
        id: 'b-fresh',
        product_id: 'p-milk',
        product_name: 'Fresh Milk',
        batch_no: 'LOT-NEW',
        mfg_date: '2026-12-01',
        expiry_date: futureDate,
        qty_received: 6,
        qty_remaining: 6,
        purchase_price: 42,
        selling_price: 60,
        created_at: '2026-12-01T00:00:00Z',
      },
    ];

    expect(resolveProductPosStockAndPrice(product, mixedBatches)).toEqual({
      availableStock: 6,
      unitPrice: 60,
      purchaseCost: 42,
      hasExpiredOnly: false,
    });
  });

  it('isolates persisted draft carts across users, businesses, and counters', () => {
    const scopeA = buildPosCartScopeKey({
      userId: 'user-a',
      storeId: 'store-a',
      branchId: 'branch-1',
      counterName: 'Counter 1',
    });
    const scopeB = buildPosCartScopeKey({
      userId: 'user-b',
      storeId: 'store-a',
      branchId: 'branch-1',
      counterName: 'Counter 1',
    });
    const scopeStoreB = buildPosCartScopeKey({
      userId: 'user-a',
      storeId: 'store-b',
      branchId: 'branch-1',
      counterName: 'Counter 1',
    });

    expect(scopeA).not.toBe(scopeB);
    expect(scopeA).not.toBe(scopeStoreB);

    const sampleItem: SaleItem = {
      id: 'i1',
      product_id: 'p1',
      product_name: 'Amul Butter',
      quantity: 2,
      unit: 'Piece',
      unit_price: 60,
      purchase_cost: 50,
      total_price: 120,
    };

    writeScopedPosDraftCart(
      scopeA,
      { items: [sampleItem], discount: 5, lastAddedHistory: [{ productId: 'p1', qty: 2 }] },
      'store-a'
    );

    expect(readScopedPosDraftCart(scopeA)?.items).toHaveLength(1);
    expect(readScopedPosDraftCart(scopeB)).toBeNull();
    expect(readScopedPosDraftCart(scopeStoreB)).toBeNull();
    expect(hasActivePosCartForStore('store-a')).toBe(true);
    expect(hasActivePosCartForStore('store-b')).toBe(false);

    clearScopedPosDraftCart(scopeA);
    expect(readScopedPosDraftCart(scopeA)).toBeNull();
    expect(hasActivePosCartForStore('store-a')).toBe(false);
  });
});
