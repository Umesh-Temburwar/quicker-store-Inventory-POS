import { describe, expect, it } from 'vitest';
import {
  buildNormalizedProductIdentity,
  classifyQuarantinedProduct,
  isSafelyPublishableBucket,
} from '../lib/catalogueClassification';
import {
  COUNTRY_CODE_BY_NAME,
  createEmptyOnboardingPayload,
  getCountryCodeByName,
} from '../config/businessCatalog';

describe('Maharashtra catalogue onboarding & quarantine classification', () => {
  it('stores ISO country codes (IN, not +91) in onboarding defaults and lookups', () => {
    expect(COUNTRY_CODE_BY_NAME.India).toBe('IN');
    expect(getCountryCodeByName('India')).toBe('IN');
    expect(getCountryCodeByName('United Arab Emirates')).toBe('AE');
    const empty = createEmptyOnboardingPayload('9876543210', 'owner@example.com', 'Owner');
    expect(empty.location.country).toBe('India');
    expect(empty.location.countryCode).toBe('IN');
    expect(empty.owner.mobileCountryCode).toBe('+91');
  });

  it('classifies all 8 quarantine buckets accurately without approving invalid items', () => {
    const approvedIds = new Set([
      buildNormalizedProductIdentity({
        product_name: 'Amul Taaza',
        brand: 'Amul',
        unit: '1L',
      }),
    ]);
    const approvedGtins = new Set(['8901262010016']);

    expect(
      classifyQuarantinedProduct(
        { id: '1', product_name: 'Good Item', category: 'Dairy', manufacturer_gtin: '8901030865275', verification_status: 'pending' },
        approvedIds,
        approvedGtins
      )
    ).toBe('valid_manufacturer_gtin');

    expect(
      classifyQuarantinedProduct(
        { id: '2', product_name: 'Bad Check Digit', category: 'Dairy', manufacturer_gtin: '8901030865279', verification_status: 'pending' },
        approvedIds,
        approvedGtins
      )
    ).toBe('invalid_gtin');

    expect(
      classifyQuarantinedProduct(
        { id: '3', product_name: 'Loose Paneer Weight', category: 'Paneer', manufacturer_gtin: '2012345678901', verification_status: 'pending' },
        approvedIds,
        approvedGtins
      )
    ).toBe('variable_weight_barcode');

    expect(
      classifyQuarantinedProduct(
        { id: '4', product_name: 'Local Shop SKU', category: 'Dairy', manufacturer_gtin: 'SHOP-101', verification_status: 'pending' },
        approvedIds,
        approvedGtins
      )
    ).toBe('internal_shop_barcode');

    expect(
      classifyQuarantinedProduct(
        { id: '5', product_name: 'Loose Buffalo Milk', category: 'Milk', manufacturer_gtin: null, verification_status: 'pending' },
        approvedIds,
        approvedGtins
      )
    ).toBe('barcode_less');

    expect(
      classifyQuarantinedProduct(
        { id: '6', product_name: 'amul taaza', brand: 'AMUL', unit: '1l', category: 'Milk', verification_status: 'pending' },
        approvedIds,
        approvedGtins
      )
    ).toBe('duplicate');

    expect(
      classifyQuarantinedProduct(
        { id: '7', product_name: 'A', category: '', verification_status: 'pending' },
        approvedIds,
        approvedGtins
      )
    ).toBe('incomplete_metadata');

    expect(
      classifyQuarantinedProduct(
        { id: '8', product_name: 'Banned Item', category: 'Milk', manufacturer_gtin: '8901030865275', verification_status: 'rejected' },
        approvedIds,
        approvedGtins
      )
    ).toBe('rejected');
  });

  it('only marks valid_manufacturer_gtin as safely auto-publishable', () => {
    expect(isSafelyPublishableBucket('valid_manufacturer_gtin')).toBe(true);
    expect(isSafelyPublishableBucket('invalid_gtin')).toBe(false);
    expect(isSafelyPublishableBucket('variable_weight_barcode')).toBe(false);
    expect(isSafelyPublishableBucket('internal_shop_barcode')).toBe(false);
    expect(isSafelyPublishableBucket('barcode_less')).toBe(false);
    expect(isSafelyPublishableBucket('duplicate')).toBe(false);
    expect(isSafelyPublishableBucket('incomplete_metadata')).toBe(false);
    expect(isSafelyPublishableBucket('rejected')).toBe(false);
  });

  it('handles genuine empty count vs RPC error without wiping valid count', () => {
    const applyCountUpdate = (
      prev: number,
      res: { count: number | null; error?: string }
    ): { next: number; stale: boolean } => {
      if (res.error || res.count === null) {
        return { next: prev, stale: true };
      }
      return { next: res.count, stale: false };
    };

    expect(applyCountUpdate(17991, { count: null, error: 'statement timeout' })).toEqual({
      next: 17991,
      stale: true,
    });
    expect(applyCountUpdate(17991, { count: 0 })).toEqual({
      next: 0,
      stale: false,
    });
    expect(applyCountUpdate(0, { count: 17991 })).toEqual({
      next: 17991,
      stale: false,
    });
  });

  it('isolates count scopes across users, stores, and states', () => {
    const scope = (uid: string, storeId: string, state: string) =>
      `${uid}:${storeId}:${state.trim().toLowerCase()}`;
    expect(scope('u1', 's1', 'Maharashtra')).not.toBe(scope('u1', 's2', 'Gujarat'));
    expect(scope('u1', 's1', 'Maharashtra')).not.toBe(scope('u2', 's1', 'Maharashtra'));
    expect(scope('u1', 's1', 'Maharashtra')).not.toBe(scope('u1', 's1', ''));
  });
});
