/**
 * GS1 Barcode Validation & Classification Utilities (Phase 12)
 * Distinguishes valid manufacturer GTIN-8/12/13/14 (with Mod-10 check digit),
 * variable-weight / internal store codes (^2, ^02, ^04), short internal SKUs,
 * and barcode-less products. Never treats arbitrary numbers as global GTINs.
 */

export type BarcodeKind =
  | 'gtin_8'
  | 'gtin_12'
  | 'gtin_13'
  | 'gtin_14'
  | 'variable_weight'
  | 'internal_code'
  | 'none';

export interface BarcodeClassification {
  raw: string;
  normalized: string;
  kind: BarcodeKind;
  isPublicCatalogueEligible: boolean;
  hasValidCheckDigit: boolean;
  reason?: string;
}

/** Official GS1 Mod-10 check-digit verification for GTIN-8, GTIN-12, GTIN-13, GTIN-14. */
export const isValidGtinCheckDigit = (digits: string): boolean => {
  if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(digits)) return false;

  const body = digits.slice(0, -1);
  const expectedCheck = Number(digits[digits.length - 1]);
  let sum = 0;

  // GS1 weights alternate 3, 1, 3, 1... from RIGHT to LEFT starting next to check digit.
  for (let i = body.length - 1, pos = 0; i >= 0; i -= 1, pos += 1) {
    const weight = pos % 2 === 0 ? 3 : 1;
    sum += Number(body[i]) * weight;
  }

  const computed = (10 - (sum % 10)) % 10;
  return computed === expectedCheck;
};

/**
 * GS1 General Specifications restricted-circulation / variable-measure check.
 * Correctly distinguishes format length so valid manufacturer barcodes are NOT
 * falsely rejected:
 *   - GTIN-8: prefixes 0 (00-09) and 2 (20-29) are restricted circulation.
 *   - GTIN-12 (UPC-A): Number System 2 and 4 are restricted circulation;
 *     NS 0 codes like 021000... (Kraft) or 049000... (Coca-Cola) ARE VALID!
 *   - GTIN-13 (EAN-13): prefixes 200-299, 020-029, and 040-049 are restricted.
 *   - GTIN-14: indicator digit 9 denotes variable-measure trade item; for
 *     indicators 0-8 (including indicator 2 case packs!), check inner 13 digits.
 */
export const isRestrictedOrVariableCirculationGtin = (digits: string): boolean => {
  if (!/^\d+$/.test(digits)) return false;

  if (digits.length === 8) {
    return digits.startsWith('0') || digits.startsWith('2');
  }
  if (digits.length === 12) {
    return digits.startsWith('2') || digits.startsWith('4');
  }
  if (digits.length === 13) {
    return digits.startsWith('2') || digits.startsWith('02') || digits.startsWith('04');
  }
  if (digits.length === 14) {
    if (digits.startsWith('9')) return true;
    const inner13 = digits.slice(1);
    return inner13.startsWith('2') || inner13.startsWith('02') || inner13.startsWith('04');
  }
  return false;
};

export const classifyBarcode = (raw?: string | null): BarcodeClassification => {
  const safeRaw = typeof raw === 'string' ? raw : '';
  const normalized = safeRaw.trim().replace(/\s+/g, '');

  if (!normalized) {
    return {
      raw: safeRaw,
      normalized: '',
      kind: 'none',
      isPublicCatalogueEligible: false,
      hasValidCheckDigit: false,
      reason: 'No barcode provided.',
    };
  }

  // Standard GS1 manufacturer GTIN lengths (with format-aware restricted-circulation check)
  if (/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(normalized)) {
    if (isRestrictedOrVariableCirculationGtin(normalized)) {
      return {
        raw: safeRaw,
        normalized,
        kind: 'variable_weight',
        isPublicCatalogueEligible: false,
        hasValidCheckDigit: isValidGtinCheckDigit(normalized),
        reason: 'GS1 restricted-circulation, internal, or variable-measure barcode.',
      };
    }

    const validCheck = isValidGtinCheckDigit(normalized);
    const kind: BarcodeKind =
      normalized.length === 8
        ? 'gtin_8'
        : normalized.length === 12
        ? 'gtin_12'
        : normalized.length === 13
        ? 'gtin_13'
        : 'gtin_14';

    return {
      raw: safeRaw,
      normalized,
      kind,
      isPublicCatalogueEligible: validCheck,
      hasValidCheckDigit: validCheck,
      reason: validCheck ? undefined : 'Invalid GS1 Mod-10 check digit.',
    };
  }

  // Non-standard numeric variable-weight prefix codes or alphanumeric shop SKUs
  if (/^(2|02|04)\d*$/.test(normalized) && /^\d+$/.test(normalized)) {
    return {
      raw: safeRaw,
      normalized,
      kind: 'variable_weight',
      isPublicCatalogueEligible: false,
      hasValidCheckDigit: false,
      reason: 'Internal / variable-weight store barcode prefix.',
    };
  }

  // Anything else (alphanumeric SKU, short numeric code, custom shop code)
  return {
    raw: safeRaw,
    normalized,
    kind: 'internal_code',
    isPublicCatalogueEligible: false,
    hasValidCheckDigit: false,
    reason: 'Internal or non-standard shop code.',
  };
};
