import React from 'react';
import {
  Barcode,
  ShieldAlert,
  ReceiptIndianRupee,
  ShoppingBag,
  BookOpen,
  FileSpreadsheet,
  Lock,
  Users,
  Fingerprint,
  ArrowUp,
  CheckCircle2,
  Layers,
  Truck,
  TrendingUp
} from 'lucide-react';
import { PLATFORM_BRANDING } from '../../config/branding';
import { QuickerStoreLogo } from '../Common/QuickerStoreLogo';

interface PreLoginSectionsProps {
  activeStoreName: string;
  activeStoreCode: string;
  onFocusLogin: () => void;
}

const CORE_MODULES = [
  {
    icon: ReceiptIndianRupee,
    title: '2-Second Counter POS',
    description:
      'Cash, Online UPI, Udhar credit, and split payments with a built-in gram/litre calculator and instant PDF cash memos.',
    accent: 'emerald',
  },
  {
    icon: Barcode,
    title: 'Camera & USB Barcode Scan',
    description:
      'Scan barcodes with instant audio beep feedback to bill customers or stock in batches with zero manual typing.',
    accent: 'teal',
  },
  {
    icon: ShieldAlert,
    title: 'FEFO Batch & Expiry Control',
    description:
      'Automatically deducts earliest-expiring stock lots first and flags expired or near-expiry batches before spoilage.',
    accent: 'amber',
  },
  {
    icon: ShoppingBag,
    title: 'Quick-Commerce Orders & Dispatch',
    description:
      'Live order speaker alarm, Store Open/Close control, FEFO picking, rider assignment, and GPS route maps.',
    accent: 'sky',
  },
  {
    icon: BookOpen,
    title: 'Udhar Khata & Profit Analytics',
    description:
      'Customer credit ledger with 1-tap WhatsApp payment reminders, daily expenses, and exportable P&L statements.',
    accent: 'purple',
  },
  {
    icon: FileSpreadsheet,
    title: 'Supplier PDF, Tally & Labels',
    description:
      'Import supplier bills via OCR/PDF, generate TallyPrime purchase XML, and print A4 or thermal barcode stickers.',
    accent: 'indigo',
  },
] as const;

const WORKFLOW_STEPS = [
  {
    step: '01',
    icon: Layers,
    title: 'Scan & Stock In',
    detail: 'Receive supplier batches with purchase rate, MRP, and expiry dates into live store inventory.',
  },
  {
    step: '02',
    icon: ReceiptIndianRupee,
    title: 'Bill at Counter',
    detail: 'Ring up walk-in orders in seconds with automatic FEFO batch deduction and digital receipts.',
  },
  {
    step: '03',
    icon: Truck,
    title: 'Fulfill Online Orders',
    detail: 'Respond to live order alarms, pack items, assign riders, and track delivery status in real time.',
  },
  {
    step: '04',
    icon: TrendingUp,
    title: 'Reconcile Profit & Credit',
    detail: 'Review daily Cash/UPI inflow, recover Udhar balances via WhatsApp, and export PDF/Excel reports.',
  },
] as const;

const SECURITY_PILLARS = [
  {
    icon: Users,
    title: 'Owner-Managed Worker IDs',
    detail:
      'Issue custom Worker IDs (e.g. WRK-01) and usernames with per-module permissions for Cashiers, Packers, and Inventory Staff.',
  },
  {
    icon: Lock,
    title: 'Strict Role & Route Isolation',
    detail:
      'Workers only see modules enabled for their role — Owner financial reports, cost margins, and Settings stay hidden.',
  },
  {
    icon: Fingerprint,
    title: 'Counter Security Gate',
    detail:
      'SHA-256 Master Passcode and WebAuthn fingerprint lock protect active counter sessions with inactivity auto-lock.',
  },
  {
    icon: CheckCircle2,
    title: 'Supabase Cloud & RLS Sync',
    detail:
      'PostgreSQL Row-Level Security and Realtime synchronization keep stock, batches, and orders consistent across terminals.',
  },
] as const;

const CURRENT_YEAR = new Date().getFullYear();

export const PreLoginSections: React.FC<PreLoginSectionsProps> = ({
  activeStoreName,
  activeStoreCode,
  onFocusLogin,
}) => {
  return (
    <div className="border-t border-slate-200/80 dark:border-[#1E2E28] bg-white dark:bg-[#0D1613] transition-colors">
      {/* 1. CORE MODULES SHOWCASE */}
      <section id="features" className="scroll-mt-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
        <div className="max-w-2xl space-y-2 mb-8 sm:mb-10">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/50 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
            Store Partner Capabilities
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Everything needed to run counter POS, stock &amp; online dispatch
          </h2>
          <p className="text-sm text-slate-600 dark:text-[#9CB2A8] leading-relaxed">
            Built for high-speed retail counters with strict batch expiry control, offline-resilient workflows, and instant cloud sync.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {CORE_MODULES.map((mod) => {
            const Icon = mod.icon;
            return (
              <div
                key={mod.title}
                className="rounded-2xl p-5 bg-slate-50/80 dark:bg-[#131F1B] border border-slate-200/80 dark:border-[#22332D] hover:border-emerald-500/40 transition-colors flex flex-col gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-100/90 dark:bg-emerald-950/70 border border-emerald-200/70 dark:border-emerald-800/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                    {mod.title}
                  </h3>
                  <p className="text-xs sm:text-[13px] text-slate-600 dark:text-[#9CB2A8] leading-relaxed">
                    {mod.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. COUNTER-TO-CLOUD WORKFLOW */}
      <section
        id="workflow"
        className="scroll-mt-16 border-y border-slate-200/80 dark:border-[#1E2E28] bg-slate-50/70 dark:bg-[#0B1210]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 sm:mb-10">
            <div className="max-w-xl space-y-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-200/70 dark:bg-[#16241F] text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-emerald-300">
                Daily Operations Flow
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                From barcode intake to live delivery &amp; profit reports
              </h2>
            </div>

            <button
              type="button"
              onClick={onFocusLogin}
              className="self-start sm:self-auto h-11 px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-2 transition active:scale-95 cursor-pointer shadow-sm"
            >
              <span>Sign In to Counter</span>
              <ArrowUp className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {WORKFLOW_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="rounded-2xl p-5 bg-white dark:bg-[#131F1B] border border-slate-200/80 dark:border-[#22332D] space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-extrabold text-emerald-700 dark:text-emerald-400 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/40">
                      STEP {item.step}
                    </span>
                    <Icon className="w-4 h-4 text-slate-400 dark:text-[#7E968C]" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-[#9CB2A8] leading-relaxed">
                    {item.detail}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. SECURITY, RBAC & QUICKER ECOSYSTEM */}
      <section id="security" className="scroll-mt-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 space-y-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/50 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
              Security &amp; Team Access
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Protected counter access for Owners &amp; Store Workers
            </h2>
            <p className="text-sm text-slate-600 dark:text-[#9CB2A8] leading-relaxed">
              Owners retain full store administration, profit analytics, and worker management, while workers sign in using dedicated Worker IDs or usernames scoped strictly to their assigned tasks.
            </p>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {SECURITY_PILLARS.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <div
                  key={pillar.title}
                  className="rounded-2xl p-4 sm:p-5 bg-slate-50/80 dark:bg-[#131F1B] border border-slate-200/80 dark:border-[#22332D] space-y-2"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-emerald-100/90 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {pillar.title}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-[#9CB2A8] leading-relaxed">
                    {pillar.detail}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Ecosystem Bar */}
        <div className="rounded-2xl p-5 sm:p-6 bg-slate-900 dark:bg-[#131F1B] text-white border border-slate-800 dark:border-[#24352F] flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              {PLATFORM_BRANDING.ecosystemName} Ecosystem &bull; {PLATFORM_BRANDING.tagline}
            </p>
            <h3 className="text-base sm:text-lg font-bold">
              Connected across Customer Storefront, Counter POS, Rider Dispatch &amp; Central Control
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { name: PLATFORM_BRANDING.apps.customer.name, role: 'Customer App', active: false },
                { name: PLATFORM_BRANDING.apps.store.name, role: 'Store Partner', active: true },
                { name: PLATFORM_BRANDING.apps.partner.name, role: 'Delivery Rider', active: false },
                { name: PLATFORM_BRANDING.apps.control.name, role: 'Super Admin', active: false },
              ] as const
            ).map((app) => (
              <span
                key={app.name}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                  app.active
                    ? 'bg-emerald-600/20 border-emerald-400/50 text-emerald-300'
                    : 'bg-white/5 border-white/10 text-slate-300'
                }`}
              >
                {app.name} <span className="opacity-70 font-normal">&bull; {app.role}</span>
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* 4. FOOTER */}
      <footer className="border-t border-slate-200/80 dark:border-[#1E2E28] bg-slate-50 dark:bg-[#0B1210]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-[#8FA69C]">
          <div className="flex items-center gap-2.5">
            <QuickerStoreLogo size="sm" showWordmark={false} />
            <span className="font-bold text-slate-800 dark:text-slate-200">
              {PLATFORM_BRANDING.appName}
            </span>
            <span>&bull;</span>
            <span>
              Active Store: <strong className="text-slate-700 dark:text-slate-300">{activeStoreName}</strong> ({activeStoreCode})
            </span>
          </div>

          <div className="flex items-center gap-4">
            <span>&copy; {CURRENT_YEAR} {PLATFORM_BRANDING.appName}</span>
            <button
              type="button"
              onClick={onFocusLogin}
              className="text-emerald-700 dark:text-emerald-400 font-bold hover:underline cursor-pointer"
            >
              Back to Sign In &uarr;
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
