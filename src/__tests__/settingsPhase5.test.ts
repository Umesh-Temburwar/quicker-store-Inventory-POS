import { describe, it, expect } from 'vitest';
import {
  calculateTaxBreakdown,
  formatInvoiceNumber,
  getGstStateCode,
  validateGstinFormat,
  validateProfileFields,
} from '../lib/taxInvoiceUtils';
import {
  BACKUP_TAG,
  BACKUP_VERSION,
  stripSensitiveFieldsDeep,
  validateBackupJson,
} from '../lib/backupValidation';
import {
  SETTINGS_GROUPS,
  SETTINGS_SEARCH_ITEMS,
  findGroupBySectionAnchor,
  getVisibleGroups,
} from '../components/Settings/settingsRegistry';
import type { SettingsAccess } from '../components/Settings/hooks/useSettingsAccess';

const OWNER_ACCESS: SettingsAccess = {
  access: {
    isOwnerAccount: true,
    hasOwnerUiAccess: true,
    isWorkerAccount: false,
    permissions: {
      pos: true,
      inventory_view: true,
      inventory_edit: true,
      online_orders: true,
      khata: true,
      expenses: true,
      reports: true,
    },
  },
  isOwner: true,
  isStrictOwnerRole: true,
  isWorkerAccount: false,
};

const WORKER_ACCESS: SettingsAccess = {
  access: {
    isOwnerAccount: false,
    hasOwnerUiAccess: false,
    isWorkerAccount: true,
    permissions: {
      pos: true,
      inventory_view: true,
      inventory_edit: false,
      online_orders: false,
      khata: false,
      expenses: false,
      reports: false,
    },
  },
  isOwner: false,
  isStrictOwnerRole: false,
  isWorkerAccount: true,
};

describe('Phase 5 — Profile Validation', () => {
  it('accepts valid Indian mobile number with +91 and strips control characters', () => {
    const res = validateProfileFields('  Ramesh\u0007 Patil  ', '98765 43210', '+91');
    expect(res.valid).toBe(true);
    expect(res.cleanName).toBe('Ramesh Patil');
    expect(res.cleanPhone).toBe('9876543210');
    expect(res.cleanCountryCode).toBe('+91');
  });

  it('rejects empty or 1-char full names', () => {
    expect(validateProfileFields('', '9876543210', '+91').fullNameError).toBeTruthy();
    expect(validateProfileFields('A', '9876543210', '+91').fullNameError).toBeTruthy();
  });

  it('rejects invalid +91 mobile numbers', () => {
    expect(validateProfileFields('Ramesh Patil', '1234567890', '+91').valid).toBe(false);
    expect(validateProfileFields('Ramesh Patil', '98765', '+91').valid).toBe(false);
  });

  it('accepts valid international numbers and rejects too-short ones', () => {
    expect(validateProfileFields('Alex Smith', '5551234567', '+1').valid).toBe(true);
    expect(validateProfileFields('Alex Smith', '1234', '+44').valid).toBe(false);
  });
});

describe('Phase 5 — GSTIN, Tax Calculation & Invoice Formatting', () => {
  it('maps Indian states to official 2-digit GST codes', () => {
    expect(getGstStateCode('Maharashtra')).toBe('27');
    expect(getGstStateCode('Gujarat')).toBe('24');
    expect(getGstStateCode('UnknownState')).toBe('');
  });

  it('validates GSTIN format and state code match', () => {
    expect(validateGstinFormat('27ABCDE1234F1Z5', { required: true, expectedStateCode: '27' }).valid).toBe(true);
    expect(validateGstinFormat('', { required: true }).valid).toBe(false);
    expect(validateGstinFormat('', { required: false }).valid).toBe(true);
    expect(validateGstinFormat('27ABC', { required: true }).valid).toBe(false);
    expect(validateGstinFormat('24ABCDE1234F1Z5', { required: true, expectedStateCode: '27' }).valid).toBe(false);
  });

  it('computes inclusive intra-state CGST + SGST accurately', () => {
    const res = calculateTaxBreakdown({
      amount: 105,
      gstRatePercent: 5,
      pricingMode: 'inclusive',
      isGstRegistered: true,
      isInterState: false,
      rounding: 'none',
    });
    expect(res.taxableValue).toBe(100);
    expect(res.totalTax).toBe(5);
    expect(res.cgst).toBe(2.5);
    expect(res.sgst).toBe(2.5);
    expect(res.igst).toBe(0);
    expect(res.grandTotal).toBe(105);
  });

  it('computes exclusive inter-state IGST with nearest-rupee rounding', () => {
    const res = calculateTaxBreakdown({
      amount: 101.2,
      gstRatePercent: 18,
      pricingMode: 'exclusive',
      isGstRegistered: true,
      isInterState: true,
      rounding: 'nearest_rupee',
    });
    expect(res.igst).toBe(18.22);
    expect(res.cgst).toBe(0);
    expect(res.sgst).toBe(0);
    expect(res.grandTotal).toBe(119);
    expect(res.roundOff).toBe(-0.42);
  });

  it('returns zero tax for unregistered businesses', () => {
    const res = calculateTaxBreakdown({
      amount: 500,
      gstRatePercent: 18,
      pricingMode: 'exclusive',
      isGstRegistered: false,
      isInterState: false,
      rounding: 'none',
    });
    expect(res.totalTax).toBe(0);
    expect(res.grandTotal).toBe(500);
  });

  it('formats invoice numbers for FY, YYYYMM, and simple sequences', () => {
    const sampleDate = new Date('2026-02-10T00:00:00Z');
    expect(formatInvoiceNumber({ prefix: 'QE', format: 'prefix_seq', sequence: 7, date: sampleDate })).toBe('QE-0007');
    expect(formatInvoiceNumber({ prefix: 'QE', format: 'prefix_yyyymm_seq', sequence: 42, date: sampleDate })).toBe('QE-202602-0042');
    expect(formatInvoiceNumber({ prefix: 'QE', format: 'prefix_fy_seq', financialYear: 'april_march', sequence: 12, date: sampleDate })).toBe('QE/25-26/0012');
  });
});

describe('Phase 5 — JSON Backup Validation & Cross-Workspace Isolation', () => {
  const validPayload = JSON.stringify({
    app: BACKUP_TAG,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-26T00:00:00.000Z',
    storeId: 'store-aaa',
    storeCode: 'SHP01',
    data: {
      products: [{ id: 'p1', name: 'Milk', password: 'leak', token: 'secret' }],
      sales: [],
    },
  });

  it('accepts valid backup and strips sensitive fields deeply', () => {
    const res = validateBackupJson(validPayload, 'store-aaa');
    expect(res.valid).toBe(true);
    expect(res.counts?.products).toBe(1);
    const prod = res.payload?.data.products[0] as Record<string, unknown>;
    expect(prod.name).toBe('Milk');
    expect('password' in prod).toBe(false);
    expect('token' in prod).toBe(false);
  });

  it('blocks cross-workspace backup restores', () => {
    const res = validateBackupJson(validPayload, 'store-bbb');
    expect(res.valid).toBe(false);
    expect(res.crossWorkspaceMismatch).toBe(true);
  });

  it('rejects empty, malformed, wrong-app, and future-version backups', () => {
    expect(validateBackupJson('').valid).toBe(false);
    expect(validateBackupJson('{bad').valid).toBe(false);
    expect(validateBackupJson(JSON.stringify({ app: 'other', data: {} })).valid).toBe(false);
    expect(
      validateBackupJson(JSON.stringify({ app: BACKUP_TAG, version: 99, data: {} })).valid
    ).toBe(false);
    expect(
      validateBackupJson(JSON.stringify({ app: BACKUP_TAG, version: 1, data: { products: 'not-array' } })).valid
    ).toBe(false);
  });

  it('strips nested API keys and passcode fields', () => {
    const cleaned = stripSensitiveFieldsDeep({
      ok: true,
      nested: { apiKey: 'x', passcode: '1234', service_role: 'y', label: 'kept' },
    });
    expect(cleaned).toEqual({ ok: true, nested: { label: 'kept' } });
  });
});

describe('Phase 5 — Settings Registry, Permissions & Deep Links', () => {
  it('shows 7 groups to Owners and 5 groups to Workers', () => {
    const ownerGroups = getVisibleGroups(OWNER_ACCESS);
    const workerGroups = getVisibleGroups(WORKER_ACCESS);
    expect(ownerGroups.length).toBe(7);
    expect(workerGroups.length).toBe(5);
    expect(workerGroups.some((g) => g.id === 'security' || g.id === 'business')).toBe(false);
  });

  it('has unique IDs across all searchable entries', () => {
    const ids = SETTINGS_SEARCH_ITEMS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('resolves #settings-device-lock to Account & Profile for Owner and blocks Worker', () => {
    const ownerMatch = findGroupBySectionAnchor(getVisibleGroups(OWNER_ACCESS), '#settings-device-lock');
    expect(ownerMatch?.group.id).toBe('account');
    expect(ownerMatch?.highlightAnchor).toBe('settings-device-lock');

    const workerDeviceLock = findGroupBySectionAnchor(getVisibleGroups(WORKER_ACCESS), '#settings-device-lock');
    expect(workerDeviceLock).toBeNull();

    const taxOwner = findGroupBySectionAnchor(getVisibleGroups(OWNER_ACCESS), '#settings-tax-invoice');
    expect(taxOwner?.group.id).toBe('business');

    const taxWorker = findGroupBySectionAnchor(getVisibleGroups(WORKER_ACCESS), '#settings-tax-invoice');
    expect(taxWorker).toBeNull();

    const secWorker = findGroupBySectionAnchor(getVisibleGroups(WORKER_ACCESS), '#settings-security');
    expect(secWorker).toBeNull();

    expect(findGroupBySectionAnchor(getVisibleGroups(OWNER_ACCESS), '#unknown-anchor')).toBeNull();
  });

  it('keeps zero duplicate controls in SETTINGS_GROUPS sections', () => {
    const sectionIds = SETTINGS_GROUPS.flatMap((g) => g.sections.map((s) => s.sectionId));
    expect(new Set(sectionIds).size).toBe(sectionIds.length);
  });
});
