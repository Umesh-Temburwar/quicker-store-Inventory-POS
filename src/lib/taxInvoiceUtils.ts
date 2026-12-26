/**
 * Pure validation, GST/tax preview, and invoice formatting helpers.
 * No side effects or network calls — shared by UI editors, Invoice Preview,
 * and automated unit tests.
 */

export const GST_STATE_CODES: Record<string, string> = {
  'Jammu and Kashmir': '01',
  'Himachal Pradesh': '02',
  Punjab: '03',
  Chandigarh: '04',
  Uttarakhand: '05',
  Haryana: '06',
  Delhi: '07',
  Rajasthan: '08',
  'Uttar Pradesh': '09',
  Bihar: '10',
  Sikkim: '11',
  'Arunachal Pradesh': '12',
  Nagaland: '13',
  Manipur: '14',
  Mizoram: '15',
  Tripura: '16',
  Meghalaya: '17',
  Assam: '18',
  'West Bengal': '19',
  Jharkhand: '20',
  Odisha: '21',
  Chhattisgarh: '22',
  'Madhya Pradesh': '23',
  Gujarat: '24',
  'Dadra and Nagar Haveli and Daman and Diu': '26',
  Maharashtra: '27',
  Karnataka: '29',
  Goa: '30',
  Lakshadweep: '31',
  Kerala: '32',
  'Tamil Nadu': '33',
  Puducherry: '34',
  'Andaman and Nicobar Islands': '35',
  Telangana: '36',
  'Andhra Pradesh': '37',
  Ladakh: '38',
};

export const getGstStateCode = (stateName?: string | null): string => {
  if (!stateName) return '';
  return GST_STATE_CODES[stateName.trim()] || '';
};

export const GSTIN_FORMAT_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export interface GstinValidationResult {
  valid: boolean;
  normalized: string;
  stateCodePrefix: string;
  error?: string;
  /** Format validation never verifies government registration status. */
  disclaimer: string;
}

export const validateGstinFormat = (
  raw: string,
  options?: { required?: boolean; expectedStateCode?: string }
): GstinValidationResult => {
  const disclaimer = 'Format check only — not verified with GST portal.';
  const normalized = (raw || '').trim().toUpperCase().replace(/\s+/g, '');

  if (!normalized) {
    if (options?.required) {
      return {
        valid: false,
        normalized: '',
        stateCodePrefix: '',
        error: 'GSTIN is required when GST registration is enabled.',
        disclaimer,
      };
    }
    return { valid: true, normalized: '', stateCodePrefix: '', disclaimer };
  }

  if (normalized.length !== 15) {
    return {
      valid: false,
      normalized,
      stateCodePrefix: normalized.slice(0, 2),
      error: 'GSTIN must be exactly 15 characters (e.g. 27ABCDE1234F1Z5).',
      disclaimer,
    };
  }

  if (!GSTIN_FORMAT_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      stateCodePrefix: normalized.slice(0, 2),
      error: 'Invalid GSTIN format. Expected 2-digit state code + PAN + entity code + Z + check char.',
      disclaimer,
    };
  }

  const stateCodePrefix = normalized.slice(0, 2);
  if (options?.expectedStateCode && stateCodePrefix !== options.expectedStateCode) {
    return {
      valid: false,
      normalized,
      stateCodePrefix,
      error: `GSTIN state code (${stateCodePrefix}) does not match selected state code (${options.expectedStateCode}).`,
      disclaimer,
    };
  }

  return { valid: true, normalized, stateCodePrefix, disclaimer };
};

export interface ProfileValidationResult {
  valid: boolean;
  fullNameError?: string;
  phoneError?: string;
  cleanName: string;
  cleanPhone: string;
  cleanCountryCode: string;
}

export const validateProfileFields = (
  fullName: string,
  phone: string,
  countryCode: string
): ProfileValidationResult => {
  const cleanName = (fullName || '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
  const cleanCountryCode = (countryCode || '+91').trim() || '+91';
  const digitsOnly = (phone || '').replace(/\D/g, '');

  let fullNameError: string | undefined;
  let phoneError: string | undefined;

  if (cleanName.length < 2) {
    fullNameError = 'Full name must be at least 2 characters.';
  } else if (cleanName.length > 120) {
    fullNameError = 'Full name cannot exceed 120 characters.';
  }

  if (digitsOnly.length > 0) {
    if (cleanCountryCode === '+91') {
      if (!/^[6-9]\d{9}$/.test(digitsOnly)) {
        phoneError = 'Enter a valid 10-digit Indian mobile number (starting with 6–9).';
      }
    } else if (digitsOnly.length < 6 || digitsOnly.length > 15) {
      phoneError = 'Enter a valid international phone number (6–15 digits).';
    }
  }

  return {
    valid: !fullNameError && !phoneError,
    fullNameError,
    phoneError,
    cleanName,
    cleanPhone: digitsOnly,
    cleanCountryCode,
  };
};

export type PricingMode = 'inclusive' | 'exclusive';
export type TaxRoundingMode = 'none' | 'nearest_rupee';
export type InvoiceNumberFormat = 'prefix_seq' | 'prefix_fy_seq' | 'prefix_yyyymm_seq';

export interface TaxCalculationInput {
  amount: number;
  gstRatePercent: number;
  pricingMode: PricingMode;
  isGstRegistered: boolean;
  isInterState: boolean;
  rounding: TaxRoundingMode;
}

export interface TaxBreakdown {
  taxableValue: number;
  totalTax: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  grandTotal: number;
}

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Pure GST tax calculator used by the sample Invoice Preview.
 * Preserves historical invoice snapshots by never mutating stored invoices.
 */
export const calculateTaxBreakdown = (input: TaxCalculationInput): TaxBreakdown => {
  const safeAmount = Number.isFinite(input.amount) && input.amount > 0 ? input.amount : 0;
  const safeRate =
    input.isGstRegistered && Number.isFinite(input.gstRatePercent) && input.gstRatePercent > 0
      ? Math.min(28, input.gstRatePercent)
      : 0;

  let taxableValue = safeAmount;
  let totalTax = 0;

  if (safeRate > 0) {
    if (input.pricingMode === 'inclusive') {
      taxableValue = round2(safeAmount / (1 + safeRate / 100));
      totalTax = round2(safeAmount - taxableValue);
    } else {
      taxableValue = round2(safeAmount);
      totalTax = round2((taxableValue * safeRate) / 100);
    }
  } else {
    taxableValue = round2(safeAmount);
  }

  let cgst = 0;
  let sgst = 0;
  let igst = 0;

  if (totalTax > 0) {
    if (input.isInterState) {
      igst = totalTax;
    } else {
      cgst = round2(totalTax / 2);
      sgst = round2(totalTax - cgst);
    }
  }

  const unroundedTotal = round2(taxableValue + totalTax);
  const grandTotal =
    input.rounding === 'nearest_rupee' ? Math.round(unroundedTotal) : unroundedTotal;
  const roundOff = round2(grandTotal - unroundedTotal);

  return {
    taxableValue,
    totalTax,
    cgst,
    sgst,
    igst,
    roundOff,
    grandTotal,
  };
};

export interface InvoiceCalcLineInput {
  id?: string;
  name: string;
  quantity: number;
  unit?: string;
  unitPrice: number;
  discount?: number;
  /** Optional product-level GST rate (0–28%). Falls back to business default only when undefined. */
  gstRate?: number | null;
  hsnSac?: string | null;
}

export interface InvoiceCalcLineResult extends InvoiceCalcLineInput {
  grossLineAmount: number;
  effectiveDiscount: number;
  appliedGstRate: number;
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  lineTotal: number;
}

export interface InvoiceCalculationResult {
  lines: InvoiceCalcLineResult[];
  subtotal: number;
  discountTotal: number;
  taxableValueTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  totalTax: number;
  roundOff: number;
  grandTotal: number;
  isInterState: boolean;
}

/**
 * Authoritative multi-line invoice tax calculator used by POS checkout,
 * sample invoice preview, thermal 58mm/80mm receipts, and A4 PDF rendering.
 * Determines intra- vs inter-state strictly from business vs place-of-supply
 * GST state codes (never from customer phone or device GPS).
 */
export const calculateInvoiceTotals = (options: {
  items: InvoiceCalcLineInput[];
  invoiceDiscount?: number;
  isGstRegistered: boolean;
  defaultGstRatePercent?: number;
  pricingMode: PricingMode;
  businessStateCode?: string;
  placeOfSupplyStateCode?: string;
  rounding: TaxRoundingMode;
}): InvoiceCalculationResult => {
  const bCode = (options.businessStateCode || '').trim();
  const posCode = (options.placeOfSupplyStateCode || bCode).trim();
  const isInterState = Boolean(bCode && posCode && bCode !== posCode);
  const fallbackRate =
    typeof options.defaultGstRatePercent === 'number' && options.defaultGstRatePercent >= 0
      ? Math.min(28, options.defaultGstRatePercent)
      : 0;

  const preLines = options.items.map((item) => {
    const qty = Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 0;
    const price = Number.isFinite(item.unitPrice) && item.unitPrice >= 0 ? item.unitPrice : 0;
    const gross = round2(qty * price);
    const lineDisc = Math.min(
      gross,
      Number.isFinite(item.discount) && (item.discount || 0) > 0 ? Number(item.discount) : 0
    );
    return { item, gross, lineDisc, afterLineDisc: round2(gross - lineDisc) };
  });

  const subtotal = round2(preLines.reduce((acc, l) => acc + l.gross, 0));
  const afterAllLineDisc = round2(preLines.reduce((acc, l) => acc + l.afterLineDisc, 0));
  const rawInvDisc =
    Number.isFinite(options.invoiceDiscount) && (options.invoiceDiscount || 0) > 0
      ? Number(options.invoiceDiscount)
      : 0;
  const invDisc = Math.min(afterAllLineDisc, rawInvDisc);

  let remainingInvDisc = invDisc;
  const lines: InvoiceCalcLineResult[] = preLines.map((pl, idx) => {
    const isLast = idx === preLines.length - 1;
    const shareDisc =
      invDisc > 0 && afterAllLineDisc > 0
        ? isLast
          ? round2(remainingInvDisc)
          : round2((pl.afterLineDisc / afterAllLineDisc) * invDisc)
        : 0;
    remainingInvDisc = round2(remainingInvDisc - shareDisc);

    const netBeforeTaxRule = Math.max(0, round2(pl.afterLineDisc - shareDisc));
    const appliedGstRate =
      options.isGstRegistered
        ? typeof pl.item.gstRate === 'number' && Number.isFinite(pl.item.gstRate)
          ? Math.max(0, Math.min(28, pl.item.gstRate))
          : fallbackRate
        : 0;

    const tb = calculateTaxBreakdown({
      amount: netBeforeTaxRule,
      gstRatePercent: appliedGstRate,
      pricingMode: options.pricingMode,
      isGstRegistered: options.isGstRegistered,
      isInterState,
      rounding: 'none',
    });

    return {
      ...pl.item,
      grossLineAmount: pl.gross,
      effectiveDiscount: round2(pl.lineDisc + shareDisc),
      appliedGstRate,
      taxableValue: tb.taxableValue,
      cgstAmount: tb.cgst,
      sgstAmount: tb.sgst,
      igstAmount: tb.igst,
      totalTax: tb.totalTax,
      lineTotal: tb.grandTotal,
    };
  });

  const discountTotal = round2(lines.reduce((acc, l) => acc + l.effectiveDiscount, 0));
  const taxableValueTotal = round2(lines.reduce((acc, l) => acc + l.taxableValue, 0));
  const cgstTotal = round2(lines.reduce((acc, l) => acc + l.cgstAmount, 0));
  const sgstTotal = round2(lines.reduce((acc, l) => acc + l.sgstAmount, 0));
  const igstTotal = round2(lines.reduce((acc, l) => acc + l.igstAmount, 0));
  const totalTax = round2(cgstTotal + sgstTotal + igstTotal);
  const unroundedGrand = round2(taxableValueTotal + totalTax);
  const grandTotal =
    options.rounding === 'nearest_rupee' ? Math.round(unroundedGrand) : unroundedGrand;
  const roundOff = round2(grandTotal - unroundedGrand);

  return {
    lines,
    subtotal,
    discountTotal,
    taxableValueTotal,
    cgstTotal,
    sgstTotal,
    igstTotal,
    totalTax,
    roundOff,
    grandTotal,
    isInterState,
  };
};

export const formatInvoiceNumber = (options: {
  prefix: string;
  financialYear?: 'april_march' | 'january_december';
  format: InvoiceNumberFormat;
  sequence: number;
  date?: Date;
}): string => {
  const cleanPrefix = (options.prefix || 'INV').toUpperCase().replace(/[^A-Z0-9-]/g, '') || 'INV';
  const seq = String(Math.max(1, Math.floor(options.sequence || 1))).padStart(4, '0');
  const d = options.date || new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');

  if (options.format === 'prefix_yyyymm_seq') {
    return `${cleanPrefix}-${yyyy}${mm}-${seq}`;
  }
  if (options.format === 'prefix_fy_seq') {
    const isAprilStart = (options.financialYear || 'april_march') === 'april_march';
    const startYear = isAprilStart && d.getMonth() < 3 ? yyyy - 1 : yyyy;
    const endYearShort = String((isAprilStart ? startYear + 1 : startYear) % 100).padStart(2, '0');
    const fy = isAprilStart ? `${String(startYear % 100).padStart(2, '0')}-${endYearShort}` : `${startYear}`;
    return `${cleanPrefix}/${fy}/${seq}`;
  }
  return `${cleanPrefix}-${seq}`;
};
