import {
  ParsedBarcodeInfo,
  SourceRecordEntry,
  StandardProductResponse,
} from '../../types/barcode.js';

export interface ParsedPackSize {
  value: number;
  unit: string;
}

const UNIT_CONVERSION: Record<string, { baseUnit: string; multiplier: number }> = {
  g: { baseUnit: 'g', multiplier: 1 },
  gm: { baseUnit: 'g', multiplier: 1 },
  gms: { baseUnit: 'g', multiplier: 1 },
  gram: { baseUnit: 'g', multiplier: 1 },
  grams: { baseUnit: 'g', multiplier: 1 },
  kg: { baseUnit: 'g', multiplier: 1000 },
  kgs: { baseUnit: 'g', multiplier: 1000 },
  ml: { baseUnit: 'ml', multiplier: 1 },
  l: { baseUnit: 'ml', multiplier: 1000 },
  ltr: { baseUnit: 'ml', multiplier: 1000 },
  litre: { baseUnit: 'ml', multiplier: 1000 },
  litres: { baseUnit: 'ml', multiplier: 1000 },
  liter: { baseUnit: 'ml', multiplier: 1000 },
  tab: { baseUnit: 'count', multiplier: 1 },
  tabs: { baseUnit: 'count', multiplier: 1 },
  tablet: { baseUnit: 'count', multiplier: 1 },
  tablets: { baseUnit: 'count', multiplier: 1 },
  cap: { baseUnit: 'count', multiplier: 1 },
  caps: { baseUnit: 'count', multiplier: 1 },
  capsule: { baseUnit: 'count', multiplier: 1 },
  capsules: { baseUnit: 'count', multiplier: 1 },
  pc: { baseUnit: 'count', multiplier: 1 },
  pcs: { baseUnit: 'count', multiplier: 1 },
  piece: { baseUnit: 'count', multiplier: 1 },
  pieces: { baseUnit: 'count', multiplier: 1 },
  pack: { baseUnit: 'count', multiplier: 1 },
};

export function extractPackSize(text?: string): ParsedPackSize | null {
  if (!text) return null;
  const match = text
    .toLowerCase()
    .match(/(\d+(?:\.\d+)?)\s*(kg|kgs|gms|gm|grams|gram|g|ml|ltr|litre|litres|liter|l|tablets|tablet|tabs|tab|capsules|capsule|caps|cap|pieces|piece|pcs|pc|pack)\b/);
  if (!match) return null;
  const rawVal = parseFloat(match[1]);
  const rawUnit = match[2];
  const conv = UNIT_CONVERSION[rawUnit];
  if (!conv || !Number.isFinite(rawVal)) return null;
  return {
    value: Number((rawVal * conv.multiplier).toFixed(3)),
    unit: conv.baseUnit,
  };
}

export function normalizeTextTokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2)
  );
}

export function computeTokenSimilarity(a: string, b: string): number {
  const setA = normalizeTextTokens(a);
  const setB = normalizeTextTokens(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? Number((intersection / union).toFixed(3)) : 0;
}

/**
 * Checks whether two source product descriptions refer to the same variant
 * (exact pack-size compatibility check prevents merging 500ml with 1L!).
 */
export function areVariantsCompatible(a: StandardProductResponse, b: StandardProductResponse): boolean {
  const packA = extractPackSize(`${a.quantity} ${a.product_name}`);
  const packB = extractPackSize(`${b.quantity} ${b.product_name}`);

  if (packA && packB && packA.unit === packB.unit) {
    if (Math.abs(packA.value - packB.value) > 0.01) {
      return false;
    }
  }

  const nameSim = computeTokenSimilarity(a.product_name, b.product_name);
  const brandMatch =
    !a.brand ||
    !b.brand ||
    a.brand.trim().toLowerCase() === b.brand.trim().toLowerCase() ||
    computeTokenSimilarity(a.brand, b.brand) >= 0.5;

  return nameSim >= 0.35 && brandMatch;
}

const TRUST_WEIGHTS: Record<string, number> = {
  internal_catalog: 30,
  openfda_ndc: 28,
  dailymed: 28,
  barcode_lookup: 26,
  go_upc: 25,
  ean_search: 24,
  open_food_facts: 24,
  open_beauty_facts: 24,
  open_products_facts: 22,
  open_pet_food_facts: 24,
  wikidata: 20,
  upcitemdb: 19,
  open_library: 23,
  google_books: 23,
};

export function calculateSourceConfidence(
  product: StandardProductResponse,
  parsed: ParsedBarcodeInfo,
  sourceCode: string,
  consensusCount = 1
): number {
  let score = 35;

  // Exact verified GTIN / ISBN check-digit bonus
  if (parsed.hasValidCheckDigit && !parsed.isRestrictedCirculation) {
    score += 20;
  }

  // Trust weight of verified provider
  score += TRUST_WEIGHTS[sourceCode] ?? 15;

  // Metadata completeness bonus (no fabricated defaults counted)
  if (product.product_name.trim().length >= 3) score += 5;
  if (product.brand.trim()) score += 5;
  if (product.image_url.trim()) score += 5;
  if (product.category.trim()) score += 3;
  if (product.quantity.trim() || product.unit.trim()) score += 3;
  if (product.manufacturer.trim()) score += 2;

  // Multi-source agreement boost
  if (consensusCount > 1) {
    score += Math.min(12, (consensusCount - 1) * 6);
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

export interface MergedMatchResult {
  primary: StandardProductResponse | null;
  sourceRecords: SourceRecordEntry[];
  conflictingRecords: SourceRecordEntry[];
}

/**
 * Ranks normalized provider hits by confidence, computes agreement vs conflict
 * across independent databases, and preserves sourceRecords with original
 * attribution & licensing intact (no illegal dataset merging).
 */
export function resolveMatchedProviderRecords(
  entries: SourceRecordEntry[],
  parsed: ParsedBarcodeInfo
): MergedMatchResult {
  if (entries.length === 0) {
    return { primary: null, sourceRecords: [], conflictingRecords: [] };
  }

  // Deduplicate identical (sourceCode + product_name) entries
  const deduped: SourceRecordEntry[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    const key = `${e.sourceCode}:${e.product.product_name.trim().toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(e);
    }
  }

  // Score each entry using agreement with other compatible records
  const scored = deduped.map((entry) => {
    const compatibleCount = deduped.filter(
      (other) => other === entry || areVariantsCompatible(entry.product, other.product)
    ).length;
    const confidence = calculateSourceConfidence(
      entry.product,
      parsed,
      entry.sourceCode,
      compatibleCount
    );
    return {
      ...entry,
      confidenceScore: confidence,
      product: {
        ...entry.product,
        confidence_score: confidence,
        // External provider results must NEVER be falsely presented as verified global records
        verified: Boolean(entry.product.verified || entry.sourceCode === 'internal_catalog'),
      },
    };
  });

  scored.sort((a, b) => b.confidenceScore - a.confidenceScore);
  const winner = scored[0];

  const conflictingRecords = scored
    .slice(1)
    .filter((other) => !areVariantsCompatible(winner.product, other.product));

  return {
    primary: winner.product,
    sourceRecords: scored,
    conflictingRecords,
  };
}
