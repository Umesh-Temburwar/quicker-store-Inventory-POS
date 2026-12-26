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
import { resolveSmartPostLoginRoute } from '../lib/workspaceRouting';
import {
  acceptBusinessInvitation,
  createBusinessWorkspace,
  fetchMyWorkspaces,
  getStoredLastWorkspace,
  invalidateWorkspaceCache,
  isChecklistDismissedLocal,
  readCachedWorkspaceEnvelope,
  saveOnboardingDraft,
  setChecklistDismissedLocal,
  switchActiveWorkspaceServer,
  updateBusinessSettings,
} from '../services/workspaceService';
import { fetchActiveStoreProfile, clearCachedActiveStoreProfile } from '../services/storeProfileService';
import { clearCategoriesCache } from '../services/categoryService';
import { clearBannersCache } from '../services/bannerService';
import { clearStateCatalogueCache } from '../lib/barcodeService';
import { hasActivePosCartForStore } from '../utils/posScannerUtils';
import type {
  OnboardingDraftRecord,
  OnboardingPayload,
  PendingInvitationSummary,
  SmartRouteDecision,
  WorkspaceBranch,
  WorkspaceSummary,
  WorkspacesEnvelope,
} from '../types/workspace';

export type WorkspaceScreenMode =
  | 'auto'
  | 'onboarding_welcome'
  | 'onboarding_wizard'
  | 'workspaces'
  | 'branch_select'
  | 'dashboard';

interface WorkspaceContextType {
  envelope: WorkspacesEnvelope | null;
  workspaces: WorkspaceSummary[];
  activeWorkspace: WorkspaceSummary | null;
  activeBranch: WorkspaceBranch | null;
  draft: OnboardingDraftRecord | null;
  pendingInvitations: PendingInvitationSummary[];
  routeDecision: SmartRouteDecision | null;
  screenMode: WorkspaceScreenMode;
  isLoadingWorkspaces: boolean;
  isSwitching: boolean;
  showGettingStartedChecklist: boolean;
  setScreenMode: (mode: WorkspaceScreenMode) => void;
  openOnboardingWizard: (resume?: boolean) => void;
  openWorkspacesPage: () => void;
  openBranchSelector: () => void;
  refreshWorkspaces: (force?: boolean) => Promise<void>;
  switchWorkspace: (storeId: string, branchId?: string | null) => Promise<{ success: boolean; error?: string }>;
  switchBranch: (branchId: string) => Promise<{ success: boolean; error?: string }>;
  saveDraft: (params: {
    draftId?: string | null;
    currentStep: number;
    completedSteps: number[];
    payload: Partial<OnboardingPayload>;
    idempotencyKey: string;
  }) => Promise<OnboardingDraftRecord | null>;
  completeOnboarding: (
    payload: OnboardingPayload,
    idempotencyKey: string,
    draftId?: string | null
  ) => Promise<{ success: boolean; storeId?: string; error?: string }>;
  acceptInvitation: (token: string) => Promise<{ success: boolean; error?: string }>;
  dismissGettingStartedChecklist: () => Promise<void>;
  isModuleEnabled: (kind: 'inventory' | 'business', key: string) => boolean;
}

const WorkspaceContext = createContext<WorkspaceContextType | undefined>(undefined);

const syncRouteHash = (path: string) => {
  if (typeof window === 'undefined') return;
  try {
    if (path === '/onboarding/business' || path === '/workspaces') {
      window.history.replaceState(null, '', path);
    } else if (
      window.location.pathname === '/onboarding/business' ||
      window.location.pathname === '/workspaces'
    ) {
      window.history.replaceState(null, '', '/');
    }
  } catch {
    // ignore history errors
  }
};

export const WorkspaceProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user, role, workerProfile, isLoading: isAuthLoading } = useAuth();
  const userAccess = getEffectiveUserAccess(role, workerProfile);
  const isWorkerAccount = userAccess.isWorkerAccount;

  const [envelope, setEnvelope] = useState<WorkspacesEnvelope | null>(null);
  const [activeStoreId, setActiveStoreId] = useState<string | null>(null);
  const [activeBranchId, setActiveBranchId] = useState<string | null>(null);
  const [screenMode, setScreenModeState] = useState<WorkspaceScreenMode>('auto');
  const [isLoadingWorkspaces, setIsLoadingWorkspaces] = useState<boolean>(false);
  const [isSwitching, setIsSwitching] = useState<boolean>(false);
  const [justCreatedStoreId, setJustCreatedStoreId] = useState<string | null>(null);
  const [checklistHiddenFor, setChecklistHiddenFor] = useState<Record<string, boolean>>({});
  const fetchedUserRef = useRef<string | null>(null);

  const setScreenMode = useCallback((mode: WorkspaceScreenMode) => {
    setScreenModeState(mode);
    if (mode === 'onboarding_welcome' || mode === 'onboarding_wizard') {
      syncRouteHash('/onboarding/business');
    } else if (mode === 'workspaces') {
      syncRouteHash('/workspaces');
    } else if (mode === 'dashboard') {
      syncRouteHash('/');
    }
  }, []);

  const loadWorkspaces = useCallback(
    async (force = false) => {
      if (!user?.id) {
        setEnvelope(null);
        setActiveStoreId(null);
        setActiveBranchId(null);
        setScreenModeState('auto');
        setIsLoadingWorkspaces(false);
        return;
      }

      setIsLoadingWorkspaces(true);
      try {
        const env = await fetchMyWorkspaces(user.id, force);
        setEnvelope(env);

        const last = getStoredLastWorkspace(user.id);
        const pathHint =
          typeof window !== 'undefined' ? window.location.pathname.replace(/\/+$/, '') : '';
        const decision = resolveSmartPostLoginRoute({
          envelope: env,
          isWorkerAccount,
          lastUsedStoreId: last.storeId,
          lastUsedBranchId: last.branchId,
        });

        if (decision.targetStoreId) {
          setActiveStoreId(decision.targetStoreId);
        } else if (env.active_store_id) {
          setActiveStoreId(env.active_store_id);
        }
        if (decision.targetBranchId) {
          setActiveBranchId(decision.targetBranchId);
        } else if (env.active_branch_id) {
          setActiveBranchId(env.active_branch_id);
        }

        // Honor explicit direct URL navigation safely when authorized
        if (pathHint === '/workspaces' && !isWorkerAccount && env.workspaces.length > 0) {
          setScreenModeState('workspaces');
        } else if (pathHint === '/onboarding/business' && !isWorkerAccount) {
          setScreenModeState(env.draft ? 'onboarding_wizard' : 'onboarding_welcome');
        }
      } catch (err) {
        console.warn('Workspace load warning:', err instanceof Error ? err.message : 'Unknown error');
        setEnvelope((prev) =>
          prev && prev.user_id === user.id
            ? prev
            : {
                user_id: user.id,
                is_super_admin: false,
                active_store_id: null,
                active_branch_id: null,
                profile_role: isWorkerAccount ? 'Cashier' : 'Owner',
                workspaces: [],
                draft: null,
                pending_invitations: [],
              }
        );
      } finally {
        setIsLoadingWorkspaces(false);
      }
    },
    [user?.id, isWorkerAccount]
  );

  useEffect(() => {
    if (isAuthLoading) return;
    if (!user?.id) {
      const prevUid = fetchedUserRef.current;
      fetchedUserRef.current = null;
      invalidateWorkspaceCache(prevUid || undefined);
      setEnvelope(null);
      setActiveStoreId(null);
      setActiveBranchId(null);
      setScreenModeState('auto');
      setJustCreatedStoreId(null);
      return;
    }
    if (fetchedUserRef.current === user.id) return;
    fetchedUserRef.current = user.id;

    // Hydrate immediately from per-user cache so refreshes never flash a blank loader
    const cached = readCachedWorkspaceEnvelope(user.id);
    if (cached) {
      setEnvelope(cached);
      const last = getStoredLastWorkspace(user.id);
      const decision = resolveSmartPostLoginRoute({
        envelope: cached,
        isWorkerAccount,
        lastUsedStoreId: last.storeId,
        lastUsedBranchId: last.branchId,
      });
      if (decision.targetStoreId || cached.active_store_id) {
        setActiveStoreId(decision.targetStoreId || cached.active_store_id);
      }
      if (decision.targetBranchId || cached.active_branch_id) {
        setActiveBranchId(decision.targetBranchId || cached.active_branch_id);
      }
      void loadWorkspaces(true);
    } else {
      void loadWorkspaces(false);
    }
  }, [user?.id, isAuthLoading, isWorkerAccount, loadWorkspaces]);

  const workspaces = useMemo(() => envelope?.workspaces ?? [], [envelope]);

  const routeDecision = useMemo<SmartRouteDecision | null>(() => {
    if (!envelope || !user?.id) return null;
    const last = getStoredLastWorkspace(user.id);
    return resolveSmartPostLoginRoute({
      envelope,
      isWorkerAccount,
      requestedStoreId: screenMode === 'dashboard' ? activeStoreId : undefined,
      requestedBranchId: screenMode === 'dashboard' ? activeBranchId : undefined,
      lastUsedStoreId: last.storeId,
      lastUsedBranchId: last.branchId,
    });
  }, [envelope, user?.id, isWorkerAccount, screenMode, activeStoreId, activeBranchId]);

  const activeWorkspace = useMemo<WorkspaceSummary | null>(() => {
    if (workspaces.length === 0) return null;
    const id = activeStoreId || routeDecision?.targetStoreId || envelope?.active_store_id;
    return workspaces.find((w) => w.store_id === id) || workspaces[0] || null;
  }, [workspaces, activeStoreId, routeDecision?.targetStoreId, envelope?.active_store_id]);

  const activeBranch = useMemo<WorkspaceBranch | null>(() => {
    if (!activeWorkspace) return null;
    const branches = activeWorkspace.branches || [];
    if (branches.length === 0) return null;
    const id = activeBranchId || routeDecision?.targetBranchId || activeWorkspace.default_branch_id;
    return branches.find((b) => b.id === id) || branches.find((b) => b.is_default) || branches[0];
  }, [activeWorkspace, activeBranchId, routeDecision?.targetBranchId]);

  const refreshWorkspaces = useCallback(async (force = true) => {
    await loadWorkspaces(force);
  }, [loadWorkspaces]);

  const switchWorkspace = useCallback(
    async (storeId: string, branchId?: string | null) => {
      if (!user?.id) return { success: false, error: 'Not signed in.' };
      if (
        activeStoreId &&
        activeStoreId !== storeId &&
        hasActivePosCartForStore(activeStoreId) &&
        typeof window !== 'undefined' &&
        typeof window.confirm === 'function'
      ) {
        const proceed = window.confirm(
          'You have an active POS draft bill in this workspace. It stays saved under this workspace only and will not carry over to another workspace. Switch workspace anyway?'
        );
        if (!proceed) {
          return { success: false, error: 'Workspace switch cancelled to preserve active draft bill.' };
        }
      }
      setIsSwitching(true);
      try {
        const res = await switchActiveWorkspaceServer(user.id, storeId, branchId);
        if (!res.success) return { success: false, error: res.error };

        // Clear stale tenant caches so zero data leaks across businesses
        clearCachedActiveStoreProfile();
        clearCategoriesCache();
        clearBannersCache();
        // PHASE 110 — drop any state-catalogue cache so no cross-state results
        // can survive a switch from e.g. Maharashtra to Gujarat.
        clearStateCatalogueCache();
        try {
          [
            'yd_products',
            'yd_batches',
            'yd_sales',
            'yd_purchases',
            'yd_damages',
            'yd_customers',
            'yd_udhar_transactions',
            'yd_expenses',
            'yd_returns',
            'yd_supplier_returns',
            'yd_admin_activities',
          ].forEach((k) => localStorage.removeItem(k));
        } catch {
          // ignore storage errors
        }

        setActiveStoreId(storeId);
        const resolvedBranch =
          typeof res.data?.branch_id === 'string' ? res.data.branch_id : branchId ?? null;
        setActiveBranchId(resolvedBranch);
        await fetchActiveStoreProfile(storeId);
        await loadWorkspaces(true);
        setScreenMode('dashboard');
        // Reload store data cleanly by triggering a lightweight event StoreContext/app can respond to
        window.dispatchEvent(new CustomEvent('quiker_workspace_switched', { detail: { storeId, branchId: resolvedBranch } }));
        return { success: true };
      } finally {
        setIsSwitching(false);
      }
    },
    [user?.id, activeStoreId, loadWorkspaces, setScreenMode]
  );

  const switchBranch = useCallback(
    async (branchId: string) => {
      if (!activeWorkspace) return { success: false, error: 'No active business selected.' };
      return switchWorkspace(activeWorkspace.store_id, branchId);
    },
    [activeWorkspace, switchWorkspace]
  );

  const openOnboardingWizard = useCallback(() => {
    setScreenMode('onboarding_wizard');
  }, [setScreenMode]);

  const openWorkspacesPage = useCallback(() => {
    setScreenMode('workspaces');
  }, [setScreenMode]);

  const openBranchSelector = useCallback(() => {
    setScreenMode('branch_select');
  }, [setScreenMode]);

  const saveDraft = useCallback(
    async (params: {
      draftId?: string | null;
      currentStep: number;
      completedSteps: number[];
      payload: Partial<OnboardingPayload>;
      idempotencyKey: string;
    }) => {
      if (!user?.id) return null;
      const saved = await saveOnboardingDraft(user.id, params);
      setEnvelope((prev) => (prev ? { ...prev, draft: saved } : prev));
      return saved;
    },
    [user?.id]
  );

  const completeOnboarding = useCallback(
    async (payload: OnboardingPayload, idempotencyKey: string, draftId?: string | null) => {
      if (!user?.id) return { success: false, error: 'Authentication required.' };
      const res = await createBusinessWorkspace(user.id, payload, idempotencyKey, draftId);
      if (!res.success || !res.storeId) {
        return { success: false, error: res.error || 'Could not create business workspace.' };
      }

      setJustCreatedStoreId(res.storeId);
      setActiveStoreId(res.storeId);
      setActiveBranchId(res.branchId ?? null);
      clearCachedActiveStoreProfile();
      await fetchActiveStoreProfile(res.storeId);
      await loadWorkspaces(true);
      setScreenMode('dashboard');
      window.dispatchEvent(
        new CustomEvent('quiker_workspace_switched', {
          detail: { storeId: res.storeId, branchId: res.branchId ?? null },
        })
      );
      return { success: true, storeId: res.storeId };
    },
    [user?.id, activeStoreId, loadWorkspaces, setScreenMode]
  );

  const acceptInvitation = useCallback(
    async (token: string) => {
      if (!user?.id) return { success: false, error: 'Authentication required.' };
      const res = await acceptBusinessInvitation(user.id, token);
      if (!res.success) return { success: false, error: res.error };
      if (res.storeId) {
        setActiveStoreId(res.storeId);
        setActiveBranchId(res.branchId ?? null);
      }
      await loadWorkspaces(true);
      setScreenMode('dashboard');
      return { success: true };
    },
    [user?.id, activeStoreId, loadWorkspaces, setScreenMode]
  );

  const dismissGettingStartedChecklist = useCallback(async () => {
    if (!activeWorkspace) return;
    const storeId = activeWorkspace.store_id;
    setChecklistDismissedLocal(storeId);
    setChecklistHiddenFor((prev) => ({ ...prev, [storeId]: true }));
    setJustCreatedStoreId((prev) => (prev === storeId ? null : prev));
    await updateBusinessSettings(storeId, { onboardingChecklistDismissed: true });
  }, [activeWorkspace]);

  const showGettingStartedChecklist = useMemo(() => {
    if (!activeWorkspace) return false;
    if (checklistHiddenFor[activeWorkspace.store_id]) return false;
    if (isChecklistDismissedLocal(activeWorkspace.store_id)) return false;
    if (activeWorkspace.settings?.onboarding_checklist_dismissed) return false;
    return justCreatedStoreId === activeWorkspace.store_id;
  }, [activeWorkspace, checklistHiddenFor, justCreatedStoreId]);

  const isModuleEnabled = useCallback(
    (kind: 'inventory' | 'business', key: string): boolean => {
      if (!activeWorkspace?.settings) return true;
      const bag =
        kind === 'inventory'
          ? activeWorkspace.settings.inventory_modules
          : activeWorkspace.settings.business_modules;
      if (!bag || !(key in bag)) return true;
      return Boolean(bag[key]);
    },
    [activeWorkspace]
  );

  return (
    <WorkspaceContext.Provider
      value={{
        envelope,
        workspaces,
        activeWorkspace,
        activeBranch,
        draft: envelope?.draft ?? null,
        pendingInvitations: envelope?.pending_invitations ?? [],
        routeDecision,
        screenMode,
        isLoadingWorkspaces,
        isSwitching,
        showGettingStartedChecklist,
        setScreenMode,
        openOnboardingWizard,
        openWorkspacesPage,
        openBranchSelector,
        refreshWorkspaces,
        switchWorkspace,
        switchBranch,
        saveDraft,
        completeOnboarding,
        acceptInvitation,
        dismissGettingStartedChecklist,
        isModuleEnabled,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
};

export const useWorkspace = (): WorkspaceContextType => {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  return ctx;
};
