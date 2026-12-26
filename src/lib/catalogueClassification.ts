import { classifyBarcode } from './barcodeValidation';

export type QuarantineBucket =
  | 'valid_manufacturer_gtin'
  | 'invalid_gtin'
  | 'variable_weight_barcode'
  | 'internal_shop_barcode'
  | 'barcode_less'
  | 'duplicate'
  | 'incomplete_metadata'
  | 'rejected';

export interface QuarantineCandidate {
  id: string;
  product_name?: string | null;
  brand?: string | null;
  category?: string | null;
  unit?: string | null;
  manufacturer_gtin?: string | null;
  verification_status?: string | null;
}

export const buildNormalizedProductIdentity = (item: Pick<QuarantineCandidate, 'product_name' | 'brand' | 'unit'>): string =>
  [
    (item.product_name || '').trim().toLowerCase(),
    (item.brand || '').trim().toLowerCase(),
    (item.unit || '').trim().toLowerCase(),
  ].join('||');

/**
 * Classifies a quarantined/pending catalogue record into exactly one review bucket.
 * Never approves rejected, invalid, internal, variable-weight, duplicate, or incomplete rows.
 */
export function classifyQuarantinedProduct(
  item: QuarantineCandidate,
  approvedIdentities: Set<string>,
  approvedGtins: Set<string> = new Set()
): QuarantineBucket {
  if ((item.verification_status || '').toLowerCase() === 'rejected') {
    return 'rejected';
  }

  const name = (item.product_name || '').trim();
  const category = (item.category || '').trim();
  if (name.length < 2 || !category) {
    return 'incomplete_metadata';
  }

  const code = (item.manufacturer_gtin || '').trim();
  const identity = buildNormalizedProductIdentity(item);
  if (approvedIdentities.has(identity) || (code && approvedGtins.has(code))) {
    return 'duplicate';
  }

  if (!code) {
    return 'barcode_less';
  }

  const info = classifyBarcode(code);
  if (info.kind === 'variable_weight') {
    return 'variable_weight_barcode';
  }

  if (info.kind === 'gtin_8' || info.kind === 'gtin_12' || info.kind === 'gtin_13' || info.kind === 'gtin_14') {
    return info.hasValidCheckDigit ? 'valid_manufacturer_gtin' : 'invalid_gtin';
  }

  return 'internal_shop_barcode';
}

export function isSafelyPublishableBucket(bucket: QuarantineBucket): boolean {
  return bucket === 'valid_manufacturer_gtin';
}
