import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, FileText, Printer, Receipt } from 'lucide-react';
import { openInvoicePrintWindow, type InvoicePaperFormat } from '../../../lib/invoiceRenderer';
import { recordSettingsAuditEvent } from '../../../lib/settingsSyncAudit';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { INDIAN_STATES } from '../../../config/businessCatalog';
import { updateBusinessSettings } from '../../../services/workspaceService';
import {
  updateMyStoreBranding,
  useActiveStoreProfile,
} from '../../../services/storeProfileService';
import {
  calculateTaxBreakdown,
  formatInvoiceNumber,
  getGstStateCode,
  validateGstinFormat,
  type InvoiceNumberFormat,
  type PricingMode,
  type TaxRoundingMode,
} from '../../../lib/taxInvoiceUtils';
import { SettingSection, ToggleSwitch } from '../SettingsPrimitives';
import { SettingsScopeBadge } from '../components/SettingsScopeBadge';
import { StickySaveBar } from '../components/StickySaveBar';
import { useRegisterDirtySection } from '../hooks/useUnsavedChanges';

interface TaxInvoiceFormState {
  gstRegistered: boolean;
  gstin: string;
  registeredBusinessName: string;
  state: string;
  pricingMode: PricingMode;
  defaultGstRate: number;
  taxRounding: TaxRoundingMode;
  hsnSacEnabled: boolean;
  defaultHsnSac: string;
  invoiceType: 'gst' | 'non_gst';
  paperSize: 'thermal_58mm' | 'thermal_80mm' | 'a4';
  invoicePrefix: string;
  invoiceNumberFormat: InvoiceNumberFormat;
  financialYear: 'april_march' | 'january_december';
  nextInvoiceSequence: number;
  invoiceTerms: string;
  showLogoOnReceipt: boolean;
  showGstBreakdown: boolean;
  showContactOnInvoice: boolean;
  showPaymentMethods: boolean;
  showUpiQr: boolean;
}

const buildInitialForm = (
  settings: any,
  storeName: string,
  storeState: string,
  storeGstin: string,
  storePrefix: string
): TaxInvoiceFormState => {
  const tax = (settings?.tax_settings || {}) as Record<string, any>;
  const billing = (settings?.billing_preferences || {}) as Record<string, any>;
  const regional = (settings?.regional_settings || {}) as Record<string, any>;

  const gstRegistered = Boolean(tax.gst_registered);
  const paper = billing.paperSize || billing.paper_size || 'thermal_80mm';
  const format = billing.invoiceNumberFormat || billing.invoice_number_format || 'prefix_fy_seq';
  const fy = regional.financialYear || billing.financialYear || 'april_march';

  return {
    gstRegistered,
    gstin: String(tax.gstin || storeGstin || '').toUpperCase(),
    registeredBusinessName: String(tax.registered_business_name || storeName || ''),
    state: String(tax.state || storeState || ''),
    pricingMode: tax.pricing_mode === 'exclusive' ? 'exclusive' : 'inclusive',
    defaultGstRate: typeof tax.default_gst_rate === 'number' ? tax.default_gst_rate : 5,
    taxRounding: tax.tax_rounding === 'nearest_rupee' ? 'nearest_rupee' : 'none',
    hsnSacEnabled: Boolean(tax.hsn_sac_enabled),
    defaultHsnSac: String(tax.default_hsn_sac || ''),
    invoiceType: gstRegistered || billing.invoiceType === 'gst' ? 'gst' : 'non_gst',
    paperSize:
      paper === 'thermal_58mm' || paper === 'a4' || paper === 'thermal_80mm'
        ? paper
        : 'thermal_80mm',
    invoicePrefix: String(billing.invoicePrefix || storePrefix || 'INV')
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, ''),
    invoiceNumberFormat:
      format === 'prefix_seq' || format === 'prefix_yyyymm_seq' || format === 'prefix_fy_seq'
        ? format
        : 'prefix_fy_seq',
    financialYear: fy === 'january_december' ? 'january_december' : 'april_march',
    nextInvoiceSequence:
      typeof billing.nextInvoiceSequence === 'number' && billing.nextInvoiceSequence >= 1
        ? Math.floor(billing.nextInvoiceSequence)
        : 1,
    invoiceTerms: String(billing.invoiceTerms || 'Goods once sold will not be taken back.'),
    showLogoOnReceipt: billing.showLogoOnReceipt !== false,
    showGstBreakdown: billing.showGstBreakdown !== false,
    showContactOnInvoice: billing.showContactOnInvoice !== false,
    showPaymentMethods: billing.showPaymentMethods !== false,
    showUpiQr: billing.showUpiQr !== false,
  };
};

export const TaxInvoiceSection: React.FC = () => {
  const { activeWorkspace, refreshWorkspaces } = useWorkspace();
  const activeStore = useActiveStoreProfile();

  const baseline = useMemo(
    () =>
      buildInitialForm(
        activeWorkspace?.settings,
        activeStore.name || activeWorkspace?.name || '',
        activeStore.state || activeWorkspace?.state || '',
        activeStore.gst_number || '',
        activeStore.invoice_prefix || 'INV'
      ),
    [
      activeWorkspace?.settings,
      activeWorkspace?.name,
      activeWorkspace?.state,
      activeStore.name,
      activeStore.state,
      activeStore.gst_number,
      activeStore.invoice_prefix,
    ]
  );

  const [form, setForm] = useState<TaxInvoiceFormState>(baseline);
  const [previewMode, setPreviewMode] = useState<'thermal' | 'a4'>('thermal');
  const [previewInterState, setPreviewInterState] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setForm(baseline);
  }, [baseline]);

  const stateCode = getGstStateCode(form.state);
  const gstinCheck = useMemo(
    () =>
      validateGstinFormat(form.gstin, {
        required: form.gstRegistered,
        expectedStateCode: form.gstRegistered && stateCode ? stateCode : undefined,
      }),
    [form.gstin, form.gstRegistered, stateCode]
  );

  const isPrefixValid = /^[A-Z0-9-]{1,10}$/.test(form.invoicePrefix.trim());
  const isFormValid = gstinCheck.valid && isPrefixValid;

  const modifiedCount = useMemo(() => {
    const keys = Object.keys(baseline) as Array<keyof TaxInvoiceFormState>;
    return keys.filter((k) => form[k] !== baseline[k]).length;
  }, [form, baseline]);

  const isDirty = modifiedCount > 0;

  const handleDiscard = useCallback(() => {
    setForm(baseline);
    setStatusMessage(null);
  }, [baseline]);

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (isSaving || !activeWorkspace?.store_id) return false;
    if (!isFormValid) {
      setStatusMessage({
        type: 'error',
        text: gstinCheck.error || 'Invoice prefix must be 1–10 letters/digits.',
      });
      return false;
    }

    setIsSaving(true);
    setStatusMessage(null);
    try {
      const existingTax = (activeWorkspace.settings?.tax_settings || {}) as Record<string, unknown>;
      const existingBilling = (activeWorkspace.settings?.billing_preferences || {}) as Record<
        string,
        unknown
      >;
      const existingRegional = (activeWorkspace.settings?.regional_settings || {}) as Record<
        string,
        unknown
      >;

      const settingsRes = await updateBusinessSettings(activeWorkspace.store_id, {
        taxSettings: {
          ...existingTax,
          gst_registered: form.gstRegistered,
          gstin: gstinCheck.normalized || null,
          registered_business_name: form.registeredBusinessName.trim() || null,
          state: form.state || null,
          state_code: stateCode || null,
          pricing_mode: form.pricingMode,
          default_gst_rate: form.defaultGstRate,
          tax_split_mode: 'auto_cgst_sgst_igst',
          tax_rounding: form.taxRounding,
          hsn_sac_enabled: form.hsnSacEnabled,
          default_hsn_sac: form.defaultHsnSac.trim() || null,
        },
        billingPreferences: {
          ...existingBilling,
          invoiceType: form.gstRegistered ? 'gst' : 'non_gst',
          paperSize: form.paperSize,
          invoicePrefix: form.invoicePrefix.trim(),
          invoiceNumberFormat: form.invoiceNumberFormat,
          financialYear: form.financialYear,
          // Preserve existing sequence; never reset issued numbers
          nextInvoiceSequence: existingBilling.nextInvoiceSequence ?? form.nextInvoiceSequence,
          invoiceTerms: form.invoiceTerms.trim(),
          showLogoOnReceipt: form.showLogoOnReceipt,
          showGstBreakdown: form.showGstBreakdown,
          showContactOnInvoice: form.showContactOnInvoice,
          showPaymentMethods: form.showPaymentMethods,
          showUpiQr: form.showUpiQr,
        },
        regionalSettings: {
          ...existingRegional,
          financialYear: form.financialYear,
        },
      });

      if (!settingsRes.success) {
        setStatusMessage({
          type: 'error',
          text: settingsRes.error || 'Could not save tax & invoice settings.',
        });
        return false;
      }

      // Mirror GSTIN & invoice prefix onto public.stores (used by existing receipts/PDFs)
      const brandRes = await updateMyStoreBranding({
        name: activeStore.name || activeWorkspace.name,
        email: activeStore.email,
        gst_number: gstinCheck.normalized,
        invoice_prefix: form.invoicePrefix.trim(),
      });

      await refreshWorkspaces(true);

      if (brandRes.error) {
        setStatusMessage({
          type: 'error',
          text: `Business tax settings saved, but receipt header mirror failed: ${brandRes.error}`,
        });
        return false;
      }

      setStatusMessage({
        type: 'success',
        text: 'Tax & invoice preferences saved. Historical invoices remain unchanged.',
      });
      void recordSettingsAuditEvent({
        storeId: activeWorkspace.store_id,
        action: 'settings.tax_invoice_updated',
        entityType: 'business_settings',
        entityId: activeWorkspace.store_id,
        metadata: {
          gstRegistered: form.gstRegistered,
          pricingMode: form.pricingMode,
          paperSize: form.paperSize,
          invoicePrefix: form.invoicePrefix,
        },
      });
      setTimeout(() => setStatusMessage(null), 4000);
      return true;
    } finally {
      setIsSaving(false);
    }
  }, [
    isSaving,
    activeWorkspace,
    activeStore.name,
    activeStore.email,
    form,
    isFormValid,
    gstinCheck,
    stateCode,
    refreshWorkspaces,
  ]);

  useRegisterDirtySection('tax-invoice', {
    label: 'Tax & Invoice',
    isDirty,
    modifiedCount,
    discard: handleDiscard,
    save: isFormValid ? handleSave : undefined,
  });

  const sampleBreakdown = useMemo(
    () =>
      calculateTaxBreakdown({
        amount: 450,
        gstRatePercent: form.defaultGstRate,
        pricingMode: form.pricingMode,
        isGstRegistered: form.gstRegistered,
        isInterState: previewInterState,
        rounding: form.taxRounding,
      }),
    [form.defaultGstRate, form.pricingMode, form.gstRegistered, previewInterState, form.taxRounding]
  );

  const sampleInvoiceNo = formatInvoiceNumber({
    prefix: form.invoicePrefix,
    financialYear: form.financialYear,
    format: form.invoiceNumberFormat,
    sequence: form.nextInvoiceSequence,
  });

  if (!activeWorkspace) return null;

  return (
    <div className="space-y-3">
      <SettingSection
        title="TAX & INVOICE CONFIGURATION"
        anchorId="settings-tax-invoice"
        indexLabel="Tax & Invoice"
      >
        <div className="p-4 space-y-5 bg-white dark:bg-[#131F1B]">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <Receipt className="w-4 h-4 mt-0.5 text-emerald-600 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-[#E7F0EC]">
                  GST, Tax Calculation &amp; Invoice Formatting
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#8FA69C]">
                  Stored in <code className="font-mono">business_settings</code> and mirrored safely to store branding. Historical invoices are never modified.
                </p>
              </div>
            </div>
            <SettingsScopeBadge scope="whole_store" />
          </div>

          <div
            role="note"
            className="rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/25 px-3 py-2 text-[11px] text-sky-900 dark:text-sky-200 leading-relaxed"
          >
            <strong>Honest billing note:</strong> Current POS receipts read your GSTIN, UPI ID, logo, footer &amp; invoice prefix directly. Extended tax breakdown, HSN/SAC &amp; rounding settings are saved now for the upcoming tax calculation engine and do not retroactively alter issued bills.
          </div>

          {/* Tax Configuration */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/60 dark:bg-[#0B1210]">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">GST Registered Business</p>
                <p className="text-[11px] text-slate-500 dark:text-[#8FA69C]">
                  Turn OFF for non-GST / composition or unregistered shops
                </p>
              </div>
              <ToggleSwitch
                checked={form.gstRegistered}
                onChange={() =>
                  setForm((f) => ({
                    ...f,
                    gstRegistered: !f.gstRegistered,
                    invoiceType: !f.gstRegistered ? 'gst' : 'non_gst',
                  }))
                }
                ariaLabel="GST Registered Business"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="tax-gstin" className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                  GSTIN {form.gstRegistered ? '*' : '(Optional)'}
                </label>
                <input
                  id="tax-gstin"
                  type="text"
                  maxLength={15}
                  value={form.gstin}
                  onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))}
                  placeholder="27ABCDE1234F1Z5"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-xs font-mono uppercase"
                />
                {!gstinCheck.valid ? (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1 font-medium">
                    {gstinCheck.error}
                  </p>
                ) : (
                  <p className="text-[10px] text-slate-400 dark:text-[#7E968C] mt-1">
                    {gstinCheck.disclaimer}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="tax-legal-name" className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                  Registered Business Name
                </label>
                <input
                  id="tax-legal-name"
                  type="text"
                  value={form.registeredBusinessName}
                  onChange={(e) => setForm((f) => ({ ...f, registeredBusinessName: e.target.value }))}
                  placeholder="Legal entity name"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-xs"
                />
              </div>

              <div>
                <label htmlFor="tax-state" className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                  Business State (GST Place of Supply)
                </label>
                <select
                  id="tax-state"
                  value={form.state}
                  onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-xs"
                >
                  <option value="">Select state</option>
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                  GST State Code (Auto)
                </label>
                <div className="h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-100/80 dark:bg-[#0B1210] text-xs font-mono flex items-center text-slate-700 dark:text-slate-300">
                  {stateCode || '—'}
                </div>
              </div>

              <div>
                <label htmlFor="tax-pricing-mode" className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                  Pricing Mode
                </label>
                <select
                  id="tax-pricing-mode"
                  value={form.pricingMode}
                  onChange={(e) => setForm((f) => ({ ...f, pricingMode: e.target.value as PricingMode }))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-xs"
                >
                  <option value="inclusive">Tax Inclusive (MRP includes GST)</option>
                  <option value="exclusive">Tax Exclusive (GST added on top)</option>
                </select>
              </div>

              <div>
                <label htmlFor="tax-default-rate" className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                  Default Preview GST Rate (%)
                </label>
                <select
                  id="tax-default-rate"
                  disabled={!form.gstRegistered}
                  value={form.defaultGstRate}
                  onChange={(e) => setForm((f) => ({ ...f, defaultGstRate: Number(e.target.value) }))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-xs disabled:opacity-50"
                >
                  {[0, 5, 12, 18, 28].map((rate) => (
                    <option key={rate} value={rate}>
                      {rate}% GST (CGST {rate / 2}% + SGST {rate / 2}% / IGST {rate}%)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="tax-rounding" className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                  Tax Rounding
                </label>
                <select
                  id="tax-rounding"
                  value={form.taxRounding}
                  onChange={(e) => setForm((f) => ({ ...f, taxRounding: e.target.value as TaxRoundingMode }))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-xs"
                >
                  <option value="none">Exact (2 decimals)</option>
                  <option value="nearest_rupee">Round total to nearest ₹1</option>
                </select>
              </div>

              <div>
                <label htmlFor="tax-hsn" className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                  Default HSN / SAC (Optional)
                </label>
                <input
                  id="tax-hsn"
                  type="text"
                  maxLength={12}
                  value={form.defaultHsnSac}
                  onChange={(e) => setForm((f) => ({ ...f, defaultHsnSac: e.target.value.replace(/[^0-9A-Za-z]/g, '') }))}
                  placeholder="e.g. 0401"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-xs font-mono"
                />
              </div>
            </div>
          </div>

          {/* Invoice Configuration */}
          <div className="pt-4 border-t border-slate-200 dark:border-[#24352F] space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-[#8FA69C] flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              Invoice Format &amp; Paper Size
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="inv-prefix" className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                  Invoice Prefix *
                </label>
                <input
                  id="inv-prefix"
                  type="text"
                  maxLength={10}
                  value={form.invoicePrefix}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      invoicePrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''),
                    }))
                  }
                  placeholder="INV"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-xs font-mono uppercase"
                />
                {!isPrefixValid && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                    Use 1–10 uppercase letters, digits or hyphens.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="inv-format" className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                  Numbering Format
                </label>
                <select
                  id="inv-format"
                  value={form.invoiceNumberFormat}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, invoiceNumberFormat: e.target.value as InvoiceNumberFormat }))
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-xs"
                >
                  <option value="prefix_fy_seq">PREFIX/FY/0001</option>
                  <option value="prefix_yyyymm_seq">PREFIX-YYYYMM-0001</option>
                  <option value="prefix_seq">PREFIX-0001</option>
                </select>
              </div>

              <div>
                <label htmlFor="inv-fy" className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                  Financial Year
                </label>
                <select
                  id="inv-fy"
                  value={form.financialYear}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      financialYear: e.target.value as 'april_march' | 'january_december',
                    }))
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-xs"
                >
                  <option value="april_march">April – March (India)</option>
                  <option value="january_december">January – December</option>
                </select>
              </div>

              <div>
                <label htmlFor="inv-paper" className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                  Default Paper Size
                </label>
                <select
                  id="inv-paper"
                  value={form.paperSize}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      paperSize: e.target.value as 'thermal_58mm' | 'thermal_80mm' | 'a4',
                    }))
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-xs"
                >
                  <option value="thermal_58mm">Thermal Receipt — 58 mm</option>
                  <option value="thermal_80mm">Thermal Receipt — 80 mm</option>
                  <option value="a4">Standard Sheet — A4</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="inv-terms" className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                  Invoice Terms &amp; Conditions
                </label>
                <input
                  id="inv-terms"
                  type="text"
                  maxLength={240}
                  value={form.invoiceTerms}
                  onChange={(e) => setForm((f) => ({ ...f, invoiceTerms: e.target.value }))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-xs"
                />
              </div>

              <div className="sm:col-span-2 text-[11px] text-slate-500 dark:text-[#8FA69C] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1210] border border-slate-200 dark:border-[#24352F]">
                Next sample sequence: <strong className="font-mono">{sampleInvoiceNo}</strong> (sequence resets are disabled here to protect issued invoices from duplicates).
              </div>
            </div>

            {/* Display Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(
                [
                  ['showLogoOnReceipt', 'Show shop logo'],
                  ['showGstBreakdown', 'Show GST breakdown'],
                  ['showContactOnInvoice', 'Show contact details'],
                  ['showPaymentMethods', 'Show payment modes'],
                  ['showUpiQr', 'Show UPI QR slot'],
                  ['hsnSacEnabled', 'Include HSN/SAC column'],
                ] as const
              ).map(([key, label]) => (
                <div
                  key={key}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F]"
                >
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200">{label}</span>
                  <ToggleSwitch
                    checked={Boolean(form[key])}
                    onChange={() => setForm((f) => ({ ...f, [key]: !f[key] }))}
                    ariaLabel={label}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Sample Invoice Preview */}
          <div className="pt-4 border-t border-slate-200 dark:border-[#24352F] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
                <Eye className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                <span>Sample Invoice Preview</span>
              </div>
              <div className="flex items-center gap-1.5">
                {form.gstRegistered && (
                  <button
                    type="button"
                    onClick={() => setPreviewInterState((v) => !v)}
                    className="h-7 px-2.5 rounded-lg border border-slate-300 dark:border-[#24352F] text-[10px] font-bold cursor-pointer"
                  >
                    {previewInterState ? 'IGST (Inter-state)' : 'CGST+SGST (Intra-state)'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewMode('thermal')}
                  className={`h-7 px-2.5 rounded-lg text-[10px] font-bold cursor-pointer ${
                    previewMode === 'thermal'
                      ? 'bg-emerald-600 text-white'
                      : 'border border-slate-300 dark:border-[#24352F] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Thermal
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('a4')}
                  className={`h-7 px-2.5 rounded-lg text-[10px] font-bold cursor-pointer ${
                    previewMode === 'a4'
                      ? 'bg-emerald-600 text-white'
                      : 'border border-slate-300 dark:border-[#24352F] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  A4
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const fmt: InvoicePaperFormat = previewMode === 'a4' ? 'a4' : form.paperSize === 'thermal_58mm' ? 'thermal_58mm' : 'thermal_80mm';
                    openInvoicePrintWindow(
                      {
                        invoiceNo: sampleInvoiceNo,
                        dateTimeLabel: 'Sample Date',
                        businessName: form.registeredBusinessName || activeStore.name || 'Your Business Name',
                        businessAddress: activeStore.address || '',
                        businessPhone: activeStore.phone || '+91 98XXXXXXXX',
                        businessState: form.state || 'Maharashtra',
                        businessStateCode: stateCode,
                        gstin: form.gstRegistered ? form.gstin : null,
                        fssai: activeStore.fssai_number,
                        logoUrl: form.showLogoOnReceipt ? activeStore.logo_url : null,
                        upiId: activeStore.upi_id,
                        footerNote: activeStore.bill_footer_note,
                        terms: form.invoiceTerms,
                        pricingMode: form.pricingMode,
                        roundingMode: form.taxRounding,
                        isGstInvoice: form.gstRegistered,
                        showLogo: form.showLogoOnReceipt,
                        showGstBreakdown: form.showGstBreakdown,
                        showContact: form.showContactOnInvoice,
                        showPaymentMethods: form.showPaymentMethods,
                        showUpiQr: form.showUpiQr,
                        showHsnSac: form.hsnSacEnabled,
                        items: [
                          {
                            name: 'Sample Product',
                            quantity: 2,
                            unit: 'pcs',
                            unitPrice: 225,
                            hsnSac: form.defaultHsnSac || null,
                            gstRate: form.defaultGstRate,
                            lineTotal: 450,
                          },
                        ],
                        subtotal: 450,
                        discount: 0,
                        taxableValue: sampleBreakdown.taxableValue,
                        cgstTotal: sampleBreakdown.cgst,
                        sgstTotal: sampleBreakdown.sgst,
                        igstTotal: sampleBreakdown.igst,
                        roundOff: sampleBreakdown.roundOff,
                        grandTotal: sampleBreakdown.grandTotal,
                        isSamplePreview: true,
                      },
                      fmt
                    );
                  }}
                  className="h-7 px-2.5 rounded-lg border border-emerald-500 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3 h-3" aria-hidden="true" />
                  <span>Print Preview</span>
                </button>
              </div>
            </div>

            <div
              className={`mx-auto rounded-xl border-2 border-dashed border-slate-300 dark:border-[#2A3F38] bg-white text-slate-900 p-4 space-y-2 shadow-xs ${
                previewMode === 'thermal' ? 'max-w-[18rem] text-[11px]' : 'w-full text-xs'
              }`}
            >
              <div className="text-center border-b border-slate-200 pb-2 space-y-0.5">
                <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-extrabold tracking-wide uppercase">
                  Sample Preview — Not a Tax Invoice
                </span>
                {form.showLogoOnReceipt && (
                  <p className="text-[10px] font-semibold text-slate-400">[Shop Logo]</p>
                )}
                <p className="font-extrabold text-sm">
                  {form.registeredBusinessName || activeStore.name || 'Your Business Name'}
                </p>
                {form.showContactOnInvoice && (
                  <p className="text-[10px] text-slate-600">
                    {activeStore.phone || '+91 98XXXXXXXX'} • {form.state || 'Maharashtra'}
                    {stateCode ? ` (${stateCode})` : ''}
                  </p>
                )}
                {form.gstRegistered && form.gstin && (
                  <p className="font-mono text-[10px] font-bold">GSTIN: {form.gstin}</p>
                )}
              </div>

              <div className="flex justify-between font-mono text-[10px] text-slate-600">
                <span>No: {sampleInvoiceNo}</span>
                <span>Sample Date</span>
              </div>

              <div className="border-y border-slate-200 py-1.5 space-y-1">
                <div className="flex justify-between font-bold">
                  <span>
                    Sample Product
                    {form.hsnSacEnabled && form.defaultHsnSac ? ` (HSN ${form.defaultHsnSac})` : ''}
                  </span>
                  <span className="font-mono">₹450.00</span>
                </div>
                <p className="text-[10px] text-slate-500">
                  Qty 2 × ₹225.00 ({form.pricingMode === 'inclusive' ? 'Tax incl.' : 'Tax excl.'})
                </p>
              </div>

              <div className="space-y-0.5 font-mono">
                <div className="flex justify-between text-slate-600">
                  <span>Taxable Value</span>
                  <span>₹{sampleBreakdown.taxableValue.toFixed(2)}</span>
                </div>
                {form.gstRegistered && form.showGstBreakdown && sampleBreakdown.totalTax > 0 && (
                  previewInterState ? (
                    <div className="flex justify-between text-slate-600">
                      <span>IGST ({form.defaultGstRate}%)</span>
                      <span>₹{sampleBreakdown.igst.toFixed(2)}</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between text-slate-600">
                        <span>CGST ({form.defaultGstRate / 2}%)</span>
                        <span>₹{sampleBreakdown.cgst.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>SGST ({form.defaultGstRate / 2}%)</span>
                        <span>₹{sampleBreakdown.sgst.toFixed(2)}</span>
                      </div>
                    </>
                  )
                )}
                {sampleBreakdown.roundOff !== 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Round Off</span>
                    <span>{sampleBreakdown.roundOff > 0 ? '+' : ''}₹{sampleBreakdown.roundOff.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between font-extrabold text-sm pt-1 border-t border-slate-200">
                  <span>Total</span>
                  <span>₹{sampleBreakdown.grandTotal.toFixed(2)}</span>
                </div>
              </div>

              <div className="pt-1 text-center space-y-1 text-[10px] text-slate-500">
                {form.showPaymentMethods && <p>Paid via: UPI / Cash</p>}
                {form.showUpiQr && activeStore.upi_id && (
                  <p className="font-mono text-[9px]">[UPI QR: {activeStore.upi_id}]</p>
                )}
                {form.invoiceTerms && <p className="italic">{form.invoiceTerms}</p>}
              </div>
            </div>
          </div>
        </div>
      </SettingSection>

      <StickySaveBar
        isDirty={isDirty}
        modifiedCount={modifiedCount}
        isSaving={isSaving}
        isValid={isFormValid}
        statusMessage={statusMessage}
        onSave={() => void handleSave()}
        onDiscard={handleDiscard}
        saveLabel="Save Tax & Invoice"
        sectionLabel="Tax & Invoice"
      />
    </div>
  );
};
