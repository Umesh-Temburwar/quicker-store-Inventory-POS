/**
 * Unified Invoice Renderer (Thermal 58mm, Thermal 80mm, A4 HTML Print/PDF)
 * Pure helper using the exact same `calculateInvoiceTotals` logic as POS checkout.
 * Always preserves historical invoice snapshot values when reprinting legacy bills.
 */

import { escapeHtmlStrict } from './sanitize';
import type { PricingMode, TaxRoundingMode } from './taxInvoiceUtils';

export type InvoicePaperFormat = 'thermal_58mm' | 'thermal_80mm' | 'a4';

export interface InvoiceLineItem {
  name: string;
  quantity: number;
  unit?: string;
  unitPrice: number;
  discount?: number;
  hsnSac?: string | null;
  gstRate?: number;
  taxableValue?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  lineTotal: number;
}

export interface InvoiceRenderData {
  invoiceNo: string;
  dateTimeLabel: string;
  businessName: string;
  businessAddress?: string;
  businessPhone?: string;
  businessState?: string;
  businessStateCode?: string;
  gstin?: string | null;
  fssai?: string | null;
  logoUrl?: string | null;
  customerName?: string;
  customerPhone?: string;
  placeOfSupply?: string;
  paymentMode?: string;
  upiId?: string | null;
  footerNote?: string;
  terms?: string;
  pricingMode?: PricingMode;
  roundingMode?: TaxRoundingMode;
  isGstInvoice?: boolean;
  showLogo?: boolean;
  showGstBreakdown?: boolean;
  showContact?: boolean;
  showPaymentMethods?: boolean;
  showUpiQr?: boolean;
  showHsnSac?: boolean;
  items: InvoiceLineItem[];
  subtotal: number;
  discount: number;
  taxableValue: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff: number;
  grandTotal: number;
  isSamplePreview?: boolean;
}

const fmt = (n: number): string => (Number.isFinite(n) ? n.toFixed(2) : '0.00');

export const renderInvoiceHtml = (
  data: InvoiceRenderData,
  paperFormat: InvoicePaperFormat = 'thermal_80mm'
): string => {
  const isThermal = paperFormat !== 'a4';
  const widthCss =
    paperFormat === 'thermal_58mm'
      ? '58mm'
      : paperFormat === 'thermal_80mm'
      ? '80mm'
      : '210mm';

  const safeName = escapeHtmlStrict(data.businessName || 'Quiker ERP');
  const safeInvNo = escapeHtmlStrict(data.invoiceNo);
  const safeDate = escapeHtmlStrict(data.dateTimeLabel);
  const safeAddr = escapeHtmlStrict(data.businessAddress || '');
  const safePhone = escapeHtmlStrict(data.businessPhone || '');
  const safeGstin = escapeHtmlStrict(data.gstin || '');
  const safeFssai = escapeHtmlStrict(data.fssai || '');
  const safeCust = escapeHtmlStrict(data.customerName || 'Counter Customer');
  const safeCustPhone = escapeHtmlStrict(data.customerPhone || '');
  const safePayment = escapeHtmlStrict(data.paymentMode || 'Cash');
  const safeUpi = escapeHtmlStrict(data.upiId || '');
  const safeFooter = escapeHtmlStrict(data.footerNote || 'Thank you! Visit again');
  const safeTerms = escapeHtmlStrict(data.terms || '');
  const safePos = escapeHtmlStrict(data.placeOfSupply || data.businessState || '');

  const showGst = Boolean(data.isGstInvoice && data.showGstBreakdown !== false);
  const showHsn = Boolean(data.showHsnSac);
  const showLogo = Boolean(data.showLogo !== false && data.logoUrl);

  const rowsHtml = data.items
    .map((item, idx) => {
      const rateLabel =
        showGst && typeof item.gstRate === 'number' ? ` (${item.gstRate}%)` : '';
      const hsnCell = showHsn
        ? `<td style="padding:4px;font-family:monospace;">${escapeHtmlStrict(item.hsnSac || '—')}</td>`
        : '';
      return `<tr style="border-bottom:1px solid #e2e8f0;">
        <td style="padding:4px;">${idx + 1}. ${escapeHtmlStrict(item.name)}${escapeHtmlStrict(rateLabel)}</td>
        ${hsnCell}
        <td style="padding:4px;text-align:right;font-family:monospace;">${fmt(item.quantity)}${item.unit ? ' ' + escapeHtmlStrict(item.unit) : ''}</td>
        <td style="padding:4px;text-align:right;font-family:monospace;">₹${fmt(item.unitPrice)}</td>
        <td style="padding:4px;text-align:right;font-family:monospace;font-weight:700;">₹${fmt(item.lineTotal)}</td>
      </tr>`;
    })
    .join('');

  const taxRows: string[] = [];
  if (showGst) {
    taxRows.push(`<div class="row"><span>Taxable Value</span><span>₹${fmt(data.taxableValue)}</span></div>`);
    if (data.igstTotal > 0) {
      taxRows.push(`<div class="row"><span>IGST</span><span>₹${fmt(data.igstTotal)}</span></div>`);
    } else if (data.cgstTotal > 0 || data.sgstTotal > 0) {
      taxRows.push(`<div class="row"><span>CGST</span><span>₹${fmt(data.cgstTotal)}</span></div>`);
      taxRows.push(`<div class="row"><span>SGST</span><span>₹${fmt(data.sgstTotal)}</span></div>`);
    }
  }
  if (data.discount > 0) {
    taxRows.push(`<div class="row"><span>Discount</span><span>-₹${fmt(data.discount)}</span></div>`);
  }
  if (Math.abs(data.roundOff) > 0.001) {
    const sign = data.roundOff > 0 ? '+' : '';
    taxRows.push(`<div class="row"><span>Round Off</span><span>${sign}₹${fmt(data.roundOff)}</span></div>`);
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${safeInvNo} — ${safeName}</title>
<style>
  body { font-family: Arial, sans-serif; color: #0f172a; margin: 0; padding: ${isThermal ? '8px' : '24px'}; background: #fff; }
  .sheet { max-width: ${widthCss}; margin: 0 auto; font-size: ${paperFormat === 'thermal_58mm' ? '10px' : isThermal ? '11px' : '12px'}; }
  .center { text-align: center; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 4px; background: #fef3c7; color: #92400e; font-size: 9px; font-weight: 700; text-transform: uppercase; margin-bottom: 4px; }
  .row { display: flex; justify-content: space-between; gap: 8px; padding: 2px 0; font-family: monospace; }
  .total { font-size: ${isThermal ? '14px' : '16px'}; font-weight: 800; border-top: 2px solid #0f172a; padding-top: 6px; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0; }
  th { text-align: left; border-bottom: 1px solid #0f172a; padding: 4px; font-size: 10px; }
  @media print { body { padding: 0; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="center" style="border-bottom:1px dashed #64748b;padding-bottom:8px;">
      ${data.isSamplePreview ? '<div class="badge">Sample Preview — Not a Tax Invoice</div>' : ''}
      ${showLogo ? `<div><img src="${escapeHtmlStrict(data.logoUrl || '')}" alt="Logo" style="max-height:42px;object-fit:contain;margin-bottom:4px;" /></div>` : ''}
      <div style="font-size:${isThermal ? '14px' : '18px'};font-weight:800;">${safeName}</div>
      ${data.showContact !== false && safeAddr ? `<div>${safeAddr}</div>` : ''}
      ${data.showContact !== false && safePhone ? `<div>Ph: ${safePhone}</div>` : ''}
      ${safeGstin ? `<div style="font-family:monospace;font-weight:700;">GSTIN: ${safeGstin}</div>` : ''}
      ${safeFssai ? `<div style="font-family:monospace;">FSSAI: ${safeFssai}</div>` : ''}
      <div style="font-weight:700;margin-top:4px;">${data.isGstInvoice ? 'TAX INVOICE' : 'CASH MEMO / BILL'}</div>
    </div>
    <div style="padding:6px 0;border-bottom:1px dashed #64748b;">
      <div class="row"><span>Invoice: ${safeInvNo}</span><span>${safeDate}</span></div>
      <div class="row"><span>Customer: ${safeCust}</span><span>${safeCustPhone}</span></div>
      ${safePos ? `<div class="row"><span>Place of Supply: ${safePos}</span><span></span></div>` : ''}
    </div>
    <table>
      <thead>
        <tr>
          <th>Item</th>
          ${showHsn ? '<th>HSN</th>' : ''}
          <th style="text-align:right;">Qty</th>
          <th style="text-align:right;">Rate</th>
          <th style="text-align:right;">Amt</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div style="border-top:1px dashed #64748b;padding-top:6px;">
      <div class="row"><span>Subtotal</span><span>₹${fmt(data.subtotal)}</span></div>
      ${taxRows.join('\n      ')}
      <div class="row total"><span>Grand Total</span><span>₹${fmt(data.grandTotal)}</span></div>
    </div>
    <div class="center" style="border-top:1px dashed #64748b;margin-top:8px;padding-top:8px;">
      ${data.showPaymentMethods !== false ? `<div>Payment Mode: <strong>${safePayment}</strong></div>` : ''}
      ${data.showUpiQr !== false && safeUpi ? `<div style="font-family:monospace;">UPI: ${safeUpi}</div>` : ''}
      ${safeTerms ? `<div style="font-style:italic;margin-top:4px;">${safeTerms}</div>` : ''}
      <div style="margin-top:4px;font-weight:600;">${safeFooter}</div>
    </div>
  </div>
</body>
</html>`;
};

export const openInvoicePrintWindow = (
  data: InvoiceRenderData,
  paperFormat: InvoicePaperFormat = 'thermal_80mm'
): boolean => {
  if (typeof window === 'undefined') return false;
  const html = renderInvoiceHtml(data, paperFormat);
  const win = window.open('', '_blank', 'noopener,noreferrer,width=820,height=900');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  return true;
};
