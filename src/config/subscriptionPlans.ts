/**
 * Canonical Quiker SaaS plan catalogue (single source of truth).
 *
 * These values mirror the seeded rows in `public.plans`
 * (supabase/93_phase93_saas_subscriptions.sql). The catalogue is used for
 * pricing display, plan selection, and local entitlement fallbacks.
 */

export type SubscriptionPlanId = 'free' | 'pro' | 'business';
export type BillingCycle = 'monthly' | 'yearly';
export type SubscriptionStatus =
  | 'active'
  | 'pending_payment'
  | 'past_due'
  | 'cancelled'
  | 'expired'
  | 'trialing';

export interface PricingPlan {
  id: SubscriptionPlanId;
  name: string;
  tagline: string;
  monthlyPriceInr: number;
  /** Effective per-month price when billed yearly. */
  yearlyPriceInr: number;
  badge?: string;
  highlighted?: boolean;
  ctaLabel: string;
  features: string[];
}

export const GST_RATE = 0.18;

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
    ctaLabel: 'Pay ₹499/mo',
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
    ctaLabel: 'Pay ₹999/mo',
    features: [
      'Everything in Store Pro included',
      'Live online orders with counter alarm',
      'Rider dispatch & delivery slip printing',
      'Supplier PDF / Tally bill import',
      'Priority WhatsApp & phone helpdesk',
    ],
  },
] as const;

export const DEFAULT_PLAN_ID: SubscriptionPlanId = 'free';

export const getPlanById = (planId: string | null | undefined): PricingPlan | null => {
  if (!planId) return null;
  return PRICING_PLANS.find((plan) => plan.id === planId) ?? null;
};

export const isFreePlan = (planId: string | null | undefined): boolean =>
  getPlanById(planId)?.monthlyPriceInr === 0 && getPlanById(planId)?.yearlyPriceInr === 0;

/** Per-month base price (before GST) for the chosen billing cycle. */
export const getPlanCycleBasePrice = (
  plan: PricingPlan,
  cycle: BillingCycle
): number => (cycle === 'yearly' ? plan.yearlyPriceInr : plan.monthlyPriceInr);

/** Total amount charged for a billing period, inclusive of 18% GST. */
export const getPlanCycleTotal = (plan: PricingPlan, cycle: BillingCycle): number => {
  const perMonth = getPlanCycleBasePrice(plan, cycle);
  const base = cycle === 'yearly' ? perMonth * 12 : perMonth;
  return Math.round(base * (1 + GST_RATE));
};

export const formatPlanPrice = (amountInr: number): string =>
  `₹${Math.max(0, Math.round(amountInr)).toLocaleString('en-IN')}`;

export const getBillingCycleLabel = (cycle: BillingCycle): string =>
  cycle === 'yearly' ? 'Yearly' : 'Monthly';

export const getPlanDisplaySummary = (planId: SubscriptionPlanId, cycle: BillingCycle): string => {
  const plan = getPlanById(planId);
  if (!plan) return 'Starter Free (₹0/mo)';
  const total = getPlanCycleTotal(plan, cycle);
  if (total <= 0) return `${plan.name} (₹0/mo)`;
  return `${plan.name} · ${getBillingCycleLabel(cycle)} · ${formatPlanPrice(total)}`;
};
