import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Lock,
  LogOut,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { useActiveStoreProfile } from '../../services/storeProfileService';
import { QLoader } from '../brand/QLoader';
import {
  PRICING_PLANS,
  formatPlanPrice,
  getBillingCycleLabel,
  getPlanById,
  getPlanCycleBasePrice,
  getPlanCycleTotal,
  type BillingCycle,
  type SubscriptionPlanId,
} from '../../config/subscriptionPlans';

/**
 * Secure checkout gate for the registration workflow.
 *
 * Shown when an authenticated Shop Owner has a `pending_payment` subscription.
 * The subscription is activated ONLY after `confirmPayment()` performs
 * server-side verification. On failure the owner can retry, change plans, or
 * explicitly switch to Starter Free — the account and shop are preserved.
 */
export const ActivationCheckout: React.FC = () => {
  const { user, signOut } = useAuth();
  const {
    subscription,
    pendingPayment,
    confirmPayment,
    choosePlan,
    switchToFreePlan,
    isLoading,
    error,
  } = useSubscription();
  const activeStore = useActiveStoreProfile();

  const initialPlanId: SubscriptionPlanId = subscription?.planId ?? 'pro';
  const initialCycle: BillingCycle = subscription?.billingCycle ?? 'monthly';

  const [selectedPlanId, setSelectedPlanId] = useState<SubscriptionPlanId>(initialPlanId);
  const [selectedCycle, setSelectedCycle] = useState<BillingCycle>(initialCycle);
  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'card'>('upi');
  const [isVerifying, setIsVerifying] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);

  const selectedPlan = getPlanById(selectedPlanId) ?? PRICING_PLANS[1];
  const base = getPlanCycleBasePrice(selectedPlan, selectedCycle) * (selectedCycle === 'yearly' ? 12 : 1);
  const total = getPlanCycleTotal(selectedPlan, selectedCycle);
  const gst = total - base;
  const isPlanSynced = selectedPlanId === subscription?.planId && selectedCycle === subscription?.billingCycle;

  const ownerName = useMemo(() => {
    const fullName = user?.user_metadata?.full_name;
    return typeof fullName === 'string' && fullName.trim() ? fullName.trim() : 'Shop Owner';
  }, [user?.user_metadata?.full_name]);

  const handleSelectPlan = async (planId: SubscriptionPlanId) => {
    setNotice(null);
    setSelectedPlanId(planId);
    if (planId === 'free') return;
    await choosePlan(planId, selectedCycle);
  };

  const handleSelectCycle = async (cycle: BillingCycle) => {
    setNotice(null);
    setSelectedCycle(cycle);
    if (selectedPlanId === 'free') return;
    await choosePlan(selectedPlanId, cycle);
  };

  const handlePay = async () => {
    setNotice(null);
    setIsVerifying(true);
    try {
      const ok = await confirmPayment();
      setNotice(
        ok
          ? { tone: 'success', message: 'Payment verified. Your subscription is active.' }
          : { tone: 'error', message: 'Payment could not be verified. Please retry or choose another option.' }
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const handleSimulateFailure = () => {
    setNotice({
      tone: 'error',
      message:
        'Payment declined by the gateway (simulated). Your owner account and shop are safe — retry, change plan, or switch to Starter Free.',
    });
  };

  const handleSwitchFree = async () => {
    setNotice(null);
    await switchToFreePlan();
  };

  const busy = isLoading || isVerifying;

  return (
    <div className="min-h-screen w-full bg-[#f8fafc] dark:bg-[#0B1210] text-[#0f172a] dark:text-[#E7F0EC] overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 py-8 sm:py-12 space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
              Secure Checkout
            </p>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              Activate your subscription
            </h1>
            <p className="text-sm text-slate-500 dark:text-[#8FA69C]">
              {activeStore?.name ? `${activeStore.name} · ` : ''}
              {ownerName} — your shop workspace is ready. Paid access is granted only after verified payment.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="self-start inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] text-sm font-semibold hover:border-emerald-500 transition cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign out</span>
          </button>
        </header>

        {notice && (
          <div
            role="status"
            className={`rounded-2xl border p-4 flex items-start gap-3 ${
              notice.tone === 'success'
                ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                : 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
            }`}
          >
            {notice.tone === 'success' ? (
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            )}
            <span className="text-sm font-medium leading-relaxed">{notice.message}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
          {/* Plan selection / change */}
          <section className="lg:col-span-3 space-y-3">
            <h2 className="px-1 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#8FA69C]">
              Your plan
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {PRICING_PLANS.map((plan) => {
                const isActive = plan.id === selectedPlanId;
                const price = plan.id === 'free' ? 0 : getPlanCycleTotal(plan, selectedCycle);
                return (
                  <button
                    key={plan.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSelectPlan(plan.id)}
                    className={`text-left rounded-2xl border p-4 transition cursor-pointer disabled:opacity-60 ${
                      isActive
                        ? 'border-emerald-500 ring-1 ring-emerald-500/40 bg-white dark:bg-[#131F1B]'
                        : 'border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] hover:border-emerald-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold">{plan.name}</span>
                      {plan.highlighted && <Sparkles className="w-3.5 h-3.5 text-emerald-500" />}
                    </div>
                    <div className="mt-2 text-lg font-bold tabular-nums">
                      {price === 0 ? 'Free' : formatPlanPrice(price)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-[#8FA69C]">
                      {plan.id === 'free' ? 'No payment required' : `Billed ${getBillingCycleLabel(selectedCycle).toLowerCase()}`}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-full border border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B]">
              {(['monthly', 'yearly'] as BillingCycle[]).map((cycle) => (
                <button
                  key={cycle}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSelectCycle(cycle)}
                  className={`h-9 px-4 rounded-full text-sm font-semibold transition cursor-pointer disabled:opacity-60 ${
                    selectedCycle === cycle
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-500 dark:text-[#8FA69C] hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {getBillingCycleLabel(cycle)}
                </button>
              ))}
            </div>

            {!isPlanSynced && selectedPlanId !== 'free' && (
              <p className="text-xs text-slate-500 dark:text-[#8FA69C]">
                Plan updated — a fresh checkout has been prepared below.
              </p>
            )}

            <div className="rounded-2xl border border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] p-4 space-y-2">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Included in {selectedPlan.name}
              </h3>
              <ul className="space-y-1.5 text-sm text-slate-600 dark:text-[#A3B8AF]">
                {selectedPlan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Order summary + payment */}
          <section className="lg:col-span-2 space-y-3">
            <h2 className="px-1 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#8FA69C]">
              Order summary
            </h2>
            <div className="rounded-2xl border border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] p-4 space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-500 dark:text-[#8FA69C]">
                  {selectedPlan.name} ({getBillingCycleLabel(selectedCycle)})
                </span>
                <span className="font-semibold tabular-nums">{formatPlanPrice(base)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-500 dark:text-[#8FA69C]">GST (18%)</span>
                <span className="font-semibold tabular-nums">{formatPlanPrice(gst)}</span>
              </div>
              <div className="pt-2 border-t border-slate-100 dark:border-[#24352F] flex items-center justify-between">
                <span className="text-sm font-bold">Total payable</span>
                <span className="text-lg font-bold tabular-nums">{formatPlanPrice(total)}</span>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('upi')}
                  className={`h-10 rounded-xl border text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition ${
                    paymentMethod === 'upi'
                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40'
                      : 'border-slate-200 dark:border-[#24352F]'
                  }`}
                >
                  <Smartphone className="w-4 h-4" />
                  <span>UPI / QR</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('card')}
                  className={`h-10 rounded-xl border text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition ${
                    paymentMethod === 'card'
                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40'
                      : 'border-slate-200 dark:border-[#24352F]'
                  }`}
                >
                  <CreditCard className="w-4 h-4" />
                  <span>Card</span>
                </button>
              </div>

              {pendingPayment?.receiptId && (
                <p className="text-[11px] text-slate-400 dark:text-[#6B847A] font-mono break-all">
                  Order {pendingPayment.providerOrderId} · Receipt {pendingPayment.receiptId}
                </p>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void (selectedPlanId === 'free' ? handleSwitchFree() : handlePay())}
                className="w-full h-11 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer disabled:opacity-60"
              >
                {busy ? (
                  <>
                    <QLoader variant="button" label="Verifying payment" />
                    <span>Verifying payment…</span>
                  </>
                ) : selectedPlanId === 'free' ? (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Activate Starter Free — no payment</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>Pay {formatPlanPrice(total)} &amp; activate</span>
                  </>
                )}
              </button>

              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 dark:text-[#6B847A]">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Quiker SaaS billing — separate from your shop POS sales.</span>
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-[#24352F] space-y-2">
                {selectedPlanId === 'free' ? (
                  <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] leading-relaxed">
                    No payment needed — Starter Free activates instantly and you can upgrade anytime
                    from Settings → Billing &amp; Subscription.
                  </p>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSimulateFailure}
                      className="w-full h-9 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      Simulate a failed payment (test retry flow)
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSwitchFree()}
                      className="w-full h-9 rounded-xl border border-slate-200 dark:border-[#24352F] text-xs font-semibold text-slate-600 dark:text-[#A3B8AF] hover:border-emerald-400 cursor-pointer disabled:opacity-60"
                    >
                      Continue on Starter Free (no payment)
                    </button>
                  </>
                )}
              </div>

              {error && (
                <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{error}</p>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default ActivationCheckout;
