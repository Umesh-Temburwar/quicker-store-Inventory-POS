import { describe, it, expect } from 'vitest';
import { classifyBarcode, isValidGtinCheckDigit } from '../lib/barcodeValidation';

describe('Phase 12 — GS1 GTIN Barcode Validation & Classification', () => {
  it('validates real GS1 check digits for EAN-13, UPC-12, EAN-8 & GTIN-14', () => {
    expect(isValidGtinCheckDigit('8901030865275')).toBe(true); // EAN-13 (Mod-10 check = 5)
    expect(isValidGtinCheckDigit('8901030865279')).toBe(false); // bad check digit
    expect(isValidGtinCheckDigit('036000291452')).toBe(true); // UPC-12
    expect(isValidGtinCheckDigit('96385074')).toBe(true); // EAN-8
    expect(isValidGtinCheckDigit('10012345678902')).toBe(true); // GTIN-14
  });

  it('blocks variable-weight & in-store prefixes from public catalogue', () => {
    expect(classifyBarcode('2012345678901').kind).toBe('variable_weight');
    expect(classifyBarcode('2012345678901').isPublicCatalogueEligible).toBe(false);
    expect(classifyBarcode('021234567890').kind).toBe('variable_weight');
    expect(classifyBarcode('041234567890').kind).toBe('variable_weight');
  });

  it('separates internal shop SKUs and barcode-less items cleanly', () => {
    expect(classifyBarcode('MILK-500').kind).toBe('internal_code');
    expect(classifyBarcode('12345').kind).toBe('internal_code');
    expect(classifyBarcode('12345').isPublicCatalogueEligible).toBe(false);
    expect(classifyBarcode('').kind).toBe('none');
    expect(classifyBarcode(null).kind).toBe('none');
  });
});
