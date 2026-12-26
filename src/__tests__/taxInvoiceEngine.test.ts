import { describe, it, expect } from 'vitest';
import { calculateInvoiceTotals } from '../lib/taxInvoiceUtils';
import { renderInvoiceHtml } from '../lib/invoiceRenderer';

describe('Phase 7 — Multi-Line GST Invoice Engine', () => {
  it('calculates mixed GST rates (0%, 5%, 18%) inclusive intra-state accurately', () => {
    const res = calculateInvoiceTotals({
      items: [
        { name: 'Fresh Milk (Exempt)', quantity: 2, unitPrice: 60, gstRate: 0 },
        { name: 'Paneer (5%)', quantity: 1, unitPrice: 105, gstRate: 5 },
        { name: 'Packaged Snack (18%)', quantity: 1, unitPrice: 118, gstRate: 18 },
      ],
      isGstRegistered: true,
      pricingMode: 'inclusive',
      businessStateCode: '27',
      placeOfSupplyStateCode: '27',
      rounding: 'none',
    });

    expect(res.isInterState).toBe(false);
    expect(res.subtotal).toBe(343);
    expect(res.lines[0].totalTax).toBe(0);
    expect(res.lines[1].taxableValue).toBe(100);
    expect(res.lines[1].totalTax).toBe(5);
    expect(res.lines[2].taxableValue).toBe(100);
    expect(res.lines[2].totalTax).toBe(18);
    expect(res.cgstTotal).toBe(11.5);
    expect(res.sgstTotal).toBe(11.5);
    expect(res.igstTotal).toBe(0);
    expect(res.grandTotal).toBe(343);
  });

  it('applies IGST for inter-state place of supply and allocates invoice discount', () => {
    const res = calculateInvoiceTotals({
      items: [
        { name: 'Item A', quantity: 1, unitPrice: 100, gstRate: 18 },
        { name: 'Item B', quantity: 1, unitPrice: 100, gstRate: 18 },
      ],
      invoiceDiscount: 20,
      isGstRegistered: true,
      pricingMode: 'exclusive',
      businessStateCode: '27',
      placeOfSupplyStateCode: '24',
      rounding: 'nearest_rupee',
    });

    expect(res.isInterState).toBe(true);
    expect(res.discountTotal).toBe(20);
    expect(res.taxableValueTotal).toBe(180);
    expect(res.igstTotal).toBe(32.4);
    expect(res.cgstTotal).toBe(0);
    expect(res.sgstTotal).toBe(0);
    expect(res.grandTotal).toBe(212);
    expect(res.roundOff).toBe(0.4 * -1);
  });

  it('returns zero tax for unregistered businesses', () => {
    const res = calculateInvoiceTotals({
      items: [{ name: 'Milk', quantity: 3, unitPrice: 50, gstRate: 18 }],
      isGstRegistered: false,
      pricingMode: 'exclusive',
      rounding: 'none',
    });
    expect(res.totalTax).toBe(0);
    expect(res.grandTotal).toBe(150);
  });

  it('renders XSS-safe 58mm, 80mm, and A4 HTML invoices consistently', () => {
    const base = {
      invoiceNo: 'INV/25-26/0001',
      dateTimeLabel: '26 Dec 2026',
      businessName: 'Shree <script>alert(1)</script> Dairy',
      gstin: '27ABCDE1234F1Z5',
      isGstInvoice: true,
      showGstBreakdown: true,
      items: [{ name: 'Milk <b>1L</b>', quantity: 1, unitPrice: 60, gstRate: 0, lineTotal: 60 }],
      subtotal: 60,
      discount: 0,
      taxableValue: 60,
      cgstTotal: 0,
      sgstTotal: 0,
      igstTotal: 0,
      roundOff: 0,
      grandTotal: 60,
      isSamplePreview: true,
    };

    const html58 = renderInvoiceHtml(base, 'thermal_58mm');
    const html80 = renderInvoiceHtml(base, 'thermal_80mm');
    const htmlA4 = renderInvoiceHtml(base, 'a4');

    expect(html58).toContain('max-width: 58mm');
    expect(html80).toContain('max-width: 80mm');
    expect(htmlA4).toContain('max-width: 210mm');
    expect(html58).not.toContain('<script>');
    expect(html58).toContain('&lt;script&gt;');
    expect(htmlA4).toContain('Sample Preview');
  });
});
