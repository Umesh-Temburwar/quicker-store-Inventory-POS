import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { ENV } from '../config/env.js';
import { isSupabaseConfigured } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import {
  StartCheckoutInput,
  VerifyPaymentInput,
  ChangePlanInput,
} from '../schemas/subscriptionSchemas.js';

/**
 * Quiker SaaS subscription + payment-gateway simulation service.
 *
 * Prefers the server-authoritative Supabase RPCs from
 * `supabase/93_phase93_saas_subscriptions.sql`, executed with the caller's own
 * access token so `auth.uid()` and store ownership resolve exactly as they do
 * for a direct client call. When Supabase is unavailable (local dev / tests) it
 * degrades to an equivalent in-memory gateway simulation that enforces the same
 * state machine — a paid plan is NEVER activated before simulated server-side
 * verification succeeds.
 *
 * Strictly isolated from shop POS / customer sale payments.
 */

type BillingCycle = 'monthly' | 'yearly';
type SubscriptionStatus = 'active' | 'pending_payment' | 'past_due' | 'cancelled' | 'expired' | 'trialing';
type PaymentStatus = 'created' | 'verified' | 'failed';

export interface SubscriptionContext {
  userId: string;
  storeId?: string;
  ownerProfileId: string;
  /** Raw caller JWT (null in dev/test mock auth) used for user-scoped RPCs. */
  accessToken: string | null;
}

interface PlanDefinition {
  id: string;
  name: string;
  monthly: number;
  yearly: number;
}

const PLAN_CATALOGUE: Record<string, PlanDefinition> = {
  free: { id: 'free', name: 'Starter Free', monthly: 0, yearly: 0 },
  pro: { id: 'pro', name: 'Store Pro', monthly: 499, yearly: 399 },
  business: { id: 'business', name: 'Quick-Commerce Suite', monthly: 999, yearly: 799 },
};

const GST_RATE = 0.18;
const LIVE_STATUSES: readonly SubscriptionStatus[] = ['active', 'pending_payment', 'past_due', 'trialing'];

const isFreePlan = (planId: string): boolean => {
  const plan = PLAN_CATALOGUE[planId];
  return !!plan && plan.monthly <= 0 && plan.yearly <= 0;
};

/** Mirrors `public.fn_subscription_plan_amount_inr` (base price + 18% GST). */
const planAmountInr = (plan: PlanDefinition, cycle: BillingCycle): number => {
  const base = cycle === 'yearly' ? plan.yearly * 12 : plan.monthly;
  return Math.round(base * (1 + GST_RATE) * 100) / 100;
};

// ---------------------------------------------------------------------------
// In-memory gateway simulation (dev / test fallback)
// ---------------------------------------------------------------------------

interface SimSubscription {
  id: string;
  store_id: string;
  owner_profile_id: string | null;
  plan_id: string;
  billing_cycle: BillingCycle;
  status: SubscriptionStatus;
  amount_inr: number;
  currency: string;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  last_payment_id: string | null;
  updated_at: string;
}

interface SimPayment {
  id: string;
  subscription_id: string;
  store_id: string;
  owner_profile_id: string | null;
  provider: string;
  provider_order_id: string;
  receipt_id: string;
  amount_inr: number;
  currency: string;
  status: PaymentStatus;
  idempotency_key: string | null;
  provider_payment_id: string | null;
  created_at: string;
  verified_at: string | null;
}

interface SimWorkspace {
  subscription: SimSubscription | null;
  payments: SimPayment[];
}

const simWorkspaces = new Map<string, SimWorkspace>();

const workspaceKey = (ctx: SubscriptionContext): string => ctx.storeId || ctx.userId;

const getWorkspace = (key: string): SimWorkspace => {
  let workspace = simWorkspaces.get(key);
  if (!workspace) {
    workspace = { subscription: null, payments: [] };
    simWorkspaces.set(key, workspace);
  }
  return workspace;
};

const nowIso = (): string => new Date().toISOString();

const periodEndIso = (cycle: BillingCycle): string => {
  const end = new Date();
  end.setMonth(end.getMonth() + (cycle === 'yearly' ? 12 : 1));
  return end.toISOString();
};

const shortCode = (length: number): string => randomUUID().replace(/-/g, '').slice(0, length).toUpperCase();

const simLiveSubscription = (key: string): SimSubscription | null => {
  const sub = getWorkspace(key).subscription;
  if (!sub || !LIVE_STATUSES.includes(sub.status)) return null;
  return sub;
};

const simActivateFree = (key: string, ownerProfileId: string | null): SimSubscription | null => {
  const workspace = getWorkspace(key);
  const current = workspace.subscription;

  // Never implicitly downgrade an already-active paid plan
  if (current && current.status === 'active' && current.plan_id !== 'free') {
    return simLiveSubscription(key);
  }

  const now = nowIso();
  if (current) {
    workspace.subscription = {
      ...current,
      plan_id: 'free',
      billing_cycle: 'monthly',
      status: 'active',
      amount_inr: 0,
      currency: 'INR',
      current_period_start: current.current_period_start || now,
      current_period_end: null,
      cancel_at_period_end: false,
      owner_profile_id: current.owner_profile_id || ownerProfileId,
      updated_at: now,
    };
  } else {
    workspace.subscription = {
      id: randomUUID(),
      store_id: key,
      owner_profile_id: ownerProfileId,
      plan_id: 'free',
      billing_cycle: 'monthly',
      status: 'active',
      amount_inr: 0,
      currency: 'INR',
      current_period_start: now,
      current_period_end: null,
      cancel_at_period_end: false,
      last_payment_id: null,
      updated_at: now,
    };
  }
  return simLiveSubscription(key);
};

const simStartPaidCheckout = (
  key: string,
  planId: string,
  cycle: BillingCycle,
  idempotencyKey: string | null,
  ownerProfileId: string | null
): { subscription: SimSubscription | null; payment: SimPayment | null } => {
  const plan = PLAN_CATALOGUE[planId];
  if (!plan) throw new AppError(`Unknown or inactive plan '${planId}'.`, 400, 'INVALID_PLAN');

  if (isFreePlan(planId)) {
    return { subscription: simActivateFree(key, ownerProfileId), payment: null };
  }

  const workspace = getWorkspace(key);

  // Idempotent retry: reuse an already-created payment for the same key
  if (idempotencyKey) {
    const existing = workspace.payments.find((payment) => payment.idempotency_key === idempotencyKey);
    if (existing) {
      return { subscription: simLiveSubscription(key), payment: existing };
    }
  }

  const amount = planAmountInr(plan, cycle);
  const now = nowIso();
  const current = workspace.subscription;

  if (current) {
    workspace.subscription = {
      ...current,
      plan_id: planId,
      billing_cycle: cycle,
      status: 'pending_payment',
      amount_inr: amount,
      currency: 'INR',
      cancel_at_period_end: false,
      owner_profile_id: current.owner_profile_id || ownerProfileId,
      updated_at: now,
    };
  } else {
    workspace.subscription = {
      id: randomUUID(),
      store_id: key,
      owner_profile_id: ownerProfileId,
      plan_id: planId,
      billing_cycle: cycle,
      status: 'pending_payment',
      amount_inr: amount,
      currency: 'INR',
      current_period_start: null,
      current_period_end: null,
      cancel_at_period_end: false,
      last_payment_id: null,
      updated_at: now,
    };
  }

  const subscription = workspace.subscription;
  const payment: SimPayment = {
    id: randomUUID(),
    subscription_id: subscription.id,
    store_id: key,
    owner_profile_id: ownerProfileId,
    provider: 'simulated',
    provider_order_id: `QKRORD-${subscription.id.replace(/-/g, '').slice(0, 12).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`,
    receipt_id: `QKRPAY-${shortCode(10)}`,
    amount_inr: amount,
    currency: 'INR',
    status: 'created',
    idempotency_key: idempotencyKey,
    provider_payment_id: null,
    created_at: now,
    verified_at: null,
  };

  workspace.payments.unshift(payment);
  workspace.subscription = { ...subscription, last_payment_id: payment.id, updated_at: now };
  return { subscription: workspace.subscription, payment };
};

const simVerifyPayment = (
  key: string,
  paymentId: string,
  providerPaymentId: string | null
): { subscription: SimSubscription | null; payment_status: string } => {
  const workspace = getWorkspace(key);

  const payment = workspace.payments.find((row) => row.id === paymentId);
  if (!payment) throw new AppError('Payment record not found.', 404, 'NOT_FOUND');
  if (payment.store_id !== key) throw new AppError('Payment does not belong to your shop.', 403, 'FORBIDDEN');

  const subscription = workspace.subscription;
  if (!subscription || subscription.id !== payment.subscription_id) {
    throw new AppError('Subscription for payment not found.', 404, 'NOT_FOUND');
  }

  // Idempotent: already verified -> no side effects
  if (payment.status === 'verified' && subscription.status === 'active') {
    return { subscription, payment_status: 'verified' };
  }

  const now = nowIso();
  payment.status = 'verified';
  payment.provider_payment_id = providerPaymentId || payment.provider_payment_id || `SIMPAY-${shortCode(12)}`;
  payment.verified_at = now;

  workspace.subscription = {
    ...subscription,
    status: 'active',
    current_period_start: now,
    current_period_end: periodEndIso(subscription.billing_cycle),
    cancel_at_period_end: false,
    updated_at: now,
  };
  return { subscription: workspace.subscription, payment_status: 'verified' };
};

const simChangePlan = (
  key: string,
  planId: string,
  cycle: BillingCycle,
  idempotencyKey: string | null,
  ownerProfileId: string | null
) => {
  if (!PLAN_CATALOGUE[planId]) throw new AppError(`Unknown or inactive plan '${planId}'.`, 400, 'INVALID_PLAN');
  if (isFreePlan(planId)) return { subscription: simActivateFree(key, ownerProfileId), payment: null };
  return simStartPaidCheckout(key, planId, cycle, idempotencyKey, ownerProfileId);
};

const simCancel = (key: string): SimSubscription | null => {
  const workspace = getWorkspace(key);
  const subscription = simLiveSubscription(key);
  if (!subscription) return simLiveSubscription(key);

  const now = nowIso();
  // Never leave a shop without a workspace plan: paid -> Starter Free
  if (subscription.plan_id !== 'free') {
    workspace.subscription = {
      ...subscription,
      plan_id: 'free',
      billing_cycle: 'monthly',
      status: 'active',
      amount_inr: 0,
      current_period_end: null,
      cancel_at_period_end: false,
      updated_at: now,
    };
  } else {
    workspace.subscription = { ...subscription, cancel_at_period_end: true, updated_at: now };
  }
  return workspace.subscription;
};

// ---------------------------------------------------------------------------
// Supabase (server-authoritative) access
// ---------------------------------------------------------------------------

const mapRpcError = (message: string): AppError => {
  const upper = (message || '').toUpperCase();
  if (upper.includes('UNAUTHORIZED')) return new AppError(message, 401, 'UNAUTHORIZED');
  if (upper.includes('FORBIDDEN')) return new AppError(message, 403, 'FORBIDDEN');
  if (upper.includes('NO_WORKSPACE')) return new AppError(message, 409, 'NO_WORKSPACE');
  if (upper.includes('INVALID_PLAN')) return new AppError(message, 400, 'INVALID_PLAN');
  if (upper.includes('NOT_FOUND')) return new AppError(message, 404, 'NOT_FOUND');
  return new AppError(message || 'Subscription operation failed', 500, 'DATABASE_ERROR');
};

const isMissingRpcError = (error: any): boolean => {
  const message = String(error?.message || '').toLowerCase();
  const code = String(error?.code || '');
  return (
    code === '404' ||
    code === 'PGRST202' ||
    message.includes('could not find the function') ||
    message.includes('does not exist') ||
    message.includes('schema cache')
  );
};

/**
 * Executes an RPC with the caller's own JWT so `auth.uid()` / store ownership
 * resolve server-side. Returns `undefined` when the cloud path is unavailable
 * (not configured, no token, or migration 93 not yet deployed) so callers can
 * fall back to the in-memory simulation.
 */
const rpcOrUndefined = async (
  ctx: SubscriptionContext,
  fn: string,
  args?: Record<string, unknown>
): Promise<any | undefined> => {
  if (!ctx.accessToken || !isSupabaseConfigured()) return undefined;

  const url = ENV.SUPABASE_URL;
  const key = ENV.SUPABASE_ANON_KEY || ENV.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return undefined;

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${ctx.accessToken}` } },
  });

  try {
    const { data, error } = await client.rpc(fn, args);
    if (error) {
      if (isMissingRpcError(error)) return undefined;
      throw mapRpcError(error.message);
    }
    return data ?? null;
  } catch (error) {
    if (error instanceof AppError) throw error;
    // Transient/connectivity failure -> allow simulation fallback
    return undefined;
  }
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * `cloud` = Supabase RPCs were authoritative. `simulation` = the in-memory
 * gateway simulation answered, so clients that have their own Supabase access
 * should prefer their direct RPC path instead of this response.
 */
export interface SubscriptionResult {
  data: any;
  source: 'cloud' | 'simulation';
}

export const getMySubscription = async (ctx: SubscriptionContext): Promise<SubscriptionResult> => {
  const cloud = await rpcOrUndefined(ctx, 'fn_get_my_subscription');
  if (cloud !== undefined) return { data: cloud, source: 'cloud' };
  return { data: simLiveSubscription(workspaceKey(ctx)), source: 'simulation' };
};

export const activateFreeSubscription = async (ctx: SubscriptionContext): Promise<SubscriptionResult> => {
  const cloud = await rpcOrUndefined(ctx, 'fn_activate_free_subscription');
  if (cloud !== undefined) return { data: cloud, source: 'cloud' };
  return { data: simActivateFree(workspaceKey(ctx), ctx.ownerProfileId), source: 'simulation' };
};

export const startPaidCheckout = async (
  ctx: SubscriptionContext,
  input: StartCheckoutInput
): Promise<SubscriptionResult> => {
  const cloud = await rpcOrUndefined(ctx, 'fn_start_paid_checkout', {
    p_plan_id: input.planId,
    p_billing_cycle: input.billingCycle,
    p_idempotency_key: input.idempotencyKey ?? null,
  });
  if (cloud !== undefined) return { data: cloud, source: 'cloud' };
  return {
    data: simStartPaidCheckout(workspaceKey(ctx), input.planId, input.billingCycle, input.idempotencyKey ?? null, ctx.ownerProfileId),
    source: 'simulation',
  };
};

export const verifySubscriptionPayment = async (
  ctx: SubscriptionContext,
  input: VerifyPaymentInput
): Promise<SubscriptionResult> => {
  const cloud = await rpcOrUndefined(ctx, 'fn_verify_subscription_payment', {
    p_payment_id: input.paymentId,
    p_provider_payment_id: input.providerPaymentId ?? null,
  });
  if (cloud !== undefined) return { data: cloud, source: 'cloud' };
  return {
    data: simVerifyPayment(workspaceKey(ctx), input.paymentId, input.providerPaymentId ?? null),
    source: 'simulation',
  };
};

export const changeSubscriptionPlan = async (
  ctx: SubscriptionContext,
  input: ChangePlanInput
): Promise<SubscriptionResult> => {
  const cloud = await rpcOrUndefined(ctx, 'fn_change_subscription_plan', {
    p_plan_id: input.planId,
    p_billing_cycle: input.billingCycle,
    p_idempotency_key: input.idempotencyKey ?? null,
  });
  if (cloud !== undefined) return { data: cloud, source: 'cloud' };
  return {
    data: simChangePlan(workspaceKey(ctx), input.planId, input.billingCycle, input.idempotencyKey ?? null, ctx.ownerProfileId),
    source: 'simulation',
  };
};

export const cancelSubscription = async (ctx: SubscriptionContext): Promise<SubscriptionResult> => {
  const cloud = await rpcOrUndefined(ctx, 'fn_cancel_subscription');
  if (cloud !== undefined) return { data: cloud, source: 'cloud' };
  return { data: simCancel(workspaceKey(ctx)), source: 'simulation' };
};

// ---------------------------------------------------------------------------
// Phase 94 — owner billing invoices + notification preferences
// ---------------------------------------------------------------------------

/** Canonical notification defaults (mirrors `public.fn_notification_defaults`). */
export interface NotificationPreferences {
  lowStockAlerts: boolean;
  expiryAlerts: boolean;
  dailySalesSummary: boolean;
  paymentReminders: boolean;
  subscriptionRenewals: boolean;
  channelEmail: boolean;
  channelWhatsapp: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  lowStockAlerts: true,
  expiryAlerts: true,
  dailySalesSummary: false,
  paymentReminders: true,
  subscriptionRenewals: true,
  channelEmail: true,
  channelWhatsapp: false,
};

const simNotificationPrefs = new Map<string, NotificationPreferences>();

const simListInvoices = (key: string, limit: number) => {
  const workspace = getWorkspace(key);
  const planId = workspace.subscription?.plan_id ?? null;
  const planName = planId ? PLAN_CATALOGUE[planId]?.name ?? planId : null;
  return workspace.payments.slice(0, limit).map((payment) => ({
    id: payment.id,
    subscription_id: payment.subscription_id,
    plan_id: planId,
    plan_name: planName,
    billing_cycle: workspace.subscription?.billing_cycle ?? 'monthly',
    amount_inr: payment.amount_inr,
    currency: payment.currency,
    status: payment.status,
    provider: payment.provider,
    provider_order_id: payment.provider_order_id,
    provider_payment_id: payment.provider_payment_id,
    receipt_id: payment.receipt_id,
    failure_reason: null,
    created_at: payment.created_at,
    verified_at: payment.verified_at,
  }));
};

export const getSubscriptionPayments = async (
  ctx: SubscriptionContext,
  limit: number
): Promise<SubscriptionResult> => {
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 24, 1), 100);
  const cloud = await rpcOrUndefined(ctx, 'fn_get_subscription_payments', { p_limit: safeLimit });
  if (cloud !== undefined) return { data: cloud, source: 'cloud' };
  return { data: simListInvoices(workspaceKey(ctx), safeLimit), source: 'simulation' };
};

export const getNotificationPreferences = async (ctx: SubscriptionContext): Promise<SubscriptionResult> => {
  const cloud = await rpcOrUndefined(ctx, 'fn_get_notification_preferences');
  if (cloud !== undefined) return { data: cloud, source: 'cloud' };
  const stored = simNotificationPrefs.get(workspaceKey(ctx));
  return { data: { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(stored ?? {}) }, source: 'simulation' };
};

export const saveNotificationPreferences = async (
  ctx: SubscriptionContext,
  input: Partial<NotificationPreferences>
): Promise<SubscriptionResult> => {
  const cloud = await rpcOrUndefined(ctx, 'fn_save_notification_preferences', { p_prefs: input });
  if (cloud !== undefined) return { data: cloud, source: 'cloud' };

  const key = workspaceKey(ctx);
  const merged: NotificationPreferences = {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    ...(simNotificationPrefs.get(key) ?? {}),
    ...input,
  };
  simNotificationPrefs.set(key, merged);
  return { data: merged, source: 'simulation' };
};
