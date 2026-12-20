import React, { useCallback, useEffect, useState } from 'react';
import {
  BadgeIndianRupee,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  FileText,
  Loader2,
  Package,
  Repeat,
  Sparkles,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { SettingRow, SettingSection } from './SettingsPrimitives';
import { QLoader } from '../brand/QLoader';
import {
  PRICING_PLANS,
  formatPlanPrice,
  getBillingCycleLabel,
  getPlanById,
  getPlanCycleTotal,
  type BillingCycle,
  type SubscriptionPlanId,
} from '../../config/subscriptionPlans';
import type { SubscriptionStatus } from '../../config/subscriptionPlans';
import {
  fetchSubscriptionPayments,
  type SubscriptionInvoice,
} from '../../services/subscriptionService';

const STATUS_META: Record<
  SubscriptionStatus,
  { label: string; className: string }
> = {
  active: {
    label: 'Active',
    className: 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300',
  },
  pending_payment: {
    label: 'Pending payment',
    className: 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300',
  },
  past_due: {
    label: 'Past due',
    className: 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300',
  },
  expired: {
    label: 'Expired',
    className: 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300',
  },
  trialing: {
    label: 'Trial',
    className: 'bg-teal-100 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300',
  },
};

const PAYMENT_STATUS_META: Record<
  SubscriptionInvoice['status'],
  { label: string; className: string }
> = {
  verified: {
    label: 'Paid',
    className: 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300',
  },
  created: {
    label: 'Pending',
    className: 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300',
  },
  failed: {
    label: 'Failed',
    className: 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300',
  },
};

const formatDate = (value: string | null): string => {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
};

/**
 * Billing & Subscription (owner-only page).
 *
 * Lets EXISTING shop owners upgrade, downgrade, renew or cancel a plan without
 * re-registering their shop. Workers never see this section (owner-only).
 */
export const BillingSubscriptionSection: React.FC = () => {
  const { role, workerProfile, user } = useAuth();
  const { products, totalCatalogCount } = useStore();
  const {
    subscription,
    entitlements,
    pendingPayment,
    choosePlan,
    cancelCurrentSubscription,
    switchToFreePlan,
    isLoading,
    error,
  } = useSubscription();

  const isOwner = workerProfile ? workerProfile.isStoreOwner : role === 'Owner';

  const currentPlanId: SubscriptionPlanId = subscription?.planId ?? 'free';
  const currentCycle: BillingCycle = subscription?.billingCycle ?? 'monthly';
  const status: SubscriptionStatus = subscription?.status ?? 'active';
  const statusMeta = STATUS_META[status];

  // Subscription snapshot (merged from the former "My Subscription" option)
  const isFreePlan = currentPlanId === 'free';
  const currentPlan = getPlanById(currentPlanId);
  const currentCycleTotal = currentPlan ? getPlanCycleTotal(currentPlan, currentCycle) : 0;
  const priceLabel = isFreePlan
    ? 'Free plan'
    : `${formatPlanPrice(currentCycleTotal)} / ${getBillingCycleLabel(currentCycle).toLowerCase()}`;
  const productLimit = entitlements.productLimit;
  const productCount = totalCatalogCount ?? products.length;
  const usagePct =
    productLimit && productLimit > 0 ? Math.min(100, Math.round((productCount / productLimit) * 100)) : 0;
  const capabilities: { label: string; enabled: boolean }[] = [
    { label: 'Worker IDs', enabled: entitlements.allowsWorkerIds },
    { label: 'FEFO expiry alerts', enabled: entitlements.allowsFefoAlerts },
    { label: 'Online orders', enabled: entitlements.allowsOnlineOrders },
    { label: 'Supplier import', enabled: entitlements.allowsSupplierImport },
  ];

  const [selectedCycle, setSelectedCycle] = useState<BillingCycle>(currentCycle);
  const [busyPlanId, setBusyPlanId] = useState<SubscriptionPlanId | null>(null);
  const [invoices, setInvoices] = useState<SubscriptionInvoice[]>([]);
  const [isLoadingInvoices, setIsLoadingInvoices] = useState(false);

  const identity = { storeId: workerProfile?.storeId ?? null, userId: user?.id ?? null };

  const loadInvoices = useCallback(async () => {
    setIsLoadingInvoices(true);
    try {
      setInvoices(await fetchSubscriptionPayments(identity, 24));
    } finally {
      setIsLoadingInvoices(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workerProfile?.storeId, user?.id]);

  useEffect(() => {
    if (!isOwner) return;
    void loadInvoices();
  }, [isOwner, loadInvoices]);

  if (!isOwner) return null;

  const handleSelectPlan = async (planId: SubscriptionPlanId) => {
    if (planId === currentPlanId && status === 'active') return;
    setBusyPlanId(planId);
    try {
      await choosePlan(planId, planId === 'free' ? 'monthly' : selectedCycle);
    } finally {
      setBusyPlanId(null);
    }
  };

  return (
    <SettingSection title="BILLING & SUBSCRIPTION">
      {/* Current subscription summary */}
      <SettingRow
        icon={<BadgeIndianRupee className="w-5 h-5" />}
        tone="emerald"
        title={getPlanById(currentPlanId)?.name ?? 'Starter Free'}
        subtitle={
          currentPlanId === 'free'
            ? 'No payment required · worker accounts are covered'
            : `${getBillingCycleLabel(currentCycle)} plan · renews ${formatDate(subscription?.currentPeriodEnd ?? null)}`
        }
        rightContent={
          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${statusMeta.className}`}>
            {statusMeta.label}
          </span>
        }
      />

      {/* Plan usage snapshot (merged from the former "My Subscription" option) */}
      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-[#8FA69C]">
          <span className="font-bold text-slate-700 dark:text-[#E7F0EC] tabular-nums">{priceLabel}</span>
          {!isFreePlan && (
            <span className="inline-flex items-center gap-1">
              <CalendarClock className="w-3.5 h-3.5" />
              Renews {formatDate(subscription?.currentPeriodEnd ?? null)}
            </span>
          )}
        </div>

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
      </div>

      {/* Worker inheritance notice */}
      <SettingRow
        icon={<Users className="w-5 h-5" />}
        tone="teal"
        title="Worker accounts are always covered"
        subtitle="Workers never purchase a plan — they inherit this subscription and their assigned module permissions."
      />

      {/* Plan switcher */}
      <div className="p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="text-sm font-bold text-slate-900 dark:text-[#E7F0EC]">
            Change plan
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-full border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0F1A17]">
            {(['monthly', 'yearly'] as BillingCycle[]).map((cycle) => (
              <button
                key={cycle}
                type="button"
                onClick={() => setSelectedCycle(cycle)}
                className={`h-8 px-3 rounded-full text-xs font-bold transition cursor-pointer ${
                  selectedCycle === cycle
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-500 dark:text-[#8FA69C]'
                }`}
              >
                {getBillingCycleLabel(cycle)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {PRICING_PLANS.map((plan) => {
            const isCurrent = plan.id === currentPlanId && status === 'active';
            const price = plan.id === 'free' ? 0 : getPlanCycleTotal(plan, selectedCycle);
            return (
              <div
                key={plan.id}
                className={`rounded-2xl border p-3.5 space-y-2 ${
                  isCurrent
                    ? 'border-emerald-500 ring-1 ring-emerald-500/40 bg-white dark:bg-[#131F1B]'
                    : 'border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold">{plan.name}</span>
                  {plan.highlighted && <Sparkles className="w-3.5 h-3.5 text-emerald-500" />}
                </div>
                <div className="text-base font-bold tabular-nums">
                  {price === 0 ? 'Free' : formatPlanPrice(price)}
                </div>
                <button
                  type="button"
                  disabled={isCurrent || isLoading || busyPlanId !== null}
                  onClick={() => void handleSelectPlan(plan.id)}
                  className={`w-full h-9 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60 ${
                    isCurrent
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  }`}
                >
                  {busyPlanId === plan.id ? (
                    <QLoader variant="button" label="Updating plan" />
                  ) : isCurrent ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Current plan</span>
                    </>
                  ) : (
                    <>
                      <Repeat className="w-3.5 h-3.5" />
                      <span>
                        {plan.id === 'free'
                          ? 'Switch to Free'
                          : currentPlanId === 'free'
                          ? 'Upgrade'
                          : 'Switch'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={isLoading || currentPlanId === 'free'}
            onClick={() => void handleSelectPlan(currentPlanId)}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] text-xs font-semibold hover:border-emerald-400 transition cursor-pointer disabled:opacity-60"
          >
            Renew current plan
          </button>
          <button
            type="button"
            disabled={isLoading || currentPlanId === 'free'}
            onClick={() => void cancelCurrentSubscription()}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] text-xs font-semibold text-slate-600 dark:text-[#A3B8AF] hover:border-rose-400 hover:text-rose-600 transition cursor-pointer disabled:opacity-60"
          >
            Cancel paid plan
          </button>
          <button
            type="button"
            disabled={isLoading || currentPlanId === 'free'}
            onClick={() => void switchToFreePlan()}
            className="h-9 px-3 rounded-xl text-xs font-semibold text-slate-500 dark:text-[#8FA69C] hover:text-emerald-600 transition cursor-pointer disabled:opacity-60"
          >
            Switch to Starter Free
          </button>
        </div>

        {pendingPayment && status === 'pending_payment' && (
          <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
            A payment is awaiting verification. Complete checkout to activate this plan.
          </p>
        )}

        {error && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}

        <p className="text-[11px] text-slate-400 dark:text-[#6B847A] flex items-center gap-1.5">
          <CreditCard className="w-3.5 h-3.5" />
          Quiker SaaS subscription billing is kept separate from your shop POS sales.
        </p>
      </div>

      {/* Invoice & receipt history (Phase 94) */}
      <div className="p-4 space-y-3 border-t border-slate-100 dark:border-[#1B2A25]">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-bold text-slate-900 dark:text-[#E7F0EC] inline-flex items-center gap-2">
            <FileText className="w-4 h-4 text-emerald-500" />
            Invoice &amp; receipt history
          </div>
          <button
            type="button"
            onClick={() => void loadInvoices()}
            disabled={isLoadingInvoices}
            className="text-xs font-semibold text-slate-500 dark:text-[#8FA69C] hover:text-emerald-600 transition cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
          >
            {isLoadingInvoices ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Repeat className="w-3.5 h-3.5" />}
            Refresh
          </button>
        </div>

        {isLoadingInvoices && invoices.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-4 text-xs text-slate-400 dark:text-[#6B847A]">
            <QLoader variant="inline" label="Loading invoices" />
          </div>
        ) : invoices.length === 0 ? (
          <p className="text-xs text-slate-400 dark:text-[#6B847A] py-1">
            No payments yet — you are on the free plan. Your paid invoices will appear here.
          </p>
        ) : (
          <ul className="rounded-2xl border border-slate-200 dark:border-[#24352F] divide-y divide-slate-100 dark:divide-[#1B2A25] overflow-hidden">
            {invoices.map((invoice) => {
              const meta = PAYMENT_STATUS_META[invoice.status];
              return (
                <li key={invoice.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-800 dark:text-[#E7F0EC] truncate">
                      {invoice.planName ?? getPlanById((invoice.planId as SubscriptionPlanId) ?? 'free')?.name ?? 'Quiker plan'}
                      <span className="font-normal text-slate-400 dark:text-[#6B847A]">
                        {' · '}
                        {getBillingCycleLabel(invoice.billingCycle)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 dark:text-[#6B847A] truncate">
                      {formatDate(invoice.createdAt)}
                      {invoice.receiptId ? ` · ${invoice.receiptId}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold tabular-nums text-slate-900 dark:text-[#E7F0EC]">
                      {formatPlanPrice(invoice.amountInr)}
                    </div>
                    <span className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${meta.className}`}>
                      {meta.label}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SettingSection>
  );
};

export default BillingSubscriptionSection;
