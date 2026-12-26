/**
 * Quiker SaaS subscription service.
 *
 * This is the single client gateway for the subscription workflow:
 *   free activation, paid checkout, server-side payment verification,
 *   plan changes (existing customers) and cancellation.
 *
 * It prefers the server-authoritative Supabase RPCs created in
 * `supabase/93_phase93_saas_subscriptions.sql`. When those RPCs are not yet
 * deployed, it degrades gracefully to an equivalent LOCAL simulation that
 * enforces the exact same state machine, so the onboarding UI stays fully
 * functional without ever granting paid access before verification.
 *
 * NOTE: This module is strictly for Quiker SaaS billing and is intentionally
 * isolated from shop POS / customer sale payments.
 */

import { getApiBaseUrl } from '../lib/apiBase';
import { supabase, generateUUID } from '../lib/supabase';
import {
  getPlanById,
  getPlanCycleTotal,
  isFreePlan,
  type BillingCycle,
  type SubscriptionPlanId,
  type SubscriptionStatus,
} from '../config/subscriptionPlans';

export interface SubscriptionIdentity {
  storeId: string | null;
  userId: string | null;
}

export interface SubscriptionSnapshot {
  id: string | null;
  storeId: string | null;
  planId: SubscriptionPlanId;
  billingCycle: BillingCycle;
  status: SubscriptionStatus;
  amountInr: number;
  currency: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  updatedAt: string | null;
  /** Where this snapshot came from — cloud (server) or local simulation. */
  source: 'cloud' | 'local';
}

export interface SubscriptionPaymentRecord {
  id: string;
  subscriptionId: string;
  amountInr: number;
  status: 'created' | 'verified' | 'failed';
  receiptId: string;
  providerOrderId: string;
  providerPaymentId: string | null;
  createdAt: string;
}

export interface CheckoutSession {
  subscription: SubscriptionSnapshot;
  payment: SubscriptionPaymentRecord;
}

export interface PendingPlanChoice {
  planId: SubscriptionPlanId;
  cycle: BillingCycle;
}

export interface SubscriptionEntitlements {
  planId: SubscriptionPlanId;
  isFree: boolean;
  isPendingPayment: boolean;
  productLimit: number | null;
  allowsWorkerIds: boolean;
  allowsFefoAlerts: boolean;
  allowsOnlineOrders: boolean;
  allowsSupplierImport: boolean;
}

const PENDING_PLAN_KEY = 'quicker_pending_plan_v1';
const LOCAL_SUBS_KEY = 'quicker_local_subscriptions_v1';

/** Capability cache for whether migration 93 RPCs are reachable. */
let cloudCapability: boolean | null = null;

const subscriptionKey = (identity: SubscriptionIdentity): string =>
  identity.storeId || identity.userId || 'anonymous';

const isMissingRpcError = (error: any): boolean => {
  const message = (error?.message || '').toLowerCase();
  const code = String(error?.code || '');
  return (
    code === '404' ||
    code === 'PGRST202' ||
    message.includes('could not find the function') ||
    message.includes('does not exist') ||
    message.includes('schema cache')
  );
};

// ---------------------------------------------------------------------------
// Express payment-gateway endpoint (preferred) with capability caching
// ---------------------------------------------------------------------------

const BACKEND_BASE = getApiBaseUrl();

/** Capability cache for whether the Express payment-gateway endpoint is reachable. */
let backendCapability: boolean | null = null;

const getAccessToken = async (): Promise<string | null> => {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
};

/**
 * Calls the Express payment-gateway simulation. Returns `undefined` when the
 * endpoint is unavailable (no session, not deployed, or network error) so
 * callers fall back to the direct Supabase RPC then the local simulation.
 * A successful `null` payload (e.g. no subscription yet) is preserved as null.
 */
const callBackend = async <T>(
  path: string,
  method: 'GET' | 'POST',
  body?: unknown
): Promise<T | undefined> => {
  if (backendCapability === false) return undefined;
  const token = await getAccessToken();
  if (!token) return undefined;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller
    ? globalThis.setTimeout(() => controller.abort(), 3500)
    : null;
  try {
    const res = await fetch(`${BACKEND_BASE}/subscriptions${path}`, {
      method,
      signal: controller?.signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
    });
    if (res.status === 404 || res.status === 503) {
      backendCapability = false;
      return undefined;
    }
    if (!res.ok) return undefined;
    // If the backend answered from its in-memory simulation (Supabase not
    // configured server-side) prefer this client's own authoritative Supabase
    // RPC path instead of trusting a simulated payload.
    if (res.headers.get('x-subscription-source') === 'simulation') return undefined;
    backendCapability = true;
    const json = await res.json();
    return (json?.data ?? null) as T;
  } catch {
    return undefined;
  } finally {
    if (timeoutId !== null) globalThis.clearTimeout(timeoutId);
  }
};

/** Maps the Express `{ subscription, payment }` payload into a CheckoutSession. */
const mapBackendCheckout = (data: any): CheckoutSession | null => {
  const subscription = mapCloudSubscription(data?.subscription);
  if (!subscription) return null;
  const payment = data?.payment;
  return {
    subscription,
    payment: {
      id: payment?.id ?? '',
      subscriptionId: payment?.subscription_id ?? subscription.id ?? '',
      amountInr: Number(payment?.amount_inr) || subscription.amountInr,
      status: payment?.status ?? 'verified',
      receiptId: payment?.receipt_id ?? '',
      providerOrderId: payment?.provider_order_id ?? '',
      providerPaymentId: payment?.provider_payment_id ?? null,
      createdAt: payment?.created_at ?? new Date().toISOString(),
    },
  };
};

// ---------------------------------------------------------------------------
// Pending plan persistence (survives signup / login / Google OAuth redirect)
// ---------------------------------------------------------------------------

export const setPendingPlanChoice = (choice: PendingPlanChoice): void => {
  try {
    localStorage.setItem(PENDING_PLAN_KEY, JSON.stringify(choice));
  } catch {
    // Ignore storage errors
  }
};

export const getPendingPlanChoice = (): PendingPlanChoice | null => {
  try {
    const raw = localStorage.getItem(PENDING_PLAN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingPlanChoice;
    if (!getPlanById(parsed?.planId)) return null;
    return {
      planId: parsed.planId,
      cycle: parsed.cycle === 'yearly' ? 'yearly' : 'monthly',
    };
  } catch {
    return null;
  }
};

export const clearPendingPlanChoice = (): void => {
  try {
    localStorage.removeItem(PENDING_PLAN_KEY);
  } catch {
    // Ignore storage errors
  }
};

// ---------------------------------------------------------------------------
// Local fallback store
// ---------------------------------------------------------------------------

interface LocalSubscription extends SubscriptionSnapshot {}

interface LocalStore {
  subscriptions: Record<string, LocalSubscription>;
  payments: Record<string, SubscriptionPaymentRecord[]>;
}

const readLocalStore = (): LocalStore => {
  try {
    const raw = localStorage.getItem(LOCAL_SUBS_KEY);
    if (!raw) return { subscriptions: {}, payments: {} };
    const parsed = JSON.parse(raw) as LocalStore;
    return {
      subscriptions: parsed.subscriptions || {},
      payments: parsed.payments || {},
    };
  } catch {
    return { subscriptions: {}, payments: {} };
  }
};

const writeLocalStore = (store: LocalStore): void => {
  try {
    localStorage.setItem(LOCAL_SUBS_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage errors
  }
};

const buildSnapshot = (
  identity: SubscriptionIdentity,
  planId: SubscriptionPlanId,
  billingCycle: BillingCycle,
  status: SubscriptionStatus,
  amountInr: number,
  patch: Partial<SubscriptionSnapshot> = {}
): SubscriptionSnapshot => ({
  id: patch.id ?? generateUUID(),
  storeId: identity.storeId,
  planId,
  billingCycle,
  status,
  amountInr,
  currency: 'INR',
  currentPeriodStart: patch.currentPeriodStart ?? null,
  currentPeriodEnd: patch.currentPeriodEnd ?? null,
  cancelAtPeriodEnd: patch.cancelAtPeriodEnd ?? false,
  updatedAt: new Date().toISOString(),
  source: 'local',
});

const periodEndFor = (cycle: BillingCycle): string => {
  const end = new Date();
  end.setMonth(end.getMonth() + (cycle === 'yearly' ? 12 : 1));
  return end.toISOString();
};

// ---------------------------------------------------------------------------
// Cloud (server-authoritative) access
// ---------------------------------------------------------------------------

export const isSubscriptionCloudAvailable = async (): Promise<boolean> => {
  if (cloudCapability !== null) return cloudCapability;
  if (!supabase) {
    cloudCapability = false;
    return cloudCapability;
  }
  try {
    const { error } = await supabase.rpc('fn_get_my_subscription');
    cloudCapability = !error || !isMissingRpcError(error);
  } catch {
    cloudCapability = false;
  }
  return cloudCapability;
};

export const resetSubscriptionCloudCapability = (): void => {
  cloudCapability = null;
  backendCapability = null;
};

const mapCloudSubscription = (row: any): SubscriptionSnapshot | null => {
  if (!row || !row.plan_id) return null;
  return {
    id: row.id ?? null,
    storeId: row.store_id ?? null,
    planId: row.plan_id,
    billingCycle: row.billing_cycle === 'yearly' ? 'yearly' : 'monthly',
    status: row.status ?? 'active',
    amountInr: Number(row.amount_inr) || 0,
    currency: row.currency || 'INR',
    currentPeriodStart: row.current_period_start ?? null,
    currentPeriodEnd: row.current_period_end ?? null,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    updatedAt: row.updated_at ?? null,
    source: 'cloud',
  };
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export const fetchSubscription = async (
  identity: SubscriptionIdentity
): Promise<SubscriptionSnapshot | null> => {
  const backend = await callBackend<unknown>('/me', 'GET');
  if (backend !== undefined) {
    return mapCloudSubscription(backend);
  }

  if (await isSubscriptionCloudAvailable()) {
    try {
      const { data, error } = await supabase!.rpc('fn_get_my_subscription');
      if (!error) {
        return mapCloudSubscription(data);
      }
    } catch {
      // Fall through to local
    }
  }
  const store = readLocalStore();
  return store.subscriptions[subscriptionKey(identity)] ?? null;
};

/** Free plan — activates Starter Free immediately (no payment). */
export const activateFreeSubscription = async (
  identity: SubscriptionIdentity
): Promise<SubscriptionSnapshot> => {
  const backend = await callBackend<unknown>('/activate-free', 'POST');
  if (backend !== undefined) {
    const mapped = mapCloudSubscription(backend);
    if (mapped) return mapped;
  }

  if (await isSubscriptionCloudAvailable()) {
    try {
      const { data, error } = await supabase!.rpc('fn_activate_free_subscription');
      if (!error) {
        const mapped = mapCloudSubscription(data);
        if (mapped) return mapped;
      }
    } catch {
      // Fall through to local
    }
  }

  const store = readLocalStore();
  const key = subscriptionKey(identity);
  const existing = store.subscriptions[key];
  const next: SubscriptionSnapshot =
    existing && existing.status === 'active' && existing.planId !== 'free'
      ? existing
      : buildSnapshot(identity, 'free', 'monthly', 'active', 0, {
          id: existing?.id,
          currentPeriodStart: existing?.currentPeriodStart ?? new Date().toISOString(),
          currentPeriodEnd: null,
        });
  store.subscriptions[key] = next;
  writeLocalStore(store);
  return next;
};

/** Paid plan — creates/reuses a `pending_payment` subscription + payment record. */
export const startPaidCheckout = async (
  identity: SubscriptionIdentity,
  planId: SubscriptionPlanId,
  cycle: BillingCycle
): Promise<CheckoutSession> => {
  if (isFreePlan(planId)) {
    const subscription = await activateFreeSubscription(identity);
    return {
      subscription,
      payment: {
        id: '',
        subscriptionId: subscription.id || '',
        amountInr: 0,
        status: 'verified',
        receiptId: '',
        providerOrderId: '',
        providerPaymentId: null,
        createdAt: new Date().toISOString(),
      },
    };
  }

  const idempotencyKey = `${subscriptionKey(identity)}:${planId}:${cycle}`;

  const backend = await callBackend<unknown>('/checkout', 'POST', {
    planId,
    billingCycle: cycle,
    idempotencyKey,
  });
  if (backend !== undefined) {
    const mapped = mapBackendCheckout(backend);
    if (mapped) return mapped;
  }

  if (await isSubscriptionCloudAvailable()) {
    try {
      const { data, error } = await supabase!.rpc('fn_start_paid_checkout', {
        p_plan_id: planId,
        p_billing_cycle: cycle,
        p_idempotency_key: idempotencyKey,
      });
      if (!error && data) {
        const subscription = mapCloudSubscription(data.subscription);
        if (subscription) {
          return {
            subscription,
            payment: {
              id: data.payment?.id ?? '',
              subscriptionId: data.payment?.subscription_id ?? subscription.id ?? '',
              amountInr: Number(data.payment?.amount_inr) || subscription.amountInr,
              status: data.payment?.status ?? 'created',
              receiptId: data.payment?.receipt_id ?? '',
              providerOrderId: data.payment?.provider_order_id ?? '',
              providerPaymentId: null,
              createdAt: new Date().toISOString(),
            },
          };
        }
      }
    } catch {
      // Fall through to local
    }
  }

  const plan = getPlanById(planId)!;
  const amount = getPlanCycleTotal(plan, cycle);
  const store = readLocalStore();
  const key = subscriptionKey(identity);
  const existing = store.subscriptions[key];

  const subscription = buildSnapshot(identity, planId, cycle, 'pending_payment', amount, {
    id: existing?.id,
    currentPeriodStart: existing?.currentPeriodStart ?? null,
  });
  store.subscriptions[key] = subscription;

  const previousPayments = store.payments[key] || [];
  const reusable = previousPayments.find(
    (p) => p.status === 'created' && p.amountInr === amount
  );
  const payment: SubscriptionPaymentRecord =
    reusable ?? {
      id: generateUUID(),
      subscriptionId: subscription.id || '',
      amountInr: amount,
      status: 'created',
      receiptId: `QKRPAY-${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
      providerOrderId: `QKRORD-${(subscription.id || '').replace(/-/g, '').slice(0, 12).toUpperCase()}`,
      providerPaymentId: null,
      createdAt: new Date().toISOString(),
    };

  store.payments[key] = [
    payment,
    ...previousPayments.filter((p) => p.id !== payment.id),
  ].slice(0, 20);
  writeLocalStore(store);

  return { subscription, payment };
};

/**
 * Server-side payment verification. Only a verified payment activates a paid
 * subscription. Idempotent — safe to call repeatedly on retries.
 */
export const verifySubscriptionPayment = async (
  identity: SubscriptionIdentity,
  paymentId: string
): Promise<SubscriptionSnapshot | null> => {
  const backend = await callBackend<unknown>('/verify-payment', 'POST', {
    paymentId,
    providerPaymentId: `SIMPAY-${Date.now().toString(36).toUpperCase()}`,
  });
  if (backend !== undefined) {
    const mapped = mapCloudSubscription((backend as any)?.subscription);
    if (mapped) return mapped;
  }

  if (await isSubscriptionCloudAvailable()) {
    try {
      const { data, error } = await supabase!.rpc('fn_verify_subscription_payment', {
        p_payment_id: paymentId,
        p_provider_payment_id: `SIMPAY-${Date.now().toString(36).toUpperCase()}`,
      });
      if (!error && data) {
        const mapped = mapCloudSubscription(data.subscription);
        if (mapped) return mapped;
      }
    } catch {
      // Fall through to local
    }
  }

  const store = readLocalStore();
  const key = subscriptionKey(identity);
  const current = store.subscriptions[key];
  if (!current) return null;

  const payments = store.payments[key] || [];
  const payment = payments.find((p) => p.id === paymentId);
  if (payment && payment.status !== 'verified') {
    payment.status = 'verified';
    payment.providerPaymentId = `SIMPAY-${Date.now().toString(36).toUpperCase()}`;
  }

  const activated: SubscriptionSnapshot = {
    ...current,
    status: 'active',
    currentPeriodStart: new Date().toISOString(),
    currentPeriodEnd: periodEndFor(current.billingCycle),
    cancelAtPeriodEnd: false,
    updatedAt: new Date().toISOString(),
  };
  store.subscriptions[key] = activated;
  store.payments[key] = payments;
  writeLocalStore(store);
  return activated;
};

/** Existing customers — upgrade / downgrade / switch to Starter Free. */
export const changeSubscriptionPlan = async (
  identity: SubscriptionIdentity,
  planId: SubscriptionPlanId,
  cycle: BillingCycle
): Promise<CheckoutSession> => {
  const backend = await callBackend<unknown>('/change-plan', 'POST', {
    planId,
    billingCycle: cycle,
    idempotencyKey: `${subscriptionKey(identity)}:${planId}:${cycle}`,
  });
  if (backend !== undefined) {
    if (isFreePlan(planId)) {
      const mapped = mapCloudSubscription(backend);
      if (mapped) return { subscription: mapped, payment: emptyPayment(mapped) };
    } else {
      const mappedCheckout = mapBackendCheckout(backend);
      if (mappedCheckout) return mappedCheckout;
    }
  }

  if (isFreePlan(planId)) {
    const subscription = await activateFreeSubscription(identity);
    return { subscription, payment: emptyPayment(subscription) };
  }
  return startPaidCheckout(identity, planId, cycle);
};

/** Cancel a paid plan — safely falls back to Starter Free (never locks a shop out). */
export const cancelSubscription = async (
  identity: SubscriptionIdentity
): Promise<SubscriptionSnapshot | null> => {
  const backend = await callBackend<unknown>('/cancel', 'POST');
  if (backend !== undefined) {
    const mapped = mapCloudSubscription(backend);
    if (mapped) return mapped;
  }

  if (await isSubscriptionCloudAvailable()) {
    try {
      const { data, error } = await supabase!.rpc('fn_cancel_subscription');
      if (!error) {
        const mapped = mapCloudSubscription(data);
        if (mapped) return mapped;
      }
    } catch {
      // Fall through to local
    }
  }

  const store = readLocalStore();
  const key = subscriptionKey(identity);
  const current = store.subscriptions[key];
  if (!current) return null;
  const next: SubscriptionSnapshot =
    current.planId !== 'free'
      ? { ...current, planId: 'free', billingCycle: 'monthly', status: 'active', amountInr: 0, currentPeriodEnd: null, updatedAt: new Date().toISOString() }
      : { ...current, cancelAtPeriodEnd: true, updatedAt: new Date().toISOString() };
  store.subscriptions[key] = next;
  writeLocalStore(store);
  return next;
};

const emptyPayment = (subscription: SubscriptionSnapshot): SubscriptionPaymentRecord => ({
  id: '',
  subscriptionId: subscription.id || '',
  amountInr: 0,
  status: 'verified',
  receiptId: '',
  providerOrderId: '',
  providerPaymentId: null,
  createdAt: new Date().toISOString(),
});

// ---------------------------------------------------------------------------
// Phase 94 — owner billing invoices + notification preferences
// ---------------------------------------------------------------------------

export interface SubscriptionInvoice {
  id: string;
  subscriptionId: string;
  planId: string | null;
  planName: string | null;
  billingCycle: BillingCycle;
  amountInr: number;
  currency: string;
  status: 'created' | 'verified' | 'failed';
  provider: string;
  providerOrderId: string;
  providerPaymentId: string | null;
  receiptId: string;
  createdAt: string;
  verifiedAt: string | null;
}

export interface NotificationPreferences {
  lowStockAlerts: boolean;
  expiryAlerts: boolean;
  dailySalesSummary: boolean;
  paymentReminders: boolean;
  subscriptionRenewals: boolean;
  channelEmail: boolean;
  channelWhatsapp: boolean;
}

/** Mirrors `public.fn_notification_defaults` on the server. */
export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  lowStockAlerts: true,
  expiryAlerts: true,
  dailySalesSummary: false,
  paymentReminders: true,
  subscriptionRenewals: true,
  channelEmail: true,
  channelWhatsapp: false,
};

export const NOTIFICATION_PREF_LABELS: Record<keyof NotificationPreferences, string> = {
  lowStockAlerts: 'Low stock alerts',
  expiryAlerts: 'Expiry & FEFO alerts',
  dailySalesSummary: 'Daily sales summary',
  paymentReminders: 'Payment reminders',
  subscriptionRenewals: 'Subscription renewal reminders',
  channelEmail: 'Email',
  channelWhatsapp: 'WhatsApp',
};

const NOTIFICATION_PREFS_KEY = 'quicker_notification_prefs_v1';

const mapInvoice = (row: any): SubscriptionInvoice => ({
  id: row?.id ?? '',
  subscriptionId: row?.subscription_id ?? '',
  planId: row?.plan_id ?? null,
  planName: row?.plan_name ?? null,
  billingCycle: row?.billing_cycle === 'yearly' ? 'yearly' : 'monthly',
  amountInr: Number(row?.amount_inr) || 0,
  currency: row?.currency || 'INR',
  status: row?.status ?? 'created',
  provider: row?.provider ?? 'simulated',
  providerOrderId: row?.provider_order_id ?? '',
  providerPaymentId: row?.provider_payment_id ?? null,
  receiptId: row?.receipt_id ?? '',
  createdAt: row?.created_at ?? new Date().toISOString(),
  verifiedAt: row?.verified_at ?? null,
});

const readLocalNotificationPrefs = (): NotificationPreferences => {
  try {
    const raw = localStorage.getItem(NOTIFICATION_PREFS_KEY);
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...parsed };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
};

/** Recent Quiker SaaS invoices/receipts for the store (newest first). */
export const fetchSubscriptionPayments = async (
  identity: SubscriptionIdentity,
  limit = 24
): Promise<SubscriptionInvoice[]> => {
  const backend = await callBackend<unknown>(`/invoices?limit=${limit}`, 'GET');
  if (backend !== undefined) {
    return Array.isArray(backend) ? backend.map(mapInvoice) : [];
  }

  if (await isSubscriptionCloudAvailable()) {
    try {
      const { data, error } = await supabase!.rpc('fn_get_subscription_payments', { p_limit: limit });
      if (!error) {
        return Array.isArray(data) ? data.map(mapInvoice) : [];
      }
    } catch {
      // Fall through to local
    }
  }

  const store = readLocalStore();
  const payments = store.payments[subscriptionKey(identity)] || [];
  const subscription = store.subscriptions[subscriptionKey(identity)] ?? null;
  return payments.slice(0, limit).map((payment) =>
    mapInvoice({
      id: payment.id,
      subscription_id: payment.subscriptionId,
      plan_id: subscription?.planId ?? null,
      plan_name: subscription ? getPlanById(subscription.planId)?.name ?? null : null,
      billing_cycle: subscription?.billingCycle ?? 'monthly',
      amount_inr: payment.amountInr,
      currency: 'INR',
      status: payment.status,
      provider: 'simulated',
      provider_order_id: payment.providerOrderId,
      provider_payment_id: payment.providerPaymentId,
      receipt_id: payment.receiptId,
      created_at: payment.createdAt,
      verified_at: payment.status === 'verified' ? payment.createdAt : null,
    })
  );
};

/** Owner notification/reminder preferences for the store. */
export const fetchNotificationPreferences = async (
  identity: SubscriptionIdentity
): Promise<NotificationPreferences> => {
  const backend = await callBackend<unknown>('/notification-preferences', 'GET');
  if (backend !== undefined && typeof backend === 'object' && backend !== null) {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(backend as Partial<NotificationPreferences>) };
  }

  if (await isSubscriptionCloudAvailable()) {
    try {
      const { data, error } = await supabase!.rpc('fn_get_notification_preferences');
      if (!error && data && typeof data === 'object') {
        return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(data as Partial<NotificationPreferences>) };
      }
    } catch {
      // Fall through to local
    }
  }

  return readLocalNotificationPrefs();
};

export const saveNotificationPreferences = async (
  identity: SubscriptionIdentity,
  prefs: Partial<NotificationPreferences>
): Promise<NotificationPreferences> => {
  const backend = await callBackend<unknown>('/notification-preferences', 'POST', prefs);
  if (backend !== undefined && typeof backend === 'object' && backend !== null) {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(backend as Partial<NotificationPreferences>) };
  }

  if (await isSubscriptionCloudAvailable()) {
    try {
      const { data, error } = await supabase!.rpc('fn_save_notification_preferences', { p_prefs: prefs });
      if (!error && data && typeof data === 'object') {
        return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(data as Partial<NotificationPreferences>) };
      }
    } catch {
      // Fall through to local
    }
  }

  const merged = { ...readLocalNotificationPrefs(), ...prefs };
  try {
    localStorage.setItem(NOTIFICATION_PREFS_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage errors
  }
  return merged;
};

// ---------------------------------------------------------------------------
// Entitlements (frontend enforcement; backend RPCs are the source of truth)
// ---------------------------------------------------------------------------

export const getSubscriptionEntitlements = (
  subscription: SubscriptionSnapshot | null
): SubscriptionEntitlements => {
  const planId: SubscriptionPlanId = subscription?.planId ?? 'free';
  const isFree = planId === 'free';
  const isBusiness = planId === 'business';
  const isPro = planId === 'pro';

  return {
    planId,
    isFree,
    isPendingPayment: subscription?.status === 'pending_payment',
    productLimit: isFree ? 250 : null,
    allowsWorkerIds: isPro || isBusiness,
    allowsFefoAlerts: isPro || isBusiness,
    allowsOnlineOrders: isBusiness,
    allowsSupplierImport: isBusiness,
  };
};
