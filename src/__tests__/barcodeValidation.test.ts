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

  it('blocks GS1 restricted-circulation & variable-measure prefixes accurately by format', () => {
    // EAN-13 restricted circulation: 200-299, 02, 04
    expect(classifyBarcode('2012345678903').kind).toBe('variable_weight');
    expect(classifyBarcode('2012345678903').isPublicCatalogueEligible).toBe(false);
    expect(classifyBarcode('0212345678909').kind).toBe('variable_weight');
    expect(classifyBarcode('0412345678903').kind).toBe('variable_weight');

    // UPC-A (GTIN-12) restricted Number Systems 2 and 4
    expect(classifyBarcode('201234567899').kind).toBe('variable_weight');
    expect(classifyBarcode('401234567893').kind).toBe('variable_weight');

    // GTIN-14 indicator 9 (variable-measure) and inner restricted base
    expect(classifyBarcode('98901030865278').kind).toBe('variable_weight');
    expect(classifyBarcode('12012345678900').kind).toBe('variable_weight');

    // EAN-8 restricted circulation (0 / 2)
    expect(classifyBarcode('20123451').kind).toBe('variable_weight');
    expect(classifyBarcode('02123455').kind).toBe('variable_weight');
  });

  it('does NOT falsely reject valid UPC-A NS-0 (02/04) or GTIN-14 indicator 2 case packs', () => {
    // Valid Coca-Cola & Kraft UPC-A (Number System 0)
    expect(classifyBarcode('049000042566').kind).toBe('gtin_12');
    expect(classifyBarcode('049000042566').isPublicCatalogueEligible).toBe(true);
    expect(classifyBarcode('021000658831').kind).toBe('gtin_12');
    expect(classifyBarcode('021000658831').isPublicCatalogueEligible).toBe(true);

    // Valid GTIN-14 outer case pack with indicator digit 2 (Indian 890 base)
    expect(classifyBarcode('28901030865279').kind).toBe('gtin_14');
    expect(classifyBarcode('28901030865279').isPublicCatalogueEligible).toBe(true);
  });

  it('separates internal shop SKUs and barcode-less items cleanly', () => {
    expect(classifyBarcode('MILK-500').kind).toBe('internal_code');
    expect(classifyBarcode('12345').kind).toBe('internal_code');
    expect(classifyBarcode('12345').isPublicCatalogueEligible).toBe(false);
    expect(classifyBarcode('').kind).toBe('none');
    expect(classifyBarcode(null).kind).toBe('none');
  });
});
