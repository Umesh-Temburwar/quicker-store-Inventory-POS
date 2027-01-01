import { describe, it, expect } from 'vitest';
import { canAccessView, getEffectiveUserAccess } from '../lib/permissions';
import { formatBarcodeSourceLabel } from '../lib/barcodeService';

describe('Universal Barcode Search Access & Source Labels', () => {
  it('grants universal barcode search access to all authorized worker and owner roles', () => {
    const ownerAccess = getEffectiveUserAccess('Owner', null);
    expect(canAccessView('barcode-integrations', ownerAccess)).toBe(true);

    const cashierAccess = getEffectiveUserAccess('Cashier', {
      id: 'w1',
      name: 'Ravi Cashier',
      staffRole: 'Cashier',
      storeId: 'store-1',
      isStoreOwner: false,
      permissions: {
        pos: true,
        inventory_view: false,
        inventory_edit: false,
        online_orders: false,
        khata: false,
        expenses: false,
        reports: false,
      },
    });
    expect(canAccessView('barcode-integrations', cashierAccess)).toBe(true);
    expect(canAccessView('billing', cashierAccess)).toBe(false);
    expect(canAccessView('image-health', cashierAccess)).toBe(false);

    const blockedWorker = getEffectiveUserAccess('Cashier', {
      id: 'w2',
      name: 'Restricted Rider',
      staffRole: 'Delivery Boy',
      storeId: 'store-1',
      isStoreOwner: false,
      permissions: {
        pos: false,
        inventory_view: false,
        inventory_edit: false,
        online_orders: true,
        khata: false,
        expenses: false,
        reports: false,
      },
    });
    expect(canAccessView('barcode-integrations', blockedWorker)).toBe(false);
  });

  it('formats unambiguous provider & catalog source labels for UI display', () => {
    expect(formatBarcodeSourceLabel('internal_catalog', 'global_catalog')).toBe('QUIKER Global Catalogue');
    expect(formatBarcodeSourceLabel('internal_catalog', 'organization_inventory')).toBe('Your Store Inventory');
    expect(formatBarcodeSourceLabel('open_food_facts', 'external_api')).toBe('Open Food Facts');
    expect(formatBarcodeSourceLabel('upcitemdb', 'external_api')).toBe('UPCitemdb');
    expect(formatBarcodeSourceLabel('barcode_lookup', 'external_api')).toBe('Barcode Lookup');
    expect(formatBarcodeSourceLabel('opengtindb', 'external_api')).toBe('OpenGTINDB');
  });
});
