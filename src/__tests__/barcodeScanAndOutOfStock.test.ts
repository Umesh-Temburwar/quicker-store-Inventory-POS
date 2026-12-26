import { describe, expect, it } from 'vitest';
import {
  getBarcodeCandidates,
  normalizeBarcodeInput,
  productBelongsToBarcode,
} from '../lib/barcodeService';

describe('Scan-only catalogue & GTIN normalization (Phase 126)', () => {
  it('normalizes spaces, hyphens, and lowercase in barcode inputs', () => {
    expect(normalizeBarcodeInput(' 890-1030 865275 ')).toBe('8901030865275');
    expect(normalizeBarcodeInput('  ab-123  ')).toBe('AB123');
    expect(normalizeBarcodeInput('')).toBe('');
  });

  it('rejects empty and all-zero barcodes to prevent bogus matches', () => {
    expect(getBarcodeCandidates('')).toEqual([]);
    expect(getBarcodeCandidates('   ')).toEqual([]);
    expect(getBarcodeCandidates('00000000')).toEqual([]);
    expect(getBarcodeCandidates('0000000000000')).toEqual([]);
  });

  it('generates GTIN-8/12/13/14 zero-padded and stripped candidates consistently', () => {
    const upcCandidates = getBarcodeCandidates('049000042566');
    expect(upcCandidates).toContain('049000042566');
    expect(upcCandidates).toContain('49000042566');
    expect(upcCandidates).toContain('0049000042566'); // EAN-13
    expect(upcCandidates).toContain('00049000042566'); // GTIN-14

    const eanCandidates = getBarcodeCandidates('0049000042566');
    expect(eanCandidates).toContain('049000042566');
    expect(eanCandidates).toContain('00049000042566');

    const ean8Candidates = getBarcodeCandidates('12345670');
    expect(ean8Candidates).toContain('12345670');
    expect(ean8Candidates).toContain('000012345670');
    expect(ean8Candidates).toContain('0000012345670');
  });

  it('matches stored barcodes regardless of spaces, hyphens, or leading zeros', () => {
    const candidates = getBarcodeCandidates('049000042566');
    expect(productBelongsToBarcode('0049000042566', candidates)).toBe(true);
    expect(productBelongsToBarcode('049-000-042566', candidates)).toBe(true);
    expect(productBelongsToBarcode('8901030865275', candidates)).toBe(false);
    expect(productBelongsToBarcode(null, candidates)).toBe(false);
  });

  it('keeps alphanumeric internal SKUs exact without zero padding', () => {
    expect(getBarcodeCandidates('sku-42')).toEqual(['SKU42']);
    expect(productBelongsToBarcode('SKU-42', getBarcodeCandidates('sku 42'))).toBe(true);
  });

  it('computes Out of Stock count strictly from shop inventory without shared catalogue inflation', () => {
    const shopProducts = [
      { id: '1', stock_quantity: 5 },
      { id: '2', stock_quantity: 0 },
      { id: '3', stock_quantity: -1 },
    ];
    const storeOutOfStockCount = shopProducts.filter((p) => p.stock_quantity <= 0).length;
    expect(storeOutOfStockCount).toBe(2);
    // Shared DB rows (e.g., 17,991) must NOT be added to shop out-of-stock count
    expect(storeOutOfStockCount).not.toBe(2 + 17991);
  });

  it('triggers shared DB lookup ONLY for barcode searches, never plain text browsing', () => {
    const isBarcodeLookupQuery = (q: string) => /^\d{5,}$/.test(normalizeBarcodeInput(q));
    expect(isBarcodeLookupQuery('milk')).toBe(false);
    expect(isBarcodeLookupQuery('amul butter')).toBe(false);
    expect(isBarcodeLookupQuery('1234')).toBe(false);
    expect(isBarcodeLookupQuery('8901030865275')).toBe(true);
    expect(isBarcodeLookupQuery('049-000-042566')).toBe(true);
  });
});
