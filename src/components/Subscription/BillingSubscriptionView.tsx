import React from 'react';
import { BadgeIndianRupee } from 'lucide-react';
import { BillingSubscriptionSection } from '../Settings/BillingSubscriptionSection';

/**
 * Full-page Billing & Subscription view.
 *
 * Reached from the sidebar "ACCOUNTS & REPORTS" group (Owner only). Reuses the
 * same section component that used to live inside Settings, so plan snapshot,
 * plan switcher and invoice history stay in one place.
 */
export const BillingSubscriptionView: React.FC = () => {
  return (
    <div className="-mx-2.5 -mt-2.5 sm:-mx-6 sm:-mt-6 min-h-full bg-slate-50 dark:bg-[#0B1210]">
      {/* Sticky Page Header Bar */}
      <div className="sticky top-0 z-20 bg-white/95 dark:bg-[#131F1B]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-[#24352F]">
        <div className="max-w-5xl mx-auto px-4 py-2.5 flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <BadgeIndianRupee className="w-4 h-4" />
          </div>
          <h1 className="text-base font-bold text-slate-900 dark:text-[#E7F0EC] tracking-tight truncate">
            Billing &amp; Subscription
          </h1>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 pt-4 pb-[calc(7rem+env(safe-area-inset-bottom))] lg:pb-10">
        <BillingSubscriptionSection />
      </div>
    </div>
  );
};

export default BillingSubscriptionView;
