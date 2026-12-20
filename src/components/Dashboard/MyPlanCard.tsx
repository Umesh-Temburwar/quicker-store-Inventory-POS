import React from 'react';
import { ArrowUpRight, CalendarClock, Package, Sparkles, Zap } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { getEffectiveUserAccess } from '../../lib/permissions';
import {
  formatPlanPrice,
  getBillingCycleLabel,
  getPlanById,
  getPlanCycleTotal,
  type SubscriptionStatus,
} from '../../config/subscriptionPlans';

const STATUS_META: Record<SubscriptionStatus, { label: string; className: string }> = {
  active: { label: 'Active', className: 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300' },
  pending_payment: { label: 'Payment pending', className: 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300' },
  past_due: { label: 'Past due', className: 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300' },
  cancelled: { label: 'Cancelled', className: 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300' },
  expired: { label: 'Expired', className: 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300' },
  trialing: { label: 'Trial', className: 'bg-teal-100 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300' },
};

const formatDate = (value: string | null): string => {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '—';
  }
};

/**
 * Dashboard → My Plan (owner-only).
 *
 * Compact status card for the shop's Quiker SaaS subscription. Shows the
 * current plan, its usage against the plan limit, included capabilities and a
 * single CTA that routes to Settings → Billing & Subscription for
 * upgrade / downgrade / renew / cancel.
 */
export const MyPlanCard: React.FC = () => {
  const { role, workerProfile } = useAuth();
  const { setActiveView, products, totalCatalogCount } = useStore();
  const { subscription, entitlements, isLoading } = useSubscription();

  const userAccess = getEffectiveUserAccess(role, workerProfile);
  if (!userAccess.hasOwnerUiAccess) return null;

  const planId = subscription?.planId ?? 'free';
  const plan = getPlanById(planId);
  const cycle = subscription?.billingCycle ?? 'monthly';
  const status: SubscriptionStatus = subscription?.status ?? 'active';
  const statusMeta = STATUS_META[status];
  const isFree = planId === 'free';

  const productLimit = entitlements.productLimit;
  const productCount = totalCatalogCount ?? products.length;
  const usagePct =
    productLimit && productLimit > 0 ? Math.min(100, Math.round((productCount / productLimit) * 100)) : 0;

  const cycleTotal = plan ? getPlanCycleTotal(plan, cycle) : 0;
  const priceLabel = isFree ? 'Free' : `${formatPlanPrice(cycleTotal)} / ${getBillingCycleLabel(cycle).toLowerCase()}`;

  const capabilities: { label: string; enabled: boolean }[] = [
    { label: 'Worker IDs', enabled: entitlements.allowsWorkerIds },
    { label: 'FEFO expiry alerts', enabled: entitlements.allowsFefoAlerts },
    { label: 'Online orders', enabled: entitlements.allowsOnlineOrders },
    { label: 'Supplier import', enabled: entitlements.allowsSupplierImport },
  ];

  return (
    <section className="rounded-2xl border border-slate-200/90 dark:border-[#24352F] bg-white dark:bg-[#131F1B] p-3.5 sm:p-4 space-y-3">
      {/* Header: plan identity + status */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-[#6B847A]">
              My Plan
            </p>
            <p className="text-sm font-black text-slate-900 dark:text-white truncate">
              {plan?.name ?? 'Starter Free'}
            </p>
          </div>
        </div>
        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${statusMeta.className}`}>
          {isLoading && !subscription ? 'Loading…' : statusMeta.label}
        </span>
      </div>

      {/* Price + renewal */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-[#8FA69C]">
        <span className="font-bold text-slate-700 dark:text-[#E7F0EC] tabular-nums">{priceLabel}</span>
        {!isFree && (
          <span className="inline-flex items-center gap-1">
            <CalendarClock className="w-3.5 h-3.5" />
            Renews {formatDate(subscription?.currentPeriodEnd ?? null)}
          </span>
        )}
      </div>

      {/* Usage vs plan limit */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-[#8FA69C]">
          <span className="inline-flex items-center gap-1.5">
            <Package className="w-3.5 h-3.5" />
            Products used
          </span>
          <span className="tabular-nums">
            {productCount}
            {productLimit ? ` / ${productLimit}` : ' · Unlimited'}
          </span>
        </div>
        {productLimit ? (
          <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-[#1A2A25] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${usagePct >= 90 ? 'bg-rose-500' : 'bg-emerald-500'}`}
              style={{ width: `${usagePct}%` }}
            />
          </div>
        ) : null}
      </div>

      {/* Included capabilities */}
      <div className="flex flex-wrap gap-1.5">
        {capabilities.map((cap) => (
          <span
            key={cap.label}
            className={`px-2 py-1 rounded-lg text-[11px] font-semibold border ${
              cap.enabled
                ? 'border-emerald-200/80 dark:border-emerald-800/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                : 'border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0F1A17] text-slate-400 dark:text-[#6B847A] line-through'
            }`}
          >
            {cap.label}
          </span>
        ))}
      </div>

      {/* CTA → Settings → Billing & Subscription */}
      <button
        type="button"
        onClick={() => setActiveView('settings')}
        className={`w-full h-10 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-bold transition active:scale-[0.99] cursor-pointer ${
          isFree
            ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
            : 'border border-slate-200 dark:border-[#24352F] text-slate-700 dark:text-[#E7F0EC] hover:border-emerald-400'
        }`}
      >
        <Zap className="w-3.5 h-3.5" />
        <span>{isFree ? 'Upgrade plan' : 'Manage plan'}</span>
        <ArrowUpRight className="w-3.5 h-3.5" />
      </button>
    </section>
  );
};

export default MyPlanCard;
