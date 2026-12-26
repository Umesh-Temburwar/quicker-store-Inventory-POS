import { getBarcodeCandidates, normalizeBarcodeInput } from '../lib/barcodeService';
import { computeExpiryStatus } from '../lib/shelfLifeUtils';
import {
  calculateInvoiceTotals,
  getGstStateCode,
  type InvoiceCalculationResult,
  type PricingMode,
  type TaxRoundingMode,
} from '../lib/taxInvoiceUtils';
import type { Product, ProductBatch, SaleItem } from '../types';
import type { BusinessSettingsData } from '../types/workspace';

export interface PosDraftCartScope {
  userId?: string | null;
  storeId?: string | null;
  branchId?: string | null;
  counterName?: string | null;
}

export interface PersistedPosDraftCart {
  scopeKey: string;
  items: SaleItem[];
  discount: number;
  lastAddedHistory: Array<{ productId: string; qty: number }>;
  updatedAt: string;
}

export const POS_DRAFT_CART_KEY_PREFIX = 'quiker:pos:draft_cart:v1:';
export const ACTIVE_POS_CART_MARKER_KEY = 'quiker:pos:active_store_marker:v1';

const sanitizeScopeSegment = (val: string | null | undefined, fallback: string): string => {
  const clean = (val || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return clean || fallback;
};

/**
 * Strictly namespaces persisted draft carts by authenticated user, store, branch, and counter
 * so neither cross-user nor cross-workspace cart leakage can occur.
 */
export function buildPosCartScopeKey(scope: PosDraftCartScope): string {
  if (!scope.userId || !scope.storeId) return '';
  const u = sanitizeScopeSegment(scope.userId, 'anon');
  const s = sanitizeScopeSegment(scope.storeId, 'nostore');
  const b = sanitizeScopeSegment(scope.branchId, 'main');
  const c = sanitizeScopeSegment(scope.counterName, 'counter');
  return `${POS_DRAFT_CART_KEY_PREFIX}${u}:${s}:${b}:${c}`;
}

export function readScopedPosDraftCart(scopeKey: string): PersistedPosDraftCart | null {
  if (!scopeKey || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(scopeKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedPosDraftCart> | null;
    if (!parsed || parsed.scopeKey !== scopeKey || !Array.isArray(parsed.items)) {
      return null;
    }
    const safeItems = parsed.items.filter(
      (it): it is SaleItem =>
        Boolean(it && typeof it.product_id === 'string' && typeof it.product_name === 'string') &&
        Number.isFinite(it.quantity) &&
        it.quantity > 0 &&
        Number.isFinite(it.unit_price) &&
        it.unit_price >= 0
    );
    return {
      scopeKey,
      items: safeItems,
      discount: Number.isFinite(parsed.discount) && (parsed.discount || 0) >= 0 ? Number(parsed.discount) : 0,
      lastAddedHistory: Array.isArray(parsed.lastAddedHistory)
        ? parsed.lastAddedHistory.filter(
            (h) => h && typeof h.productId === 'string' && Number.isFinite(h.qty)
          )
        : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeScopedPosDraftCart(
  scopeKey: string,
  payload: {
    items: SaleItem[];
    discount: number;
    lastAddedHistory: Array<{ productId: string; qty: number }>;
  },
  storeId?: string | null
): void {
  if (!scopeKey || typeof window === 'undefined') return;
  try {
    if (payload.items.length === 0 && payload.discount <= 0) {
      localStorage.removeItem(scopeKey);
      const markerRaw = localStorage.getItem(ACTIVE_POS_CART_MARKER_KEY);
      if (markerRaw) {
        const marker = JSON.parse(markerRaw) as { scopeKey?: string };
        if (marker?.scopeKey === scopeKey) {
          localStorage.removeItem(ACTIVE_POS_CART_MARKER_KEY);
        }
      }
      return;
    }
    const record: PersistedPosDraftCart = {
      scopeKey,
      items: payload.items,
      discount: payload.discount,
      lastAddedHistory: payload.lastAddedHistory.slice(-50),
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(scopeKey, JSON.stringify(record));
    if (storeId) {
      localStorage.setItem(
        ACTIVE_POS_CART_MARKER_KEY,
        JSON.stringify({ scopeKey, storeId, count: payload.items.length })
      );
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function clearScopedPosDraftCart(scopeKey: string): void {
  if (!scopeKey || typeof window === 'undefined') return;
  try {
    localStorage.removeItem(scopeKey);
    const markerRaw = localStorage.getItem(ACTIVE_POS_CART_MARKER_KEY);
    if (markerRaw) {
      const marker = JSON.parse(markerRaw) as { scopeKey?: string };
      if (marker?.scopeKey === scopeKey) {
        localStorage.removeItem(ACTIVE_POS_CART_MARKER_KEY);
      }
    }
  } catch {
    // Ignore storage errors
  }
}

export function hasActivePosCartForStore(storeId?: string | null): boolean {
  if (!storeId || typeof window === 'undefined') return false;
  try {
    const raw = localStorage.getItem(ACTIVE_POS_CART_MARKER_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { storeId?: string; count?: number; scopeKey?: string };
    if (parsed?.storeId !== storeId || !parsed?.count || parsed.count <= 0) return false;
    if (parsed.scopeKey) {
      const draft = readScopedPosDraftCart(parsed.scopeKey);
      return Boolean(draft && draft.items.length > 0);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Computes non-expired available stock and active FEFO batch price for a product.
 */
export function resolveProductPosStockAndPrice(
  product: Product,
  batches: ProductBatch[]
): {
  availableStock: number;
  unitPrice: number;
  purchaseCost: number;
  hasExpiredOnly: boolean;
} {
  const prodBatches = batches.filter((b) => b.product_id === product.id && b.qty_remaining > 0);
  const validBatches = prodBatches
    .filter((b) => computeExpiryStatus(b.expiry_date).status !== 'EXPIRED')
    .sort((a, b) => new Date(a.expiry_date).getTime() - new Date(b.expiry_date).getTime());

  const availableStock =
    prodBatches.length > 0
      ? validBatches.reduce((sum, b) => sum + b.qty_remaining, 0)
      : Number(product.stock_quantity || 0);

  const earliest = validBatches[0];
  const unitPrice =
    earliest && earliest.selling_price && earliest.selling_price > 0
      ? earliest.selling_price
      : Number(product.selling_price || 0);
  const purchaseCost =
    earliest && earliest.purchase_price && earliest.purchase_price > 0
      ? earliest.purchase_price
      : Number(product.purchase_price || 0);

  return {
    availableStock: Number(Math.max(0, availableStock).toFixed(2)),
    unitPrice,
    purchaseCost,
    hasExpiredOnly: prodBatches.length > 0 && validBatches.length === 0,
  };
}

export function isSameNormalizedBarcode(a: string | null | undefined, b: string | null | undefined): boolean {
  const normA = normalizeBarcodeInput(a || '');
  const normB = normalizeBarcodeInput(b || '');
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  const candA = getBarcodeCandidates(normA);
  return candA.includes(normB);
}

/**
 * Stationary-barcode duplicate suppression & re-arming state machine for Continuous Scan Mode.
 * - Rejects continuous repeated detections while the same barcode remains stationary in the camera frame.
 * - Re-arms as soon as the barcode leaves the detection area (consecutive missed frames / absence gap),
 *   OR a different barcode is presented (immediate accept!).
 */
export interface BarcodeReArmEvaluation {
  accepted: boolean;
  reason: 'accepted' | 'stationary_duplicate' | 'invalid';
  normalizedBarcode: string;
}

export class BarcodeReArmTracker {
  private activeBarcode: string | null = null;
  private isArmed = true;
  private lastAcceptedAt = 0;
  private lastSeenAt = 0;
  private missedFramesSinceSeen = 0;
  private readonly reArmAbsenceMs: number;
  private readonly reArmMissedFrames: number;
  private readonly minSameBarcodeCooldownMs: number;

  constructor(options?: {
    reArmAbsenceMs?: number;
    reArmMissedFrames?: number;
    minSameBarcodeCooldownMs?: number;
  }) {
    this.reArmAbsenceMs = options?.reArmAbsenceMs ?? 900;
    this.reArmMissedFrames = options?.reArmMissedFrames ?? 4;
    this.minSameBarcodeCooldownMs = options?.minSameBarcodeCooldownMs ?? 1200;
  }

  /** Called on camera decode ticks where NO barcode was visible in the frame. */
  public markFrameWithoutBarcode(now: number = Date.now()): void {
    if (!this.activeBarcode || this.isArmed) return;
    this.missedFramesSinceSeen += 1;
    const elapsedSinceSeen = now - this.lastSeenAt;
    if (
      this.missedFramesSinceSeen >= this.reArmMissedFrames &&
      elapsedSinceSeen >= this.reArmAbsenceMs
    ) {
      this.isArmed = true;
    }
  }

  /** Evaluates a detected barcode in Continuous Scan Mode. */
  public evaluateDetection(rawCode: string, now: number = Date.now()): BarcodeReArmEvaluation {
    const clean = normalizeBarcodeInput(rawCode);
    if (!clean) {
      return { accepted: false, reason: 'invalid', normalizedBarcode: '' };
    }

    // Any DIFFERENT barcode is accepted immediately without waiting!
    if (!this.activeBarcode || !isSameNormalizedBarcode(this.activeBarcode, clean)) {
      this.activeBarcode = clean;
      this.isArmed = false;
      this.lastAcceptedAt = now;
      this.lastSeenAt = now;
      this.missedFramesSinceSeen = 0;
      return { accepted: true, reason: 'accepted', normalizedBarcode: clean };
    }

    // Same barcode still present in frame: refresh lastSeenAt & reset missed counter
    const absenceDuration = now - this.lastSeenAt;
    const sinceLastAccept = now - this.lastAcceptedAt;
    this.lastSeenAt = now;
    this.missedFramesSinceSeen = 0;

    // Allow intentional rescan once the barcode clearly left & came back (or explicitly re-armed)
    const reArmedByAbsence = absenceDuration >= this.reArmAbsenceMs;
    if ((this.isArmed || reArmedByAbsence) && sinceLastAccept >= this.minSameBarcodeCooldownMs) {
      this.activeBarcode = clean;
      this.isArmed = false;
      this.lastAcceptedAt = now;
      return { accepted: true, reason: 'accepted', normalizedBarcode: clean };
    }

    // Still stationary inside frame -> suppress duplicate increment & confirmation beep
    return { accepted: false, reason: 'stationary_duplicate', normalizedBarcode: clean };
  }

  /** Force re-arm immediately (e.g. when cashier clicks "Retry Scan" on unknown barcode). */
  public reArmNow(): void {
    this.activeBarcode = null;
    this.isArmed = true;
    this.lastSeenAt = 0;
    this.missedFramesSinceSeen = 0;
  }

  public reset(): void {
    this.reArmNow();
    this.lastAcceptedAt = 0;
  }
}

export interface PosCartSummaryTotals {
  uniqueProducts: number;
  totalUnits: number;
  subtotal: number;
  itemDiscountsTotal: number;
  billDiscount: number;
  totalDiscount: number;
  isGstRegistered: boolean;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
  roundOff: number;
  netPayable: number;
  taxResult: InvoiceCalculationResult;
}

/**
 * Authoritative live cart summary helper backed by `calculateInvoiceTotals()` from `taxInvoiceUtils.ts`.
 * Ensures Continuous Scanner summary, Bill Review summary, and GST breakdown stay 100% consistent.
 */
export function computePosCartSummary(options: {
  cart: SaleItem[];
  billDiscount: number;
  businessSettings?: BusinessSettingsData | null;
  businessStateName?: string | null;
  placeOfSupplyStateName?: string | null;
  productTaxMetaById?: Map<string, { gstRate?: number | null; hsnSac?: string | null }>;
}): PosCartSummaryTotals {
  const { cart, billDiscount, businessSettings, businessStateName, placeOfSupplyStateName, productTaxMetaById } =
    options;

  const uniqueProducts = cart.length;
  const totalUnits = Number(cart.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0).toFixed(2));
  const subtotal = Number(
    cart.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unit_price) || 0), 0).toFixed(2)
  );
  const itemDiscountsTotal = Number(
    cart.reduce((sum, item) => sum + Math.max(0, Number(item.discount || 0)), 0).toFixed(2)
  );
  const afterItemDiscounts = Math.max(0, Number((subtotal - itemDiscountsTotal).toFixed(2)));
  const clampedBillDiscount = Math.max(0, Math.min(afterItemDiscounts, Number((billDiscount || 0).toFixed(2))));

  const taxCfg = (businessSettings?.tax_settings || {}) as Record<string, unknown>;
  const isGstRegistered = Boolean(taxCfg.gst_registered);
  const pricingMode: PricingMode = taxCfg.pricing_mode === 'exclusive' ? 'exclusive' : 'inclusive';
  const defaultGstRatePercent =
    typeof taxCfg.default_gst_rate === 'number' && Number.isFinite(taxCfg.default_gst_rate)
      ? taxCfg.default_gst_rate
      : 5;
  const rounding: TaxRoundingMode =
    taxCfg.tax_rounding === 'nearest_rupee' ? 'nearest_rupee' : 'none';
  const businessStateCode = getGstStateCode(
    (typeof taxCfg.state === 'string' && taxCfg.state) || businessStateName || ''
  );
  const placeOfSupplyStateCode = getGstStateCode(placeOfSupplyStateName || '');

  const taxResult = calculateInvoiceTotals({
    items: cart.map((it) => {
      const meta = productTaxMetaById?.get(it.product_id);
      return {
        id: it.product_id,
        name: it.product_name,
        quantity: it.quantity,
        unit: it.unit,
        unitPrice: it.unit_price,
        discount: it.discount || 0,
        gstRate: meta?.gstRate,
        hsnSac: meta?.hsnSac,
      };
    }),
    invoiceDiscount: clampedBillDiscount,
    isGstRegistered,
    defaultGstRatePercent,
    pricingMode,
    businessStateCode,
    placeOfSupplyStateCode: placeOfSupplyStateCode || businessStateCode,
    rounding,
  });

  return {
    uniqueProducts,
    totalUnits,
    subtotal,
    itemDiscountsTotal,
    billDiscount: clampedBillDiscount,
    totalDiscount: taxResult.discountTotal,
    isGstRegistered,
    taxableValue: taxResult.taxableValueTotal,
    cgst: taxResult.cgstTotal,
    sgst: taxResult.sgstTotal,
    igst: taxResult.igstTotal,
    totalTax: taxResult.totalTax,
    roundOff: taxResult.roundOff,
    netPayable: taxResult.grandTotal,
    taxResult,
  };
}
