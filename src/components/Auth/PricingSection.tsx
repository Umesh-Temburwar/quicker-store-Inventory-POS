import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CheckCircle2, CreditCard, ShieldCheck, Smartphone, Sparkles, X } from 'lucide-react';
import { QLoader } from '../brand/QLoader';

export interface PricingPlan {
  id: 'free' | 'pro' | 'business';
  name: string;
  tagline: string;
  monthlyPriceInr: number;
  yearlyPriceInr: number;
  badge?: string;
  highlighted?: boolean;
  ctaLabel: string;
  features: string[];
}

export const PRICING_PLANS: readonly PricingPlan[] = [
  {
    id: 'free',
    name: 'Starter Free',
    tagline: 'Try Quiker at your counter with zero upfront cost.',
    monthlyPriceInr: 0,
    yearlyPriceInr: 0,
    badge: 'Start Free',
    ctaLabel: 'Continue Free & Sign In',
    features: [
      '1 Shop counter & single owner login',
      'Up to 250 products with barcode scan',
      'Thermal 58mm/80mm & A4 PDF receipts',
      'Basic daily sales & cash/UPI summary',
      'Local offline queue & cloud sync',
    ],
  },
  {
    id: 'pro',
    name: 'Store Pro',
    tagline: 'Built for busy dairy, kirana & supermarket counters.',
    monthlyPriceInr: 499,
    yearlyPriceInr: 399,
    badge: 'Most Popular',
    highlighted: true,
    ctaLabel: 'Pay ₹499/mo (Demo)',
    features: [
      'Unlimited products, brands & categories',
      'FEFO batch & expiry alerts (3–7 day warning)',
      'Custom Worker IDs & Master Security PIN',
      'Udhar Khata with 1-tap WhatsApp reminders',
      'Damages, returns & net profit PDF reports',
    ],
  },
  {
    id: 'business',
    name: 'Quick-Commerce Suite',
    tagline: 'Full inventory ERP, online orders & rider dispatch.',
    monthlyPriceInr: 999,
    yearlyPriceInr: 799,
    badge: 'Full ERP',
    ctaLabel: 'Pay ₹999/mo (Demo)',
    features: [
      'Everything in Store Pro included',
      'Live online orders with counter alarm',
      'Rider dispatch & delivery slip printing',
      'Supplier PDF / Tally bill import',
      'Priority WhatsApp & phone helpdesk',
    ],
  },
] as const;

interface PricingSectionProps {
  onSelectFreePlan: (planLabel: string) => void;
  onCompleteDemoPayment: (planLabel: string, amountInr: number, receiptId: string) => void;
}

export const PricingSection: React.FC<PricingSectionProps> = ({
  onSelectFreePlan,
  onCompleteDemoPayment,
}) => {
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [checkoutPlan, setCheckoutPlan] = useState<PricingPlan | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'card'>('upi');
  const [upiId, setUpiId] = useState('merchant@upi');
  const [isProcessing, setIsProcessing] = useState(false);
  const [demoReceipt, setDemoReceipt] = useState<{ id: string; amount: number; planName: string } | null>(null);

  const getDisplayPrice = (plan: PricingPlan) =>
    billingCycle === 'monthly' ? plan.monthlyPriceInr : plan.yearlyPriceInr;

  const openCheckout = (plan: PricingPlan) => {
    if (plan.monthlyPriceInr === 0) {
      onSelectFreePlan(`${plan.name} (₹0/mo)`);
      return;
    }
    setDemoReceipt(null);
    setIsProcessing(false);
    setCheckoutPlan(plan);
  };

  const handleConfirmDemoPay = (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutPlan || isProcessing) return;
    setIsProcessing(true);

    const baseAmount = getDisplayPrice(checkoutPlan);
    const totalWithGst = Math.round(baseAmount * 1.18);
    const receiptId = `QKR-DEMO-${Math.floor(100000 + Math.random() * 900000)}`;

    window.setTimeout(() => {
      setIsProcessing(false);
      setDemoReceipt({
        id: receiptId,
        amount: totalWithGst,
        planName: checkoutPlan.name,
      });
    }, 650);
  };

  const handleContinueAfterPay = () => {
    if (!demoReceipt || !checkoutPlan) return;
    const summary = `${checkoutPlan.name} (Demo Paid ₹${demoReceipt.amount.toLocaleString('en-IN')})`;
    setCheckoutPlan(null);
    setDemoReceipt(null);
    onCompleteDemoPayment(summary, demoReceipt.amount, demoReceipt.id);
  };

  return (
    <section
      id="pricing"
      data-section-reveal=""
      aria-labelledby="heading-pricing"
      className="section-reveal scroll-mt-20 bg-[var(--surface-1)] border-b border-[var(--border)] py-16 md:py-24"
    >
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 space-y-10 md:space-y-12">
        <div
          data-reveal=""
          className="reveal-on-scroll flex flex-col md:flex-row md:items-end justify-between gap-6"
        >
          <div className="space-y-3 max-w-2xl">
            <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--brand-primary)]">
              Plans &amp; Demo Pricing (INR ₹)
            </p>
            <h2
              id="heading-pricing"
              className="text-2xl md:text-4xl font-semibold tracking-tight text-[var(--fg)]"
            >
              Simple Indian Rupee plans — start free right away
            </h2>
            <p className="text-base text-[var(--fg-muted)] leading-relaxed">
              Click <strong>Continue Free &amp; Sign In</strong> to open your store login immediately. Paid plans below use a safe demo checkout preview (no real charge).
            </p>
          </div>

          {/* Monthly / Yearly Toggle */}
          <div
            role="group"
            aria-label="Billing frequency"
            className="inline-flex self-start md:self-auto items-center gap-1 p-1 rounded-full border border-[var(--border)] bg-[var(--surface-2)] shrink-0"
          >
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`h-9 px-4 rounded-full text-sm font-semibold transition-colors cursor-pointer ${
                billingCycle === 'monthly'
                  ? 'shadow-xs'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
              style={
                billingCycle === 'monthly'
                  ? { backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }
                  : undefined
              }
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('yearly')}
              className={`h-9 px-4 rounded-full text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                billingCycle === 'yearly'
                  ? 'shadow-xs'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
              style={
                billingCycle === 'yearly'
                  ? { backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }
                  : undefined
              }
            >
              <span>Yearly</span>
              <span className="text-[11px] font-bold opacity-85">Save 20%</span>
            </button>
          </div>
        </div>

        {/* 3 Plan Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6 items-stretch">
          {PRICING_PLANS.map((plan, idx) => {
            const price = getDisplayPrice(plan);
            const isFree = price === 0;
            const ctaText = isFree
              ? plan.ctaLabel
              : `Pay ₹${price.toLocaleString('en-IN')}/mo (Demo)`;

            return (
              <article
                key={plan.id}
                data-reveal=""
                style={{ '--reveal-delay': `${idx * 65}ms` } as React.CSSProperties}
                className={`reveal-on-scroll rounded-2xl border p-5 md:p-6 flex flex-col justify-between gap-6 transition duration-150 hover:-translate-y-0.5 ${
                  plan.highlighted
                    ? 'border-[var(--brand-primary)] bg-[var(--surface-2)] ring-1 ring-[var(--brand-primary)]/40'
                    : 'border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--brand-primary)]'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold text-[var(--fg)]">{plan.name}</h3>
                    {plan.badge && (
                      <span
                        className="px-2.5 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1"
                        style={
                          plan.highlighted
                            ? { backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }
                            : {
                                backgroundColor: 'rgb(var(--primary-rgb) / 0.12)',
                                color: 'var(--brand-primary)',
                              }
                        }
                      >
                        {plan.highlighted && <Sparkles className="w-3 h-3" aria-hidden="true" />}
                        <span>{plan.badge}</span>
                      </span>
                    )}
                  </div>

                  <p className="text-sm text-[var(--fg-muted)] leading-relaxed">
                    {plan.tagline}
                  </p>

                  <div className="pt-2 pb-4 border-b border-[var(--border)] flex items-baseline gap-1.5">
                    <span className="text-3xl sm:text-4xl font-bold tracking-tight text-[var(--fg)] tabular-nums">
                      ₹{price.toLocaleString('en-IN')}
                    </span>
                    <span className="text-sm font-medium text-[var(--fg-muted)]">
                      / month {billingCycle === 'yearly' && !isFree ? '(billed yearly)' : ''}
                    </span>
                  </div>

                  <ul className="space-y-2.5 text-sm text-[var(--fg-muted)]">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5">
                        <Check
                          className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-primary)]"
                          aria-hidden="true"
                        />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => openCheckout(plan)}
                  className={`w-full h-11 min-h-[44px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                    plan.highlighted || isFree
                      ? 'hover:opacity-90'
                      : 'border border-[var(--border)] bg-[var(--surface-1)] text-[var(--fg)] hover:border-[var(--brand-primary)]'
                  }`}
                  style={
                    plan.highlighted || isFree
                      ? { backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }
                      : undefined
                  }
                >
                  <span>{ctaText}</span>
                </button>
              </article>
            );
          })}
        </div>

        <p className="text-xs text-[var(--fg-muted)] text-center">
          Note: All prices shown above are sample INR (₹) demo pricing for preview purposes. Paid plan buttons open a simulated checkout only — no real money is deducted.
        </p>
      </div>

      {/* Dummy INR Payment Modal (Portal) */}
      {checkoutPlan &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Demo checkout for ${checkoutPlan.name}`}
            className="fixed inset-0 z-[120] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
            onClick={(e) => {
              if (e.target === e.currentTarget && !isProcessing) {
                setCheckoutPlan(null);
              }
            }}
          >
            <div className="w-full max-w-md rounded-2xl bg-[var(--surface-1)] text-[var(--fg)] border border-[var(--border)] shadow-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
                <div>
                  <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[var(--brand-primary)]">
                    Demo Payment Preview
                  </div>
                  <h3 className="text-base font-bold">{checkoutPlan.name}</h3>
                </div>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => setCheckoutPlan(null)}
                  aria-label="Close payment preview"
                  className="size-9 rounded-lg flex items-center justify-center text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {!demoReceipt ? (
                <form onSubmit={handleConfirmDemoPay} className="p-5 space-y-4">
                  <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3.5 space-y-1.5 text-sm">
                    <div className="flex justify-between">
                      <span className="text-[var(--fg-muted)]">
                        Plan ({billingCycle})
                      </span>
                      <span className="font-semibold tabular-nums">
                        ₹{getDisplayPrice(checkoutPlan).toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--fg-muted)]">GST (18% demo)</span>
                      <span className="font-semibold tabular-nums">
                        ₹{Math.round(getDisplayPrice(checkoutPlan) * 0.18).toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="pt-2 mt-1 border-t border-[var(--border)] flex justify-between text-base font-bold">
                      <span>Total Payable</span>
                      <span className="tabular-nums">
                        ₹{Math.round(getDisplayPrice(checkoutPlan) * 1.18).toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>

                  {/* Payment method switcher */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('upi')}
                      className={`h-10 rounded-xl border text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition ${
                        paymentMethod === 'upi'
                          ? 'border-[var(--brand-primary)] bg-[var(--surface-2)] text-[var(--fg)]'
                          : 'border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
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
                          ? 'border-[var(--brand-primary)] bg-[var(--surface-2)] text-[var(--fg)]'
                          : 'border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                      }`}
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>Card (Demo)</span>
                    </button>
                  </div>

                  {paymentMethod === 'upi' ? (
                    <div>
                      <label htmlFor="demo-upi-id" className="block text-xs font-semibold mb-1">
                        Demo UPI ID
                      </label>
                      <input
                        id="demo-upi-id"
                        type="text"
                        value={upiId}
                        onChange={(e) => setUpiId(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-sm focus:outline-none focus:border-[var(--brand-primary)]"
                      />
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)] p-3 text-xs text-[var(--fg-muted)]">
                      Simulated card: <strong>XXXX •••• •••• 4242</strong> — no real card entry needed.
                    </div>
                  )}

                  <div className="flex items-center gap-2 text-xs text-[var(--fg-muted)]">
                    <ShieldCheck className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                    <span>Sandbox demo checkout — zero amount will be charged.</span>
                  </div>

                  <button
                    type="submit"
                    disabled={isProcessing}
                    aria-busy={isProcessing}
                    className="w-full h-11 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer transition hover:opacity-90 disabled:opacity-65"
                    style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
                  >
                    {isProcessing ? (
                      <>
                        <QLoader variant="button" label="Processing demo payment" />
                        <span>Processing Demo Payment...</span>
                      </>
                    ) : (
                      <span>
                        Simulate Pay ₹{Math.round(getDisplayPrice(checkoutPlan) * 1.18).toLocaleString('en-IN')}
                      </span>
                    )}
                  </button>
                </form>
              ) : (
                <div className="p-6 text-center space-y-4">
                  <div
                    className="w-12 h-12 rounded-full mx-auto flex items-center justify-center"
                    style={{
                      backgroundColor: 'rgb(var(--primary-rgb) / 0.14)',
                      color: 'var(--brand-primary)',
                    }}
                  >
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-lg font-bold">Demo Payment Confirmed</h4>
                    <p className="text-sm text-[var(--fg-muted)]">
                      Receipt <strong className="font-mono">{demoReceipt.id}</strong> for{' '}
                      <strong>{demoReceipt.planName}</strong> (₹{demoReceipt.amount.toLocaleString('en-IN')}).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleContinueAfterPay}
                    className="w-full h-11 rounded-xl font-semibold text-sm cursor-pointer hover:opacity-90 transition"
                    style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
                  >
                    Continue to Sign In / Workspace
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </section>
  );
};
