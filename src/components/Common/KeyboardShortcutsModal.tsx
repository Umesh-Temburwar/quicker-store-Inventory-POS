import React from 'react';
import { X, Keyboard, HelpCircle, Headset, ScanBarcode, ReceiptText, ShieldCheck } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onOpenSupport?: () => void;
}

export const KeyboardShortcutsModal: React.FC<Props> = ({ isOpen, onClose, onOpenSupport }) => {
  if (!isOpen) return null;

  const shortcuts = [
    { key: 'F1', label: 'Help & Keyboard Shortcuts Guide', view: 'Global' },
    { key: 'F2', label: 'Open Billing Counter (POS)', view: 'POS' },
    { key: 'F3', label: 'Add New Product / Stock', view: 'Inventory' },
    { key: 'F4', label: 'Udhar Khata (Credit Ledger)', view: 'Khata' },
    { key: 'Shake', label: 'Global Shake to Open Billing Barcode Scanner', view: 'Global' },
    { key: 'Esc', label: 'Close Active Modal / Drawer', view: 'Global' },
    { key: 'Tab', label: 'Next Input Field Focus', view: 'Form' },
    { key: 'Enter', label: 'Confirm & Submit Bill', view: 'POS' },
  ];

  const quickTips = [
    {
      icon: ReceiptText,
      title: 'Fast POS Billing & Receipts',
      desc: 'Add products via search or barcode scanner, pick Cash/UPI/Udhar split, and print 58mm/80mm or A4 shop-branded PDF.',
    },
    {
      icon: ScanBarcode,
      title: 'FEFO Batch & Expiry Protection',
      desc: 'Batches expiring soonest are automatically prioritized first on checkout so dairy stock stays fresh.',
    },
    {
      icon: ShieldCheck,
      title: 'Security Lock & Worker Access',
      desc: 'Press Lock/Passcode or manage custom Worker IDs in Settings so staff only access permitted counter modules.',
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Help and Shortcuts Guide"
      className="fixed inset-0 z-[9999] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-[#24352F]">
          <div className="flex items-center gap-2.5 text-slate-800 dark:text-slate-100 font-black text-base">
            <div className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-400">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div>
              <h3>App Help &amp; Quick Guide</h3>
              <p className="text-xs text-slate-400 font-normal">
                Counter workflows, keyboard shortcuts &amp; scanner tips
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help modal"
            className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-[#1A2A25] text-slate-400 hover:text-slate-600 dark:hover:text-white transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick Help Tips */}
        <div className="space-y-2">
          {quickTips.map((tip) => {
            const TipIcon = tip.icon;
            return (
              <div
                key={tip.title}
                className="p-3 rounded-xl bg-slate-50 dark:bg-[#0F1A17] border border-slate-100 dark:border-[#24352F] flex items-start gap-2.5"
              >
                <TipIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                    {tip.title}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-[#8FA69C] leading-relaxed mt-0.5">
                    {tip.desc}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Keyboard Shortcuts */}
        <div>
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-[#8FA69C] mb-1.5">
            <Keyboard className="w-3.5 h-3.5" />
            <span>Keyboard Shortcuts</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#24352F] max-h-56 overflow-y-auto pr-1">
            {shortcuts.map((sc) => (
              <div key={sc.key} className="py-2 flex items-center justify-between text-xs sm:text-sm">
                <div className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-2">
                  <span>{sc.label}</span>
                  <span className="text-[10px] text-slate-400 font-normal px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#1A2A25]">
                    {sc.view}
                  </span>
                </div>
                <kbd className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#1E302B] text-slate-800 dark:text-emerald-300 font-mono font-black text-xs border border-slate-300 dark:border-emerald-600/30 shadow-2xs shrink-0">
                  {sc.key}
                </kbd>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row gap-2">
          {onOpenSupport && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSupport();
              }}
              className="flex-1 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-[#24352F] hover:bg-slate-50 dark:hover:bg-[#1A2A25] text-slate-700 dark:text-slate-200 font-bold text-xs inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Headset className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Contact Support</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 text-white font-bold text-xs transition cursor-pointer"
          >
            Got it (Close)
          </button>
        </div>
      </div>
    </div>
  );
};
