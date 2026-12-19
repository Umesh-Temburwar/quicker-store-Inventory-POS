import React from 'react';
import {
  ArrowUp,
  BookOpen,
  CalendarClock,
  FileSpreadsheet,
  ReceiptIndianRupee,
  ScanBarcode,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { QuickerStoreLogo } from '../Common/QuickerStoreLogo';
import type { LoginCopy } from './loginTranslations';

interface PreLoginSectionsProps {
  copy: LoginCopy;
  onFocusLogin: () => void;
}

const MODULE_ICONS = [
  ReceiptIndianRupee,
  ScanBarcode,
  CalendarClock,
  Truck,
  BookOpen,
  FileSpreadsheet,
] as const;

const CURRENT_YEAR = new Date().getFullYear();

export const PreLoginSections: React.FC<PreLoginSectionsProps> = ({
  copy,
  onFocusLogin,
}) => {
  return (
    <div className="bg-[#FAF9F6] dark:bg-[#0D1110] text-stone-900 dark:text-stone-100">
      {/* 1. CORE MODULES GRID */}
      <section id="features" className="scroll-mt-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-18">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-8 border-b border-stone-200 dark:border-emerald-950/70">
          <div className="space-y-2 max-w-xl">
            <span className="inline-block text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              {copy.modulesEyebrow}
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-stone-900 dark:text-white">
              {copy.modulesHeading}
            </h2>
          </div>
          <p className="text-sm text-stone-600 dark:text-stone-400 max-w-md">
            {copy.modulesSubtitle}
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {copy.modules.map((mod, idx) => {
            const Icon = MODULE_ICONS[idx % MODULE_ICONS.length];
            return (
              <div
                key={mod.code}
                className="group p-6 rounded-2xl border border-stone-200/90 dark:border-emerald-950/70 bg-white dark:bg-[#131917] hover:border-emerald-500/60 dark:hover:border-emerald-700 transition-colors shadow-2xs space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200/80 dark:border-emerald-800/60 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-mono font-bold text-stone-400 dark:text-stone-500">
                    {mod.code}
                  </span>
                </div>
                <h3 className="text-base font-bold text-stone-900 dark:text-white leading-snug">
                  {mod.title}
                </h3>
                <p className="text-xs sm:text-[13px] text-stone-600 dark:text-stone-400 leading-relaxed">
                  {mod.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. COUNTER PHOTOGRAPHY & SETUP TOUR */}
      <section
        id="showcase"
        className="scroll-mt-16 border-y border-stone-200 dark:border-emerald-950/60 bg-[#F2F1EC] dark:bg-[#101513]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-18 space-y-8">
          <div className="space-y-2 max-w-2xl">
            <span className="inline-block text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              {copy.photosEyebrow}
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-stone-900 dark:text-white">
              {copy.photosHeading}
            </h2>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              {copy.photosSubtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {copy.photos.map((item) => (
              <article
                key={item.caption}
                className="rounded-2xl overflow-hidden border border-stone-200 dark:border-emerald-950/70 bg-white dark:bg-[#131917] shadow-2xs flex flex-col"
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
                  <span className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400 block">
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
      <section id="workflow" className="scroll-mt-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-18 space-y-14">
        <div className="space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2">
              <span className="inline-block text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                {copy.workflowEyebrow}
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-stone-900 dark:text-white">
                {copy.workflowHeading}
              </h2>
            </div>

            <button
              type="button"
              onClick={onFocusLogin}
              className="self-start sm:self-auto h-10 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-2 transition-colors shadow-xs cursor-pointer"
            >
              <span>{copy.goToSignInBtn}</span>
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {copy.workflowSteps.map((step) => (
              <div
                key={step.step}
                className="p-5 rounded-2xl bg-white dark:bg-[#131917] border border-stone-200 dark:border-emerald-950/70 space-y-2.5 shadow-2xs"
              >
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/70 text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-800/60">
                  {copy.stepLabel} {step.step}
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
        </div>

        {/* Access Control */}
        <div
          id="security"
          className="scroll-mt-16 pt-10 border-t border-stone-200 dark:border-emerald-950/70 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
        >
          <div className="lg:col-span-4 space-y-3">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="w-4 h-4" />
              <span>{copy.securityEyebrow}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-stone-900 dark:text-white">
              {copy.securityHeading}
            </h2>
            <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
              {copy.securitySubtitle}
            </p>
          </div>

          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {copy.securityRules.map((rule) => (
              <div
                key={rule.title}
                className="p-5 rounded-2xl bg-white dark:bg-[#131917] border border-stone-200 dark:border-emerald-950/70 space-y-1.5 shadow-2xs"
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
      <footer className="border-t border-stone-200 dark:border-emerald-950/60 bg-[#F2F1EC] dark:bg-[#101513]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-stone-600 dark:text-stone-400">
          <div className="flex items-center gap-2.5 flex-wrap justify-center sm:justify-start">
            <QuickerStoreLogo size="sm" showWordmark={false} />
            <span className="font-bold text-stone-900 dark:text-stone-100">
              {copy.footerPlatformTag}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <span>
              &copy; {CURRENT_YEAR} Quicker. {copy.footerRights}
            </span>
            <button
              type="button"
              onClick={onFocusLogin}
              className="font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              {copy.backToTop} &uarr;
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
