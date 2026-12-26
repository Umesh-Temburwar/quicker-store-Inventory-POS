import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo, ReactNode } from 'react';
import {
  supabase,
  isInvalidRefreshTokenError,
  clearStaleSupabaseAuthSession
} from '../lib/supabase';
import { User, Session } from '@supabase/supabase-js';
import { UserRole } from '../types';
import { 
  verifyMasterPasscode, 
  isSessionSecurityValid, 
  revokeSessionSecurity,
  grantBiometricSecurityUnlock,
  syncMasterPasscodeHashFromCloud,
  isMasterLockEnabled,
  hasConfiguredMasterPasscode,
  setMasterLockEnabled as persistMasterLockEnabled,
  getMasterUnlockMethod,
  setMasterUnlockMethod as persistMasterUnlockMethod,
  subscribeToSecuritySettings,
  setSecurityAccountContext,
  clearSecurityAccountContext,
  needsMasterPasscodeSetup,
  setupInitialMasterPasscode,
  skipInitialMasterPasscodeSetup as persistSkipPasscodeSetup,
  MasterUnlockMethod
} from '../lib/security';
import {
  getCachedProfileAvatar,
  getCachedOwnerAvatar,
  setCachedProfileAvatar,
  clearCachedProfileAvatar,
  purgeLegacyAvatarCache,
  persistProfileAvatarUrl,
  syncProfileAvatarsFromCloud
} from '../lib/profilePhotoService';
import { buildQuikerAvatarDataUri } from '../assets/logoBase64';
import { useTheme } from './ThemeContext';
import {
  resolveWorkerLoginIdentifier,
  normalizePermissions,
  type WorkerPermissions,
} from '../services/workerService';
import {
  fetchActiveStoreProfile,
  clearCachedActiveStoreProfile
} from '../services/storeProfileService';
import { clearCategoriesCache } from '../services/categoryService';
import { clearBannersCache } from '../services/bannerService';
import { isValidUuid, normalizePhoneNumber } from '../lib/sanitize';
import { validateProfileFields } from '../lib/taxInvoiceUtils';
import { withTimeout } from '../utils/lazyWithRetry';
import { clearCachedWorkspaceEnvelope } from '../services/workspaceService';

export interface WorkerSessionProfile {
  storeId: string | null;
  username: string | null;
  workerCode: string | null;
  counterName: string | null;
  staffRole: string;
  isStoreOwner: boolean;
  permissions: WorkerPermissions;
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  isGuest: boolean; // Always false; guest mode is removed for security
  role: UserRole;   // UI Role: 'Owner' or 'Admin'
  workerProfile: WorkerSessionProfile | null;
  adminSlot: 1 | 2 | null; // 1 for Admin 1 (Counter), 2 for Admin 2 (Inventory), null for Owner
  setRole: (role: UserRole, slot?: 1 | 2 | null) => void;
  defaultRedirectView: 'dashboard' | 'pos' | 'inventory';
  isSecurityUnlocked: boolean;
  needsPasscodeSetup: boolean;
  completeInitialPasscodeSetup: (newPin: string, confirmPin: string) => Promise<{
    success: boolean;
    error?: 'INVALID_NEW_FORMAT' | 'PASSCODE_MISMATCH' | 'CRYPTO_UNAVAILABLE';
  }>;
  skipInitialPasscodeSetup: () => Promise<void>;
  unlockSecurity: (passcode: string, deferReveal?: boolean) => Promise<{
    success: boolean;
    attemptsLeft: number;
    lockedUntil: number | null;
    error?: string;
  }>;
  unlockSecurityWithBiometrics: (deferReveal?: boolean) => Promise<boolean>;
  confirmSecurityUnlock: () => void;
  lockSecurity: () => void;
  signInWithGoogle: () => Promise<{ error: any }>;
  signInWithEmail: (email: string, password: string, rememberMe?: boolean) => Promise<{ error: any; redirectView?: 'dashboard' | 'pos' | 'inventory' }>;
  sendEmailOtp: (email: string) => Promise<{ error: any }>;
  verifyEmailOtp: (email: string, token: string) => Promise<{ error: any }>;
  signUpWithEmail: (
    email: string, 
    password: string, 
    fullName?: string, 
    roleChoice?: UserRole, 
    slotChoice?: 1 | 2 | null,
    shopName?: string,
    accountMeta?: {
      phone?: string;
      countryCode?: string;
      termsAccepted?: boolean;
      separateOnboarding?: boolean;
    }
  ) => Promise<{ 
    error: any; 
    user?: User | null; 
    session?: Session | null;
    needsEmailConfirmation?: boolean;
    redirectView?: 'dashboard' | 'pos' | 'inventory' | 'onboarding';
  }>;
  signOut: () => Promise<void>;
  continueAsGuest: () => void;
  resetPassword: (email: string) => Promise<{ error: any }>;
  sessionExpiredNotice: string | null;
  clearSessionExpiredNotice: () => void;
  avatarUrl: string;
  hasCustomAvatar: boolean;
  ownerAvatarUrl: string;
  updateProfileAvatar: (nextUrl: string | null) => Promise<void>;
  updateMyProfileInfo: (input: {
    fullName: string;
    phone: string;
    phoneCountryCode: string;
  }) => Promise<{ success: boolean; error?: string }>;
  refreshProfileAvatars: () => Promise<void>;
  masterLockEnabled: boolean;
  setMasterLockEnabled: (enabled: boolean) => void;
  unlockMethod: MasterUnlockMethod;
  setUnlockMethod: (method: MasterUnlockMethod) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const ROLE_STORAGE_KEY = 'ydo_active_role';
const ADMIN_SLOT_STORAGE_KEY = 'ydo_admin_slot';
const LOCAL_USER_STORAGE_KEY = 'ydo_auth_local_user';

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  
  // Strictly restricted to 'Owner' and 'Admin'
  const [role, setRoleState] = useState<UserRole>(() => {
    try {
      const saved = localStorage.getItem(ROLE_STORAGE_KEY);
      return (saved === 'Admin' || saved === 'Owner') ? saved : 'Owner';
    } catch {
      return 'Owner';
    }
  });

  // Admin slot: 1 for Admin 1 (Billing/Counter), 2 for Admin 2 (Inventory/Stock), null for Owner
  const [adminSlot, setAdminSlotState] = useState<1 | 2 | null>(() => {
    try {
      const saved = localStorage.getItem(ADMIN_SLOT_STORAGE_KEY);
      return saved === '1' ? 1 : saved === '2' ? 2 : null;
    } catch {
      return null;
    }
  });

  // Second-factor Master Security Passcode verification state
  const [masterLockEnabled, setMasterLockEnabledState] = useState<boolean>(() => isMasterLockEnabled());
  const [unlockMethod, setUnlockMethodState] = useState<MasterUnlockMethod>(() => getMasterUnlockMethod());
  const [needsPasscodeSetup, setNeedsPasscodeSetup] = useState<boolean>(() => needsMasterPasscodeSetup());
  const [isSecurityUnlocked, setIsSecurityUnlocked] = useState<boolean>(() => !isMasterLockEnabled());
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);
  const [customAvatarUrl, setCustomAvatarUrl] = useState<string | null>(null);
  const [customOwnerAvatarUrl, setCustomOwnerAvatarUrl] = useState<string | null>(null);
  const pendingUnlockVerifiedRef = useRef<boolean>(false);
  const [workerProfile, setWorkerProfile] = useState<WorkerSessionProfile | null>(null);

  // Default profile photo = Quiker logo, repainted with the active brand theme
  // colours so a user without an uploaded photo still matches the theme.
  const { themeMeta } = useTheme();
  const defaultOwnerAvatar = useMemo(
    () => buildQuikerAvatarDataUri(themeMeta.primary, themeMeta.accent),
    [themeMeta.primary, themeMeta.accent]
  );
  // Tracks whether a genuine Supabase cloud session was active in this tab
  const hadCloudSessionRef = useRef<boolean>(false);
  // Single-flight circuit breaker to prevent infinite refresh/recovery loops
  const hasRecoveredInvalidSessionRef = useRef<boolean>(false);
  // Deduplicate initial auth role/profile sync across onAuthStateChange + initializeAuth
  const lastBootAppliedUserRef = useRef<string | null>(null);
  // Monotonic guards so delayed User A responses can never overwrite User B state
  const profileReqSeqRef = useRef<number>(0);
  const avatarReqSeqRef = useRef<number>(0);
  const activeAuthUserIdRef = useRef<string | null>(null);

  const clearIdentityScopedState = useCallback((previousUserId?: string | null) => {
    profileReqSeqRef.current += 1;
    avatarReqSeqRef.current += 1;
    lastBootAppliedUserRef.current = null;
    setWorkerProfile(null);
    setCustomAvatarUrl(null);
    setCustomOwnerAvatarUrl(null);
    clearCachedActiveStoreProfile();
    clearCachedWorkspaceEnvelope(previousUserId || undefined);
    clearCachedProfileAvatar(previousUserId || undefined);
    purgeLegacyAvatarCache();
    clearCategoriesCache();
    clearBannersCache();
    clearSecurityAccountContext();
  }, []);

  const clearSessionExpiredNotice = useCallback(() => {
    setSessionExpiredNotice(null);
  }, []);

  const syncRoleAndWorkerProfileFromCloud = useCallback(async (authUser: User) => {
    const reqSeq = ++profileReqSeqRef.current;
    const expectedUid = authUser.id;
    const isStale = () =>
      profileReqSeqRef.current !== reqSeq ||
      (activeAuthUserIdRef.current !== null && activeAuthUserIdRef.current !== expectedUid);

    const userEmail = authUser.email?.trim().toLowerCase() || '';
    const meta = (authUser.user_metadata || {}) as Record<string, unknown>;
    const metaRole = typeof meta.role === 'string' ? meta.role : '';
    const metaStoreId = typeof meta.store_id === 'string' ? meta.store_id : null;
    const isLegacyAdmin = userEmail === 'nilusakhare2003@gmail.com';

    let resolvedDbRole = isLegacyAdmin ? 'Admin' : metaRole || 'Owner';
    let isOwner =
      !isLegacyAdmin &&
      Boolean(metaStoreId) &&
      ['owner', 'store_admin'].includes(resolvedDbRole.trim().toLowerCase());
    let resolvedStoreId: string | null = metaStoreId;
    let resolvedUsername = typeof meta.username === 'string' ? meta.username : null;
    let resolvedWorkerCode = typeof meta.worker_code === 'string' ? meta.worker_code : null;
    let resolvedCounterName: string | null = null;
    let resolvedSlot: 1 | 2 | null = isOwner ? null : 1;
    let resolvedPermissions = normalizePermissions(undefined, resolvedDbRole);
    let isPendingOwnerAccount = false;

    if (supabase && isValidUuid(authUser.id)) {
      try {
        let { data: prof } = await supabase
          .from('profiles')
          .select('id, auth_user_id, role, admin_slot, store_id, is_store_owner, username, worker_code, custom_permissions, phone')
          .or(`id.eq.${authUser.id},auth_user_id.eq.${authUser.id}`)
          .limit(1)
          .maybeSingle();

        // Defense-in-depth: never accept a profile row belonging to a different user
        if (prof && prof.id !== expectedUid && prof.auth_user_id !== expectedUid) {
          prof = null;
        }

        if (isStale()) return;

        if (!prof) {
          try {
            const { data: provisionedId } = await supabase.rpc('fn_resolve_or_provision_caller_profile');
            if (isStale()) return;
            if (provisionedId) {
              const { data: healedProf } = await supabase
                .from('profiles')
                .select('id, auth_user_id, role, admin_slot, store_id, is_store_owner, username, worker_code, custom_permissions, phone')
                .eq('id', provisionedId)
                .limit(1)
                .maybeSingle();
              if (healedProf && (healedProf.id === expectedUid || healedProf.auth_user_id === expectedUid)) {
                prof = healedProf;
              }
            }
          } catch {
            // Non-blocking fallback on pre-Phase 87 databases
          }
        }

        if (isStale()) return;

        // Guarantee mobile number entered during signup is saved in public.profiles.phone
        const metaPhone = normalizePhoneNumber(
          typeof meta.phone === 'string'
            ? meta.phone
            : typeof meta.mobile === 'string'
            ? meta.mobile
            : ''
        );
        const metaCc =
          typeof meta.country_code === 'string' && meta.country_code.trim()
            ? meta.country_code.trim()
            : '+91';
        if (metaPhone && (!prof?.phone || !String(prof.phone).trim())) {
          void supabase.rpc('fn_update_my_profile', {
            p_phone: metaPhone,
            p_phone_country_code: metaCc,
          });
        }

        if (prof) {
          if (prof.role) resolvedDbRole = prof.role;
          resolvedStoreId = prof.store_id ?? resolvedStoreId;
          resolvedUsername = prof.username ?? resolvedUsername;
          resolvedWorkerCode = prof.worker_code ?? resolvedWorkerCode;
          resolvedSlot = (prof.admin_slot as 1 | 2 | null) ?? (isOwner ? null : 1);
          if (typeof prof.is_store_owner === 'boolean') {
            isOwner = prof.is_store_owner && !isLegacyAdmin;
          } else {
            isOwner =
              !isLegacyAdmin &&
              ['owner', 'store_admin'].includes(resolvedDbRole.toLowerCase());
          }
          const hasExplicitProfilePerms =
            prof.custom_permissions &&
            typeof prof.custom_permissions === 'object' &&
            Object.keys(prof.custom_permissions as Record<string, unknown>).length > 0;
          resolvedPermissions = normalizePermissions(
            hasExplicitProfilePerms ? prof.custom_permissions : undefined,
            resolvedDbRole
          );
        }

        isPendingOwnerAccount =
          !isOwner &&
          !isLegacyAdmin &&
          !resolvedStoreId &&
          resolvedDbRole.trim().toLowerCase() === 'owner';

        // Authoritative store_workers lookup for non-owner workers (counter_name, role, live permissions)
        if (!isOwner && !isPendingOwnerAccount) {
          const { data: workerRow } = await supabase
            .from('store_workers')
            .select('store_id, worker_code, username, role, counter_name, permissions, is_active')
            .eq('auth_user_id', authUser.id)
            .limit(1)
            .maybeSingle();

          if (workerRow) {
            if (workerRow.role) resolvedDbRole = workerRow.role;
            resolvedStoreId = workerRow.store_id ?? resolvedStoreId;
            resolvedUsername = workerRow.username ?? resolvedUsername;
            resolvedWorkerCode = workerRow.worker_code ?? resolvedWorkerCode;
            resolvedCounterName = workerRow.counter_name ?? resolvedCounterName;
            const hasExplicitWorkerPerms =
              workerRow.permissions &&
              typeof workerRow.permissions === 'object' &&
              Object.keys(workerRow.permissions as Record<string, unknown>).length > 0;
            resolvedPermissions = normalizePermissions(
              hasExplicitWorkerPerms ? workerRow.permissions : undefined,
              resolvedDbRole
            );
          }
        }
      } catch {
        // Fallback smoothly if Phase 87 columns/table are not migrated yet
      }
    }

    if (isStale()) return;

    isPendingOwnerAccount =
      !isOwner &&
      !isLegacyAdmin &&
      !resolvedStoreId &&
      resolvedDbRole.trim().toLowerCase() === 'owner';

    const uiRole: UserRole = isOwner || isPendingOwnerAccount ? 'Owner' : 'Admin';
    const nextSlot: 1 | 2 | null = uiRole === 'Admin' ? (resolvedSlot || 1) : null;

    setRoleState(uiRole);
    setAdminSlotState(nextSlot);
    setWorkerProfile({
      storeId: resolvedStoreId,
      username: resolvedUsername,
      workerCode: resolvedWorkerCode,
      counterName: resolvedCounterName,
      staffRole: resolvedDbRole,
      isStoreOwner: isOwner,
      permissions: resolvedPermissions,
    });
    try {
      localStorage.setItem(ROLE_STORAGE_KEY, uiRole);
      if (uiRole === 'Admin') {
        localStorage.setItem(ADMIN_SLOT_STORAGE_KEY, String(nextSlot || 1));
      } else {
        localStorage.removeItem(ADMIN_SLOT_STORAGE_KEY);
      }
    } catch {}

    void fetchActiveStoreProfile(resolvedStoreId);
    setSecurityAccountContext(authUser.id, authUser.email);
    await withTimeout(syncMasterPasscodeHashFromCloud(true), 4000, () => '');
    if (isStale()) return;
    const lockEnabled = isMasterLockEnabled();
    setMasterLockEnabledState(lockEnabled);
    setUnlockMethodState(getMasterUnlockMethod());
    setNeedsPasscodeSetup(needsMasterPasscodeSetup());
    if (!lockEnabled || !resolvedStoreId) {
      pendingUnlockVerifiedRef.current = false;
      setIsSecurityUnlocked(true);
    }
  }, []);

  // Re-sync role & storeId immediately whenever the user switches business workspaces or finishes onboarding
  useEffect(() => {
    if (!user?.id) return;
    const handleWorkspaceSwitched = () => {
      void syncRoleAndWorkerProfileFromCloud(user);
    };
    window.addEventListener('quiker_workspace_switched', handleWorkspaceSwitched);
    return () => window.removeEventListener('quiker_workspace_switched', handleWorkspaceSwitched);
  }, [user, syncRoleAndWorkerProfileFromCloud]);

  const applyRoleForUser = useCallback((authUser: User) => {
    if (lastBootAppliedUserRef.current === authUser.id) {
      return;
    }
    lastBootAppliedUserRef.current = authUser.id;
    setSecurityAccountContext(authUser.id, authUser.email);
    setNeedsPasscodeSetup(needsMasterPasscodeSetup());
    void isSessionSecurityValid().then((valid) => {
      if (valid) setIsSecurityUnlocked(true);
    });
    const userEmail = authUser.email?.trim().toLowerCase() || '';
    const meta = (authUser.user_metadata || {}) as Record<string, unknown>;
    const metaRole = typeof meta.role === 'string' ? meta.role : '';
    const metaStoreId = typeof meta.store_id === 'string' ? meta.store_id : null;
    const isLegacyAdmin = userEmail === 'nilusakhare2003@gmail.com';
    const isWorkerFromMeta =
      isLegacyAdmin ||
      (Boolean(metaStoreId) && !['owner', 'store_admin'].includes(metaRole.toLowerCase())) ||
      (Boolean(metaRole) && !['owner', 'store_admin'].includes(metaRole.toLowerCase()));
    const nextRole: UserRole = isWorkerFromMeta ? 'Admin' : 'Owner';
    const nextSlot: 1 | 2 | null = nextRole === 'Admin' ? 1 : null;

    setRoleState(nextRole);
    setAdminSlotState(nextSlot);
    try {
      localStorage.setItem(ROLE_STORAGE_KEY, nextRole);
      if (nextRole === 'Admin') {
        localStorage.setItem(ADMIN_SLOT_STORAGE_KEY, String(nextSlot || 1));
      } else {
        localStorage.removeItem(ADMIN_SLOT_STORAGE_KEY);
      }
    } catch {}
    void syncRoleAndWorkerProfileFromCloud(authUser);
  }, [syncRoleAndWorkerProfileFromCloud]);

  const setRole = (newRole: UserRole, slot: 1 | 2 | null = null) => {
    // Access control enforcement: Admin / Worker accounts can ONLY use Admin profile
    const cleanEmail = user?.email?.trim().toLowerCase() || '';
    const isAdminAccount =
      cleanEmail === 'nilusakhare2003@gmail.com' ||
      (workerProfile !== null && !workerProfile.isStoreOwner);

    if (isAdminAccount && newRole === 'Owner') {
      console.warn('Security policy: Worker/Admin account is strictly restricted to Admin profile only.');
      return;
    }

    setRoleState(newRole);
    setAdminSlotState(newRole === 'Admin' ? (slot || 1) : null);
    try {
      localStorage.setItem(ROLE_STORAGE_KEY, newRole);
      if (newRole === 'Admin') {
        localStorage.setItem(ADMIN_SLOT_STORAGE_KEY, String(slot || 1));
      } else {
        localStorage.removeItem(ADMIN_SLOT_STORAGE_KEY);
      }
    } catch {}
  };

  const defaultRedirectView: 'dashboard' | 'pos' | 'inventory' = 
    role === 'Owner' ? 'dashboard' : 'pos';

  const lockSecurity = useCallback(() => {
    if (!isMasterLockEnabled()) {
      pendingUnlockVerifiedRef.current = false;
      setIsSecurityUnlocked(true);
      return;
    }
    revokeSessionSecurity();
    pendingUnlockVerifiedRef.current = false;
    setIsSecurityUnlocked(false);
  }, []);

  const setMasterLockEnabled = useCallback((enabled: boolean) => {
    if (enabled && !hasConfiguredMasterPasscode()) {
      persistMasterLockEnabled(false);
      setMasterLockEnabledState(false);
      pendingUnlockVerifiedRef.current = false;
      setIsSecurityUnlocked(true);
      return;
    }
    persistMasterLockEnabled(enabled);
    setMasterLockEnabledState(enabled);
    if (!enabled) {
      pendingUnlockVerifiedRef.current = false;
      setIsSecurityUnlocked(true);
    }
  }, []);

  const setUnlockMethod = useCallback((method: MasterUnlockMethod) => {
    persistMasterUnlockMethod(method);
    setUnlockMethodState(method);
  }, []);

  useEffect(() => {
    return subscribeToSecuritySettings(() => {
      const enabled = isMasterLockEnabled();
      setMasterLockEnabledState(enabled);
      setUnlockMethodState(getMasterUnlockMethod());
      setNeedsPasscodeSetup(needsMasterPasscodeSetup());
      if (!enabled) {
        pendingUnlockVerifiedRef.current = false;
        setIsSecurityUnlocked(true);
      }
    });
  }, []);

  const completeInitialPasscodeSetup = async (newPin: string, confirmPin: string) => {
    const res = await setupInitialMasterPasscode(newPin, confirmPin);
    if (res.success) {
      setNeedsPasscodeSetup(false);
      setMasterLockEnabledState(true);
    }
    return res;
  };

  const skipInitialPasscodeSetup = async () => {
    await persistSkipPasscodeSetup();
    setNeedsPasscodeSetup(false);
    setMasterLockEnabledState(false);
    pendingUnlockVerifiedRef.current = false;
    setIsSecurityUnlocked(true);
  };

  const unlockSecurity = async (passcode: string, deferReveal = false) => {
    const res = await verifyMasterPasscode(passcode);
    if (res.success) {
      if (deferReveal) {
        pendingUnlockVerifiedRef.current = true;
      } else {
        pendingUnlockVerifiedRef.current = false;
        setIsSecurityUnlocked(true);
      }
    }
    return res;
  };

  const unlockSecurityWithBiometrics = async (deferReveal = false): Promise<boolean> => {
    const granted = await grantBiometricSecurityUnlock();
    if (granted) {
      if (deferReveal) {
        pendingUnlockVerifiedRef.current = true;
      } else {
        pendingUnlockVerifiedRef.current = false;
        setIsSecurityUnlocked(true);
      }
      return true;
    }
    return false;
  };

  const confirmSecurityUnlock = useCallback(() => {
    if (pendingUnlockVerifiedRef.current) {
      pendingUnlockVerifiedRef.current = false;
      setIsSecurityUnlocked(true);
    }
  }, []);

  // Helper to determine role, admin slot, and redirect destination based on email/profile
  const detectRoleAndSlot = (email: string) => {
    const cleanEmail = email.trim().toLowerCase();

    if (cleanEmail.includes('admin') || cleanEmail.includes('cashier') || cleanEmail.includes('staff')) {
      return {
        role: 'Admin' as UserRole,
        slot: 1 as 1 | 2,
        redirectView: 'pos' as const,
        fullName: 'Store Worker'
      };
    }

    return {
      role: 'Owner' as UserRole,
      slot: null,
      redirectView: 'dashboard' as const,
      fullName: 'Shop Owner'
    };
  };

  useEffect(() => {
    let mounted = true;

    const recoverFromUnrecoverableSession = async () => {
      if (hasRecoveredInvalidSessionRef.current) return;
      hasRecoveredInvalidSessionRef.current = true;
      hadCloudSessionRef.current = false;

      console.warn('Supabase session expired or refresh token invalid; clearing local auth session.');
      await clearStaleSupabaseAuthSession();

      try {
        localStorage.removeItem(LOCAL_USER_STORAGE_KEY);
      } catch {}

      if (mounted) {
        setSession(null);
        setUser(null);
        lockSecurity();
        setSessionExpiredNotice(
          'Your session has expired. Please sign in again to continue.'
        );
      }
    };

    // 1. Register onAuthStateChange SYNCHRONOUSLY so cleanup always unsubscribes (React StrictMode / HMR safe)
    const authSubscription = supabase
      ? supabase.auth.onAuthStateChange((event, nextSession) => {
          if (!mounted) return;

          if (event === 'SIGNED_OUT') {
            const prevUid = activeAuthUserIdRef.current;
            activeAuthUserIdRef.current = null;
            clearIdentityScopedState(prevUid);
            setSession(null);
            setNeedsPasscodeSetup(false);
            if (hadCloudSessionRef.current) {
              // Live cloud session ended unexpectedly (e.g. unrecoverable mid-session refresh failure)
              hadCloudSessionRef.current = false;
              try {
                localStorage.removeItem(LOCAL_USER_STORAGE_KEY);
              } catch {}
              setUser(null);
              lockSecurity();
              setSessionExpiredNotice(
                'Your session has expired. Please sign in again to continue.'
              );
            } else {
              // Preserve intentional offline counter session only if no cloud session was active
              const storedLocal = localStorage.getItem(LOCAL_USER_STORAGE_KEY);
              if (!storedLocal) {
                setUser(null);
              }
            }
            setIsLoading(false);
            return;
          }

          if (nextSession?.user) {
            const prevUid = activeAuthUserIdRef.current;
            if (prevUid && prevUid !== nextSession.user.id) {
              // Account switched in-place: wipe previous user's state & caches IMMEDIATELY
              clearIdentityScopedState(prevUid);
            }
            activeAuthUserIdRef.current = nextSession.user.id;
            hadCloudSessionRef.current = true;
            hasRecoveredInvalidSessionRef.current = false;
            setSessionExpiredNotice(null);
            setSession(nextSession);
            setUser(nextSession.user);
            applyRoleForUser(nextSession.user);
            setIsLoading(false);
          } else if (event === 'INITIAL_SESSION') {
            setSession(null);
            // Only clear user if there is no intentional offline counter user
            const storedLocal = localStorage.getItem(LOCAL_USER_STORAGE_KEY);
            if (!storedLocal) {
              setUser(null);
            }
          }
        }).data.subscription
      : null;

    async function initializeAuth() {
      try {
        // 1. Verify if the counter was already unlocked via cryptographic passcode token (bounded timeout)
        const secValid = await withTimeout(
          isSessionSecurityValid(),
          2500,
          () => !isMasterLockEnabled()
        );
        if (mounted) {
          setIsSecurityUnlocked(secValid);
        }

        if (!supabase) {
          try {
            const storedLocal = localStorage.getItem(LOCAL_USER_STORAGE_KEY);
            if (storedLocal && mounted) {
              setUser(JSON.parse(storedLocal));
            }
          } catch {}
          if (mounted) setIsLoading(false);
          return;
        }

        // 2. Restore initial Supabase session ONCE with timeout so stalled refresh never freezes the app
        let sessionTimedOut = false;
        const {
          data: { session: initialSession },
          error: sessionError,
        } = await withTimeout(
          supabase.auth.getSession(),
          4000,
          () => {
            sessionTimedOut = true;
            return { data: { session: null }, error: null };
          }
        );

        if (!mounted) return;

        if (sessionTimedOut) {
          // Transient timeout — preserve cached local user if present and unblock UI;
          // onAuthStateChange will still deliver any session that resolves slightly later.
          try {
            const storedLocal = localStorage.getItem(LOCAL_USER_STORAGE_KEY);
            if (storedLocal) {
              setUser(JSON.parse(storedLocal));
            }
          } catch {}
        } else if (sessionError) {
          if (isInvalidRefreshTokenError(sessionError)) {
            await recoverFromUnrecoverableSession();
          } else {
            // Transient network/offline error — do NOT clear storage or force logout
            try {
              const storedLocal = localStorage.getItem(LOCAL_USER_STORAGE_KEY);
              if (storedLocal) {
                setUser(JSON.parse(storedLocal));
              }
            } catch {}
          }
        } else if (initialSession?.user) {
          activeAuthUserIdRef.current = initialSession.user.id;
          hadCloudSessionRef.current = true;
          hasRecoveredInvalidSessionRef.current = false;
          setSession(initialSession);
          setUser(initialSession.user);
          applyRoleForUser(initialSession.user);
          try {
            supabase.auth.startAutoRefresh();
          } catch {}
        } else {
          // No active Supabase session — restore offline counter session if present
          try {
            const storedLocal = localStorage.getItem(LOCAL_USER_STORAGE_KEY);
            if (storedLocal) {
              setUser(JSON.parse(storedLocal));
            } else {
              setUser(null);
            }
          } catch {
            setUser(null);
          }
        }

        if (mounted) {
          setIsLoading(false);
        }

        // 3. Run background cloud config sync AFTER session restoration settles so queries never race token refresh
        syncMasterPasscodeHashFromCloud().catch(() => {});
      } catch (err) {
        if (isInvalidRefreshTokenError(err)) {
          await recoverFromUnrecoverableSession();
        } else {
          console.warn('Auth initialization warning:', err instanceof Error ? err.message : 'Unknown error');
        }
        if (mounted) setIsLoading(false);
      }
    }

    initializeAuth();

    return () => {
      mounted = false;
      authSubscription?.unsubscribe();
    };
  }, [applyRoleForUser, lockSecurity]);

  // Inactivity Auto-Lock: Automatically lock counter after 15 minutes of idle time (only when Master Lock is ON)
  useEffect(() => {
    if (!user || !isSecurityUnlocked || !masterLockEnabled) return;

    let timeoutId: ReturnType<typeof setTimeout>;
    const INACTIVITY_LIMIT_MS = 15 * 60 * 1000; // 15 minutes

    const handleActivity = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        lockSecurity();
      }, INACTIVITY_LIMIT_MS);
    };

    const trackedEvents = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart'];
    trackedEvents.forEach((ev) => window.addEventListener(ev, handleActivity, { passive: true }));
    handleActivity();

    return () => {
      clearTimeout(timeoutId);
      trackedEvents.forEach((ev) => window.removeEventListener(ev, handleActivity));
    };
  }, [user, isSecurityUnlocked, masterLockEnabled, lockSecurity]);

  // Sign In with Google OAuth (Gmail)
  const signInWithGoogle = async () => {
    try {
      if (!supabase) {
        throw new Error('Supabase client is not initialized.');
      }
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}`,
          queryParams: {
            access_type: 'offline',
            prompt: 'consent',
          },
        },
      });
      return { error };
    } catch (err: any) {
      console.warn('Google sign-in error:', err);
      return { error: err };
    }
  };

  // Sign In with Email, Username, or Worker ID with Role-Based Redirection
  // NOTE: Intentionally does NOT toggle global `isLoading` so wrong-password errors
  // never unmount `<LoginPage />` or look like a page reload!
  const signInWithEmail = async (email: string, password: string, _rememberMe?: boolean) => {
    setSessionExpiredNotice(null);
    const rawIdentifier = email.trim();
    let cleanEmail = rawIdentifier.toLowerCase();

    // Resolve Worker ID (e.g. WRK-01) or Username (e.g. rahul_pos) into its Supabase Auth login_email
    const isStandardEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);
    if (!isStandardEmail) {
      const resolved = await resolveWorkerLoginIdentifier(rawIdentifier);
      if (!resolved.resolved || !resolved.login_email) {
        return { error: { message: resolved.error || 'Worker ID or Username not found.' } };
      }
      cleanEmail = resolved.login_email.toLowerCase();
    }

    const { redirectView: initialRedirect } = detectRoleAndSlot(cleanEmail);
    let targetRedirect: 'dashboard' | 'pos' | 'inventory' = isStandardEmail ? initialRedirect : 'pos';

    if (!supabase) {
      return { error: { message: 'Authentication service is not available. Please check your connection.' } };
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (!error && data.user && data.session) {
        const prevUid = activeAuthUserIdRef.current;
        if (prevUid && prevUid !== data.user.id) {
          clearIdentityScopedState(prevUid);
        }
        activeAuthUserIdRef.current = data.user.id;
        hadCloudSessionRef.current = true;
        hasRecoveredInvalidSessionRef.current = false;
        try {
          localStorage.removeItem(LOCAL_USER_STORAGE_KEY);
          supabase.auth.startAutoRefresh();
        } catch {}

        setSession(data.session);
        setUser(data.user);

        // Sync role, profile phone, and device-scoped master lock BEFORE deciding lock screen
        await syncRoleAndWorkerProfileFromCloud(data.user);

        // Fetch redirect view strictly for this authenticated user
        try {
          const { data: prof } = await supabase
            .from('profiles')
            .select('role, is_store_owner, default_redirect_view')
            .or(`id.eq.${data.user.id},auth_user_id.eq.${data.user.id}`)
            .limit(1)
            .maybeSingle();

          if (prof?.default_redirect_view) {
            const cleanView = prof.default_redirect_view.split(':')[0].trim();
            if (cleanView === 'dashboard' || cleanView === 'pos' || cleanView === 'inventory') {
              targetRedirect = cleanView;
            }
          } else if (prof && prof.is_store_owner === false) {
            targetRedirect = 'pos';
          }
        } catch {}

        try {
          localStorage.setItem('yd_active_view', targetRedirect);
          if (typeof window !== 'undefined') {
            window.location.hash = `#/${targetRedirect}`;
          }
        } catch {}

        // Lock ONLY if Master Password Lock is ON for THIS device!
        if (isMasterLockEnabled()) {
          lockSecurity();
        } else {
          pendingUnlockVerifiedRef.current = false;
          setIsSecurityUnlocked(true);
        }
        return { error: null, redirectView: targetRedirect };
      }

      if (error) {
        if (error.message?.toLowerCase().includes('email not confirmed')) {
          return {
            error: {
              message: 'Email not confirmed. Please open Gmail and confirm your account first.',
            },
          };
        }
        return { error };
      }

      return { error: { message: 'Invalid login credentials' } };
    } catch (err: any) {
      console.warn('Supabase auth sign in failed:', err instanceof Error ? err.message : 'Unknown error');
      return {
        error: {
          message: err instanceof Error ? err.message : 'Network error. Please try again.',
        },
      };
    }
  };

  // Sign In with Email OTP (only exposed in UI when VITE_ENABLE_EMAIL_OTP=true)
  const sendEmailOtp = async (email: string) => {
    if (!supabase) return { error: { message: 'Supabase client is not initialized.' } };
    try {
      const cleanEmail = email.trim().toLowerCase();
      const { error } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: `${window.location.origin}`,
        },
      });
      return { error };
    } catch (err: any) {
      return { error: err };
    }
  };

  const verifyEmailOtp = async (email: string, token: string) => {
    if (!supabase) return { error: { message: 'Supabase client is not initialized.' } };
    try {
      const cleanEmail = email.trim().toLowerCase();
      const { data, error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: token.trim(),
        type: 'email',
      });
      if (error) return { error };
      if (data.user && data.session) {
        hadCloudSessionRef.current = true;
        hasRecoveredInvalidSessionRef.current = false;
        setSessionExpiredNotice(null);
        setUser(data.user);
        setSession(data.session);
        applyRoleForUser(data.user);
      }
      return { error: null };
    } catch (err: any) {
      return { error: err };
    }
  };

  // Create New Personal Account via Supabase Auth (separate from business workspace creation!)
  // NOTE: Intentionally does NOT toggle global `isLoading` so errors never unmount `<LoginPage />`.
  const signUpWithEmail = async (
    email: string,
    password: string,
    fullName?: string,
    roleChoice?: UserRole,
    slotChoice?: 1 | 2 | null,
    shopName?: string,
    accountMeta?: {
      phone?: string;
      countryCode?: string;
      termsAccepted?: boolean;
      separateOnboarding?: boolean;
    }
  ) => {
    if (!supabase) return { error: { message: 'Supabase client is not initialized.' } };
    try {
      const cleanEmail = email.trim().toLowerCase();
      const finalName = fullName?.trim() || cleanEmail.split('@')[0] || 'Quiker ERP User';
      const cleanPhone = normalizePhoneNumber(accountMeta?.phone);
      const cleanCountryCode = accountMeta?.countryCode || '+91';
      const isSeparate = accountMeta?.separateOnboarding !== false && !shopName?.trim();
      const cleanShopName = isSeparate ? '' : shopName?.trim() || '';
      const assignedRole: UserRole = roleChoice || 'Owner';
      const assignedSlot = slotChoice !== undefined ? slotChoice : null;
      const targetRedirect = isSeparate
        ? ('onboarding' as const)
        : assignedRole === 'Owner'
        ? ('dashboard' as const)
        : ('pos' as const);

      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/onboarding/business`,
          data: {
            full_name: finalName,
            ...(cleanShopName ? { shop_name: cleanShopName, business_name: cleanShopName } : {}),
            ...(cleanPhone ? { phone: cleanPhone, mobile: cleanPhone } : {}),
            country_code: cleanCountryCode,
            ...(isSeparate ? { separate_onboarding: true } : {}),
            ...(accountMeta?.termsAccepted
              ? { terms_accepted: true, terms_version: '2026-01' }
              : {}),
            role: assignedRole,
            admin_slot: assignedSlot,
            default_redirect_view: targetRedirect,
          },
        },
      });

      if (error) {
        return { error };
      }

      if (data.user && data.session) {
        hadCloudSessionRef.current = true;
        hasRecoveredInvalidSessionRef.current = false;
        setSessionExpiredNotice(null);
        setUser(data.user);
        setSession(data.session);
        // Ensure phone number is persisted directly in public.profiles immediately
        if (cleanPhone) {
          void supabase.rpc('fn_update_my_profile', {
            p_full_name: finalName,
            p_phone: cleanPhone,
            p_phone_country_code: cleanCountryCode,
          });
        }
        applyRoleForUser(data.user);
        if (!isSeparate && hasConfiguredMasterPasscode() && isMasterLockEnabled()) {
          lockSecurity();
        }
        return {
          error: null,
          user: data.user,
          session: data.session,
          needsEmailConfirmation: false,
          redirectView: targetRedirect,
        };
      }

      return {
        error: null,
        user: data.user,
        session: data.session,
        needsEmailConfirmation: Boolean(data.user && !data.session),
        redirectView: targetRedirect,
      };
    } catch (err: any) {
      return { error: err };
    }
  };

  // Sign Out (local scope so signing out on one counter/browser does not invalidate other shop devices' refresh tokens)
  const signOut = async () => {
    setIsLoading(true);
    hadCloudSessionRef.current = false;
    setSessionExpiredNotice(null);
    try {
      if (supabase) {
        try {
          await supabase.auth.signOut({ scope: 'local' });
        } catch (signOutErr) {
          // If the token was already invalid/expired, ensure local auth storage is cleanly cleared
          if (isInvalidRefreshTokenError(signOutErr)) {
            await clearStaleSupabaseAuthSession();
          }
        }
      }
      const signingOutUserId = user?.id || activeAuthUserIdRef.current || null;
      activeAuthUserIdRef.current = null;
      setUser(null);
      setSession(null);
      clearIdentityScopedState(signingOutUserId);
      setNeedsPasscodeSetup(false);
      lockSecurity();
      try {
        [
          LOCAL_USER_STORAGE_KEY,
          ADMIN_SLOT_STORAGE_KEY,
          ROLE_STORAGE_KEY,
          'yd_auth_guest_mode',
          'ydo_profile_avatars_v2',
          'ydo_registration_enabled',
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
          'yd_active_view',
          'ydo_categories_custom_cache_v1',
          'ydo_promotional_banners_cache_v1',
          'ydo_online_store_open',
          'ydo_online_delivery_time',
        ].forEach((k) => localStorage.removeItem(k));
      } catch {}
    } catch (err) {
      console.warn('Sign out warning:', err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setIsLoading(false);
    }
  };

  // Guest mode is permanently disabled for security
  const continueAsGuest = () => {
    // No-op: Guest mode is completely disabled per security requirements
    console.warn('Guest access is permanently disabled for counter data security.');
  };

  const resetPassword = async (email: string) => {
    if (!supabase) return { error: { message: 'Supabase client not initialized' } };
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      return { error };
    } catch (err: any) {
      return { error: err };
    }
  };

  const refreshProfileAvatars = useCallback(async () => {
    if (!user?.id) {
      setCustomAvatarUrl(null);
      setCustomOwnerAvatarUrl(null);
      return;
    }
    const uid = user.id;
    const email = user.email || null;
    const reqSeq = ++avatarReqSeqRef.current;
    try {
      const { authUserAvatar, authUserEmail, authUserId } = await syncProfileAvatarsFromCloud(uid);
      if (avatarReqSeqRef.current !== reqSeq || activeAuthUserIdRef.current !== uid) return;
      if (authUserId && authUserId !== uid) return;

      if (authUserAvatar) {
        setCustomAvatarUrl(authUserAvatar);
        if (role === 'Owner') {
          setCustomOwnerAvatarUrl(authUserAvatar);
        }
        setCachedProfileAvatar(authUserAvatar, email || authUserEmail, role, uid);
      }
    } catch {
      // Non-blocking cloud sync
    }
  }, [user?.id, user?.email, role]);

  // Hydrate strictly THIS user's avatar from user-scoped cache, fresh cloud metadata, focus events, and self-scoped Realtime updates
  useEffect(() => {
    if (!user?.id) {
      setCustomAvatarUrl(null);
      setCustomOwnerAvatarUrl(null);
      return;
    }
    const uid = user.id;
    const email = user.email || null;
    const metaAvatar =
      typeof user.user_metadata?.avatar_url === 'string' && user.user_metadata.avatar_url.trim()
        ? user.user_metadata.avatar_url.trim()
        : null;
    const cached = getCachedProfileAvatar(email, role, uid);
    const resolved = metaAvatar || cached || null;
    setCustomAvatarUrl(resolved);
    setCustomOwnerAvatarUrl(role === 'Owner' ? resolved : getCachedOwnerAvatar(uid, email));
    if (metaAvatar && metaAvatar !== cached) {
      setCachedProfileAvatar(metaAvatar, email, role, uid);
    }

    void refreshProfileAvatars();

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshProfileAvatars();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    // Strictly subscribe ONLY to THIS user's own profile row updates
    const channel =
      supabase && isValidUuid(uid)
        ? supabase
            .channel(`profile-self-avatar-${uid}`)
            .on(
              'postgres_changes',
              {
                event: 'UPDATE',
                schema: 'public',
                table: 'profiles',
                filter: `auth_user_id=eq.${uid}`,
              },
              () => {
                void refreshProfileAvatars();
              }
            )
            .subscribe()
        : null;

    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      if (channel && supabase) {
        void supabase.removeChannel(channel);
      }
    };
  }, [user?.id, user?.email, user?.user_metadata?.avatar_url, role, refreshProfileAvatars]);

  const updateProfileAvatar = useCallback(
    async (nextUrl: string | null) => {
      const cleanUrl = nextUrl && nextUrl.trim() ? nextUrl.trim() : null;
      const uid = user?.id || null;
      const email = user?.email || null;
      setCustomAvatarUrl(cleanUrl);
      if (role === 'Owner') {
        setCustomOwnerAvatarUrl(cleanUrl);
      }
      setCachedProfileAvatar(cleanUrl, email, role, uid);
      if (cleanUrl === null) {
        await persistProfileAvatarUrl({
          avatarUrl: null,
          userEmail: email,
          userRole: role,
          userId: uid
        });
      }
    },
    [user?.email, user?.id, role]
  );

  const updateMyProfileInfo = useCallback(
    async (input: {
      fullName: string;
      phone: string;
      phoneCountryCode: string;
    }): Promise<{ success: boolean; error?: string }> => {
      if (!supabase || !user?.id) {
        return { success: false, error: 'You must be signed in to update your profile.' };
      }

      const check = validateProfileFields(input.fullName, input.phone, input.phoneCountryCode);
      if (!check.valid) {
        return {
          success: false,
          error: check.fullNameError || check.phoneError || 'Please fix validation errors.',
        };
      }

      try {
        // Persist strictly to caller's own profile row via SECURITY DEFINER RPC (auth.uid()-scoped)
        const { error: rpcErr } = await supabase.rpc('fn_update_my_profile', {
          p_full_name: check.cleanName,
          p_phone: check.cleanPhone,
          p_phone_country_code: check.cleanCountryCode,
        });

        if (rpcErr) {
          return {
            success: false,
            error: rpcErr.message || 'Could not save profile changes. Please try again.',
          };
        }

        // Mirror contact metadata (NEVER touches role or auth phone_confirmed_at verification status)
        const { data: updatedAuth, error: authErr } = await supabase.auth.updateUser({
          data: {
            full_name: check.cleanName,
            phone: check.cleanPhone || null,
            mobile: check.cleanPhone || null,
            phone_country_code: check.cleanCountryCode,
          },
        });

        if (!authErr && updatedAuth?.user) {
          setUser(updatedAuth.user);
        } else {
          // Optimistically sync local React state if metadata mirror had a transient error
          setUser((prev) =>
            prev
              ? {
                  ...prev,
                  user_metadata: {
                    ...(prev.user_metadata || {}),
                    full_name: check.cleanName,
                    phone: check.cleanPhone || null,
                    mobile: check.cleanPhone || null,
                    phone_country_code: check.cleanCountryCode,
                  },
                }
              : prev
          );
        }

        return { success: true };
      } catch (err: unknown) {
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Unexpected error while saving profile.',
        };
      }
    },
    [user?.id]
  );

  const avatarUrl = customAvatarUrl || '';  // Empty string means no custom avatar; UI will show default Quiker logo
  const hasCustomAvatar = Boolean(customAvatarUrl);
  const ownerAvatarUrl = customOwnerAvatarUrl || '';  // Empty string means no custom avatar; UI will show default Quiker logo

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        isLoading,
        isGuest: false, // Permanently false
        role,
        workerProfile,
        adminSlot,
        setRole,
        defaultRedirectView,
        isSecurityUnlocked,
        needsPasscodeSetup,
        completeInitialPasscodeSetup,
        skipInitialPasscodeSetup,
        unlockSecurity,
        unlockSecurityWithBiometrics,
        confirmSecurityUnlock,
        lockSecurity,
        signInWithGoogle,
        signInWithEmail,
        sendEmailOtp,
        verifyEmailOtp,
        signUpWithEmail,
        signOut,
        continueAsGuest,
        resetPassword,
        sessionExpiredNotice,
        clearSessionExpiredNotice,
        avatarUrl,
        hasCustomAvatar,
        ownerAvatarUrl,
        updateProfileAvatar,
        updateMyProfileInfo,
        refreshProfileAvatars,
        masterLockEnabled,
        setMasterLockEnabled,
        unlockMethod,
        setUnlockMethod,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
