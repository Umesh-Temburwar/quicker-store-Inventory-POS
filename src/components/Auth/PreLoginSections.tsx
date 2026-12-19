import React from 'react';
import { ArrowUp } from 'lucide-react';
import { PLATFORM_BRANDING } from '../../config/branding';
import { QuickerStoreLogo } from '../Common/QuickerStoreLogo';

interface PreLoginSectionsProps {
  activeStoreName: string;
  activeStoreCode: string;
  onFocusLogin: () => void;
}

const CORE_MODULES = [
  {
    code: '01',
    title: 'Counter POS & Shop-Branded Billing',
    description:
      'Accept Cash, UPI QR, Udhar credit, or split tenders with a built-in gram/litre calculator and thermal or A4 PDF bills carrying your own shop name and logo.',
  },
  {
    code: '02',
    title: 'Camera & USB Barcode Scanning',
    description:
      'Look up stock, receive new supplier inward lots, or add items straight to customer bills using the phone camera or counter USB scanner.',
  },
  {
    code: '03',
    title: 'FEFO Batch & Expiry Tracking',
    description:
      'Tracks manufacturing and expiry dates per batch, deducting earliest-expiring stock first and highlighting near-expiry items before loss.',
  },
  {
    code: '04',
    title: 'Online Orders & Rider Dispatch',
    description:
      'Receive audible counter alerts for incoming orders, manage store Open/Closed status and ETA, pack items by batch, and assign delivery riders.',
  },
  {
    code: '05',
    title: 'Udhar Khata & Daily Expense Ledger',
    description:
      'Track customer credit balances with WhatsApp payment reminders alongside shop rent, electricity, fuel expenses, and net profit reports.',
  },
  {
    code: '06',
    title: 'Supplier PDF OCR & Tally XML Export',
    description:
      'Parse supplier invoices via PDF/OCR into stock entries, print barcode sticker sheets, and export TallyPrime XML or Excel valuation sheets.',
  },
] as const;

const COUNTER_PHOTOS = [
  {
    image: '/prelogin/hero-counter.jpg',
    caption: '01 / Counter POS',
    title: 'Fast Checkout & Custom Shop Invoices',
    detail:
      'Configure your shop name, logo, GSTIN, FSSAI license, and UPI ID in Settings so every printed receipt and PDF matches your brand.',
  },
  {
    image: '/prelogin/barcode-fefo.jpg',
    caption: '02 / Shelf & Batch Intake',
    title: 'Mobile Camera Barcode & Expiry Check',
    detail:
      'Verify stock quantities, batch numbers, and expiry dates directly in the aisle without going back to the billing desk.',
  },
  {
    image: '/prelogin/express-dispatch.jpg',
    caption: '03 / Express Online Dispatch',
    title: 'Packed & Ready for Rider Pickup',
    detail:
      'Track incoming e-commerce orders from acceptance and FEFO packing to rider handoff and live delivery route completion.',
  },
] as const;

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Stock Inward',
    detail: 'Enter supplier purchases or scan product barcodes with purchase price, selling rate, and batch expiry.',
  },
  {
    step: '02',
    title: 'POS Checkout',
    detail: 'Bill walk-in customers quickly with automatic FEFO deduction, cash/UPI split, and instant receipts.',
  },
  {
    step: '03',
    title: 'Online Fulfillment',
    detail: 'Pack incoming online store orders, assign available riders, and generate 58mm/80mm delivery slips.',
  },
  {
    step: '04',
    title: 'Daily Reconciliation',
    detail: 'Check daily cash vs UPI totals, recover pending Udhar balances, and export PDF or CSV audit sheets.',
  },
] as const;

const ACCESS_RULES = [
  {
    title: 'Dedicated Worker IDs',
    detail:
      'Shop Owners can generate custom Worker IDs (e.g. WRK-01) and usernames with individual passwords for cashiers and packers.',
  },
  {
    title: 'Module-Level Visibility',
    detail:
      'Workers only see the screens allowed for their job — Profit Reports, Cost Margins, and Shop Settings remain Owner-only.',
  },
  {
    title: 'Passcode & Fingerprint Lock',
    detail:
      'Active counter terminals are protected by an encrypted Master Passcode and WebAuthn biometric lock when idle.',
  },
  {
    title: 'Per-Store Data Isolation',
    detail:
      'Each registered store operates within its own isolated inventory, invoices, batches, and ledger rows in PostgreSQL.',
  },
] as const;

const CURRENT_YEAR = new Date().getFullYear();

export const PreLoginSections: React.FC<PreLoginSectionsProps> = ({
  activeStoreName,
  activeStoreCode,
  onFocusLogin,
}) => {
  return (
    <div className="bg-[#FAF9F6] dark:bg-[#101214] text-stone-900 dark:text-stone-100">
      {/* 1. MODULES SPECIFICATION TABLE-GRID */}
      <section id="features" className="scroll-mt-14 max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-8 border-b border-stone-200 dark:border-stone-800">
          <div className="space-y-1.5 max-w-xl">
            <p className="text-xs font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Modules Included
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900 dark:text-white">
              Practical tools built for daily counter work
            </h2>
          </div>
          <p className="text-sm text-stone-600 dark:text-stone-400 max-w-sm">
            Every workflow works seamlessly across desktop browsers, tablets, and Android counter devices.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 border-l border-b border-stone-200 dark:border-stone-800">
          {CORE_MODULES.map((mod) => (
            <div
              key={mod.code}
              className="p-6 border-r border-t border-stone-200 dark:border-stone-800 bg-white dark:bg-[#16191D] space-y-2.5"
            >
              <span className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400 block">
                {mod.code}
              </span>
              <h3 className="text-base font-bold text-stone-900 dark:text-white leading-snug">
                {mod.title}
              </h3>
              <p className="text-xs sm:text-[13px] text-stone-600 dark:text-stone-400 leading-relaxed">
                {mod.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 2. COUNTER PHOTOGRAPHY & SETUP TOUR */}
      <section
        id="showcase"
        className="scroll-mt-14 border-y border-stone-200 dark:border-stone-800 bg-[#F1EFEA] dark:bg-[#121519]"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-8">
          <div className="space-y-1.5 max-w-xl">
            <p className="text-xs font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              On the Counter
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900 dark:text-white">
              From shelf scanning to packed online dispatch
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {COUNTER_PHOTOS.map((item) => (
              <article
                key={item.caption}
                className="rounded-xl overflow-hidden border border-stone-300/80 dark:border-stone-800 bg-white dark:bg-[#16191D] flex flex-col"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-stone-200 dark:bg-stone-900">
                  <img
                    src={item.image}
                    alt={item.title}
                    loading="lazy"
                    className="w-full h-full object-cover object-center"
                  />
                </div>
                <div className="p-5 space-y-2 flex-1">
                  <span className="text-[11px] font-mono font-semibold text-stone-500 dark:text-stone-400 block">
                    {item.caption}
                  </span>
                  <h3 className="text-base font-bold text-stone-900 dark:text-white leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-xs sm:text-[13px] text-stone-600 dark:text-stone-400 leading-relaxed">
                    {item.detail}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 3. WORKFLOW & ACCESS CONTROL */}
      <section id="workflow" className="scroll-mt-14 max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-12">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Daily Sequence
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900 dark:text-white">
              How daily store operations run
            </h2>
          </div>

          <button
            type="button"
            onClick={onFocusLogin}
            className="self-start sm:self-auto h-10 px-4 rounded-lg bg-stone-900 hover:bg-stone-800 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <span>Go to Sign In</span>
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {WORKFLOW_STEPS.map((step) => (
            <div
              key={step.step}
              className="p-5 rounded-xl bg-white dark:bg-[#16191D] border border-stone-200 dark:border-stone-800 space-y-2"
            >
              <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                STEP {step.step}
              </span>
              <h3 className="text-sm font-bold text-stone-900 dark:text-white">
                {step.title}
              </h3>
              <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                {step.detail}
              </p>
            </div>
          ))}
        </div>

        {/* Access Control */}
        <div id="security" className="scroll-mt-14 pt-6 border-t border-stone-200 dark:border-stone-800 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 space-y-2">
            <p className="text-xs font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Permissions &amp; Security
            </p>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-stone-900 dark:text-white">
              Owner control with scoped worker logins
            </h2>
            <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
              Give staff fast counter access using dedicated Worker IDs without exposing profit statements, purchase costs, or store settings.
            </p>
          </div>

          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {ACCESS_RULES.map((rule) => (
              <div
                key={rule.title}
                className="p-4 rounded-xl bg-white dark:bg-[#16191D] border border-stone-200 dark:border-stone-800 space-y-1.5"
              >
                <h3 className="text-sm font-bold text-stone-900 dark:text-white">
                  {rule.title}
                </h3>
                <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                  {rule.detail}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. FOOTER */}
      <footer className="border-t border-stone-200 dark:border-stone-800 bg-[#F1EFEA] dark:bg-[#121519]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-stone-600 dark:text-stone-400">
          <div className="flex items-center gap-2.5 flex-wrap justify-center sm:justify-start">
            <QuickerStoreLogo size="sm" showWordmark={false} />
            <span className="font-semibold text-stone-900 dark:text-stone-100">
              {PLATFORM_BRANDING.appName}
            </span>
            <span>&bull;</span>
            <span>
              Active Store: <strong className="text-stone-800 dark:text-stone-200">{activeStoreName}</strong> ({activeStoreCode})
            </span>
          </div>

          <div className="flex items-center gap-4">
            <span>&copy; {CURRENT_YEAR} {PLATFORM_BRANDING.appName}</span>
            <button
              type="button"
              onClick={onFocusLogin}
              className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Back to top &uarr;
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
