import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from './AuthContext';
import { getEffectiveUserAccess } from '../lib/permissions';
import {
  activateFreeSubscription,
  cancelSubscription as cancelSubscriptionService,
  clearPendingPlanChoice,
  getPendingPlanChoice,
  getSubscriptionEntitlements,
  fetchSubscription,
  setPendingPlanChoice,
  startPaidCheckout,
  verifySubscriptionPayment,
  type CheckoutSession,
  type PendingPlanChoice,
  type SubscriptionEntitlements,
  type SubscriptionIdentity,
  type SubscriptionPaymentRecord,
  type SubscriptionSnapshot,
} from '../services/subscriptionService';
import type { BillingCycle, SubscriptionPlanId } from '../config/subscriptionPlans';

interface SubscriptionContextType {
  subscription: SubscriptionSnapshot | null;
  entitlements: SubscriptionEntitlements;
  isLoading: boolean;
  error: string | null;
  /** The payment awaiting server verification (paid checkout flow). */
  pendingPayment: SubscriptionPaymentRecord | null;
  /** True when an owner must complete checkout before entering the dashboard. */
  needsCheckout: boolean;
  pendingPlan: PendingPlanChoice | null;
  refresh: () => Promise<void>;
  /** Existing customers (Settings → Billing): upgrade / downgrade / switch free. */
  choosePlan: (planId: SubscriptionPlanId, cycle: BillingCycle) => Promise<void>;
  /** Server-side verification + activation of the current pending payment. */
  confirmPayment: () => Promise<boolean>;
  /** Explicitly switch to Starter Free (allowed after a failed payment). */
  switchToFreePlan: () => Promise<void>;
  cancelCurrentSubscription: () => Promise<void>;
  clearError: () => void;
}

const SubscriptionContext = createContext<SubscriptionContextType | undefined>(undefined);

export const SubscriptionProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user, role, workerProfile, isLoading: isAuthLoading } = useAuth();

  const userAccess = getEffectiveUserAccess(role, workerProfile);
  const isOwnerAccount = userAccess.hasOwnerUiAccess;

  const identity: SubscriptionIdentity = useMemo(
    () => ({ storeId: workerProfile?.storeId ?? null, userId: user?.id ?? null }),
    [workerProfile?.storeId, user?.id]
  );
  const identityRef = useRef<SubscriptionIdentity>(identity);
  identityRef.current = identity;

  const [subscription, setSubscription] = useState<SubscriptionSnapshot | null>(null);
  const [pendingPayment, setPendingPayment] = useState<SubscriptionPaymentRecord | null>(null);
  const [pendingPlan, setPendingPlan] = useState<PendingPlanChoice | null>(() => getPendingPlanChoice());
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const reconcileRunRef = useRef<string | null>(null);

  const clearError = useCallback(() => setError(null), []);

  const refresh = useCallback(async () => {
    if (!user) {
      setSubscription(null);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const snapshot = await fetchSubscription(identityRef.current);
      setSubscription(snapshot);
    } catch (err: any) {
      setError(err?.message || 'Unable to load subscription.');
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  // Reconcile the plan picked on the landing page once the owner is signed in.
  useEffect(() => {
    if (isAuthLoading) return;
    if (!user) {
      setIsLoading(false);
      setSubscription(null);
      setPendingPayment(null);
      return;
    }

    const runKey = `${user.id}:${workerProfile?.storeId ?? 'no-store'}:${isOwnerAccount ? 'owner' : 'worker'}`;
    if (reconcileRunRef.current === runKey) return;
    reconcileRunRef.current = runKey;

    // Defer subscription activation until the user actually owns/belongs to a business workspace
    if (!workerProfile?.storeId) {
      setSubscription(null);
      setPendingPayment(null);
      setIsLoading(false);
      return;
    }

    let cancelled = false;

    const reconcile = async () => {
      setIsLoading(true);
      try {
        const existing = await fetchSubscription(identityRef.current);
        if (cancelled) return;

        // Workers never purchase — they simply inherit the owner's subscription.
        if (!isOwnerAccount) {
          setSubscription(existing);
          setPendingPlan(null);
          return;
        }

        const choice = getPendingPlanChoice();
        setPendingPlan(choice);

        if (choice) {
          if (choice.planId === 'free') {
            const activated = await activateFreeSubscription(identityRef.current);
            if (!cancelled) {
              setSubscription(activated);
              setPendingPayment(null);
            }
          } else {
            const session = await startPaidCheckout(identityRef.current, choice.planId, choice.cycle);
            if (!cancelled) {
              setSubscription(session.subscription);
              setPendingPayment(session.payment);
            }
          }
          clearPendingPlanChoice();
          setPendingPlan(null);
          return;
        }

        // New owner with no subscription yet → auto-activate Starter Free.
        if (!existing) {
          const activated = await activateFreeSubscription(identityRef.current);
          if (!cancelled) {
            setSubscription(activated);
            setPendingPayment(null);
          }
          return;
        }

        setSubscription(existing);
      } catch (err: any) {
        if (!cancelled) setError(err?.message || 'Unable to prepare your subscription.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void reconcile();

    return () => {
      cancelled = true;
    };
  }, [user, isAuthLoading, isOwnerAccount, workerProfile?.storeId]);

  const choosePlan = useCallback(
    async (planId: SubscriptionPlanId, cycle: BillingCycle) => {
      setError(null);
      setIsLoading(true);
      try {
        clearPendingPlanChoice();
        setPendingPlan(null);
        const session: CheckoutSession = await startPaidCheckout(identityRef.current, planId, cycle);
        setSubscription(session.subscription);
        setPendingPayment(session.payment.id ? session.payment : null);
      } catch (err: any) {
        setError(err?.message || 'Unable to start checkout.');
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const confirmPayment = useCallback(async (): Promise<boolean> => {
    if (!pendingPayment?.id) return false;
    setError(null);
    setIsLoading(true);
    try {
      const activated = await verifySubscriptionPayment(identityRef.current, pendingPayment.id);
      if (activated) {
        setSubscription(activated);
        setPendingPayment(null);
        return activated.status === 'active';
      }
      setError('Payment could not be verified. Please retry.');
      return false;
    } catch (err: any) {
      setError(err?.message || 'Payment verification failed.');
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [pendingPayment?.id]);

  const switchToFreePlan = useCallback(async () => {
    setError(null);
    setIsLoading(true);
    try {
      clearPendingPlanChoice();
      setPendingPlan(null);
      const activated = await activateFreeSubscription(identityRef.current);
      setSubscription(activated);
      setPendingPayment(null);
    } catch (err: any) {
      setError(err?.message || 'Unable to switch to Starter Free.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const cancelCurrentSubscription = useCallback(async () => {
    setError(null);
    setIsLoading(true);
    try {
      const next = await cancelSubscriptionService(identityRef.current);
      setSubscription(next);
      setPendingPayment(null);
    } catch (err: any) {
      setError(err?.message || 'Unable to cancel the subscription.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Persist a landing-page plan choice so it survives sign-up / sign-in / OAuth.
  const rememberPendingPlan = useCallback((choice: PendingPlanChoice) => {
    setPendingPlanChoice(choice);
    setPendingPlan(choice);
  }, []);

  const entitlements = useMemo(() => getSubscriptionEntitlements(subscription), [subscription]);

  const needsCheckout = Boolean(
    isOwnerAccount && subscription && subscription.status === 'pending_payment'
  );

  const value: SubscriptionContextType & { rememberPendingPlan: (choice: PendingPlanChoice) => void } = {
    subscription,
    entitlements,
    isLoading,
    error,
    pendingPayment,
    needsCheckout,
    pendingPlan,
    refresh,
    choosePlan,
    confirmPayment,
    switchToFreePlan,
    cancelCurrentSubscription,
    clearError,
    rememberPendingPlan,
  };

  return <SubscriptionContext.Provider value={value}>{children}</SubscriptionContext.Provider>;
};

export const useSubscription = () => {
  const context = useContext(SubscriptionContext);
  if (!context) {
    throw new Error('useSubscription must be used within a SubscriptionProvider');
  }
  return context as SubscriptionContextType & {
    rememberPendingPlan: (choice: PendingPlanChoice) => void;
  };
};
