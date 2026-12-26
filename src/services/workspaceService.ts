import { supabase } from '../lib/supabase';
import { getApiBaseUrl } from '../lib/apiBase';
import { clearStateCatalogueCache } from '../lib/barcodeService';
import { withTimeout } from '../utils/lazyWithRetry';
import {
  getBusinessTypeByCode,
  INVENTORY_MODULES,
  BUSINESS_MODULES,
} from '../config/businessCatalog';
import type {
  OnboardingDraftRecord,
  OnboardingPayload,
  WorkspaceBranch,
  WorkspaceCategory,
  WorkspaceSummary,
  WorkspacesEnvelope,
} from '../types/workspace';

const LOCAL_DRAFT_PREFIX = 'quiker_onboarding_draft_v1_';
const LAST_WORKSPACE_KEY = 'quiker_last_workspace_v1';
const CHECKLIST_DISMISSED_PREFIX = 'quiker_checklist_dismissed_v1_';
const WORKSPACE_ENVELOPE_CACHE_PREFIX = 'quiker_workspace_envelope_v1_';
const WORKSPACE_CACHE_TTL_MS = 2 * 60 * 1000;
const WORKSPACE_RPC_TIMEOUT_MS = 5000;

let cachedEnvelope: WorkspacesEnvelope | null = null;
let cachedUserId: string | null = null;
let cachedAt = 0;
let inFlightEnvelope: Promise<WorkspacesEnvelope | null> | null = null;

const isMissingPhase98Error = (err: unknown): boolean => {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const msg = (e.message || '').toLowerCase();
  return (
    e.code === '42883' ||
    e.code === '42P01' ||
    e.code === 'PGRST202' ||
    e.code === 'PGRST205' ||
    msg.includes('fn_get_my_workspaces') ||
    msg.includes('fn_create_business_workspace') ||
    msg.includes('fn_switch_active_workspace') ||
    msg.includes('fn_save_onboarding_draft') ||
    msg.includes('business_memberships') ||
    msg.includes('could not find the function') ||
    msg.includes('schema cache')
  );
};

export const readCachedWorkspaceEnvelope = (userId: string): WorkspacesEnvelope | null => {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${WORKSPACE_ENVELOPE_CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WorkspacesEnvelope;
    if (!parsed || typeof parsed !== 'object' || parsed.user_id !== userId) return null;
    return {
      ...parsed,
      workspaces: Array.isArray(parsed.workspaces) ? parsed.workspaces : [],
      pending_invitations: Array.isArray(parsed.pending_invitations) ? parsed.pending_invitations : [],
    };
  } catch {
    return null;
  }
};

const writeCachedWorkspaceEnvelope = (userId: string, envelope: WorkspacesEnvelope): void => {
  if (!userId || typeof window === 'undefined') return;
  try {
    if (envelope.user_id && envelope.user_id !== userId) return;
    localStorage.setItem(
      `${WORKSPACE_ENVELOPE_CACHE_PREFIX}${userId}`,
      JSON.stringify({ ...envelope, user_id: userId })
    );
  } catch {
    // ignore storage errors
  }
};

export const clearCachedWorkspaceEnvelope = (userId?: string | null): void => {
  if (typeof window === 'undefined') return;
  try {
    if (userId) {
      localStorage.removeItem(`${WORKSPACE_ENVELOPE_CACHE_PREFIX}${userId}`);
      return;
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(WORKSPACE_ENVELOPE_CACHE_PREFIX)) keysToRemove.push(k);
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
};

export const invalidateWorkspaceCache = (userId?: string | null): void => {
  cachedEnvelope = null;
  cachedUserId = null;
  cachedAt = 0;
  inFlightEnvelope = null;
  if (userId !== undefined) {
    clearCachedWorkspaceEnvelope(userId);
  }
};

export const getStoredLastWorkspace = (userId: string): { storeId: string | null; branchId: string | null } => {
  try {
    const raw = localStorage.getItem(`${LAST_WORKSPACE_KEY}_${userId}`);
    if (!raw) return { storeId: null, branchId: null };
    const parsed = JSON.parse(raw) as { storeId?: string; branchId?: string };
    return {
      storeId: typeof parsed.storeId === 'string' ? parsed.storeId : null,
      branchId: typeof parsed.branchId === 'string' ? parsed.branchId : null,
    };
  } catch {
    return { storeId: null, branchId: null };
  }
};

export const saveStoredLastWorkspace = (
  userId: string,
  storeId: string | null,
  branchId: string | null
): void => {
  try {
    if (!storeId) {
      localStorage.removeItem(`${LAST_WORKSPACE_KEY}_${userId}`);
      return;
    }
    localStorage.setItem(`${LAST_WORKSPACE_KEY}_${userId}`, JSON.stringify({ storeId, branchId }));
  } catch {
    // ignore storage errors
  }
};

export const readLocalOnboardingDraft = (userId: string): OnboardingDraftRecord | null => {
  try {
    const raw = localStorage.getItem(`${LOCAL_DRAFT_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OnboardingDraftRecord;
    if (!parsed || parsed.status !== 'draft') return null;
    return parsed;
  } catch {
    return null;
  }
};

export const writeLocalOnboardingDraft = (userId: string, draft: OnboardingDraftRecord | null): void => {
  try {
    if (!draft) {
      localStorage.removeItem(`${LOCAL_DRAFT_PREFIX}${userId}`);
      return;
    }
    localStorage.setItem(`${LOCAL_DRAFT_PREFIX}${userId}`, JSON.stringify(draft));
  } catch {
    // ignore storage errors
  }
};

export const isChecklistDismissedLocal = (storeId: string): boolean => {
  try {
    return localStorage.getItem(`${CHECKLIST_DISMISSED_PREFIX}${storeId}`) === 'true';
  } catch {
    return false;
  }
};

export const setChecklistDismissedLocal = (storeId: string): void => {
  try {
    localStorage.setItem(`${CHECKLIST_DISMISSED_PREFIX}${storeId}`, 'true');
  } catch {
    // ignore storage errors
  }
};

const getAccessToken = async (): Promise<string | null> => {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
};

const callWorkspaceApi = async <T>(
  path: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  body?: unknown
): Promise<{ ok: boolean; data?: T; error?: string }> => {
  const token = await getAccessToken();
  if (!token) return { ok: false, error: 'Authentication required' };
  try {
    const res = await fetch(`${getApiBaseUrl()}/workspaces${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        error: json?.error?.message || `Request failed (${res.status})`,
      };
    }
    return { ok: true, data: json?.data as T };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
};

/**
 * Legacy fallback when Phase 98 SQL migration hasn't been executed yet:
 * constructs a faithful single-store envelope from existing `profiles` + `stores`.
 */
const buildLegacyEnvelope = async (userId: string): Promise<WorkspacesEnvelope> => {
  const localDraft = readLocalOnboardingDraft(userId);
  if (!supabase) {
    return {
      user_id: userId,
      is_super_admin: false,
      active_store_id: null,
      active_branch_id: null,
      profile_role: 'Owner',
      workspaces: [],
      draft: localDraft,
      pending_invitations: [],
    };
  }

  try {
    const { data: prof } = await supabase
      .from('profiles')
      .select('role, store_id, is_store_owner, custom_permissions, is_active')
      .or(`id.eq.${userId},auth_user_id.eq.${userId}`)
      .limit(1)
      .maybeSingle();

    const isSuper = (prof?.role || '').toLowerCase() === 'super_admin';
    if (!prof?.store_id) {
      return {
        user_id: userId,
        is_super_admin: isSuper,
        active_store_id: null,
        active_branch_id: null,
        profile_role: prof?.role ?? 'Owner',
        workspaces: [],
        draft: localDraft,
        pending_invitations: [],
      };
    }

    const { data: store } = await supabase
      .from('stores')
      .select('id, code, name, logo_url, city, state, is_active, created_at')
      .eq('id', prof.store_id)
      .maybeSingle();

    if (!store) {
      return {
        user_id: userId,
        is_super_admin: isSuper,
        active_store_id: null,
        active_branch_id: null,
        profile_role: prof.role ?? 'Owner',
        workspaces: [],
        draft: localDraft,
        pending_invitations: [],
      };
    }

    const ws: WorkspaceSummary = {
      store_id: store.id,
      code: store.code || 'STORE',
      name: store.name || 'My Store',
      logo_url: store.logo_url ?? null,
      business_type_code: 'dairy_shop',
      status: store.is_active === false ? 'suspended' : 'active',
      onboarding_completed: true,
      structure_type: 'single_shop',
      role: prof.is_store_owner ? 'Owner' : prof.role || 'Cashier',
      is_primary_owner: Boolean(prof.is_store_owner),
      membership_status: prof.is_active === false ? 'suspended' : 'active',
      permissions:
        prof.custom_permissions && typeof prof.custom_permissions === 'object'
          ? (prof.custom_permissions as Record<string, boolean>)
          : {
              pos: true,
              inventory_view: true,
              inventory_edit: true,
              online_orders: true,
              khata: true,
              expenses: true,
              reports: true,
            },
      is_last_used: true,
      city: store.city ?? null,
      state: store.state ?? null,
      country: 'India',
      branch_count: 1,
      branches: [
        {
          id: `${store.id}-main`,
          branch_code: 'MAIN',
          name: `${store.name} — Main`,
          branch_type: 'main',
          city: store.city ?? null,
          state: store.state ?? null,
          is_default: true,
          is_active: true,
        },
      ],
      categories: [],
      settings: null,
      created_at: store.created_at,
    };

    return {
      user_id: userId,
      is_super_admin: isSuper,
      active_store_id: store.id,
      active_branch_id: `${store.id}-main`,
      profile_role: prof.role ?? 'Owner',
      workspaces: [ws],
      draft: localDraft,
      pending_invitations: [],
    };
  } catch {
    return {
      user_id: userId,
      is_super_admin: false,
      active_store_id: null,
      active_branch_id: null,
      profile_role: 'Owner',
      workspaces: [],
      draft: localDraft,
      pending_invitations: [],
    };
  }
};

export const fetchMyWorkspaces = async (
  userId: string,
  forceRefresh = false
): Promise<WorkspacesEnvelope> => {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedEnvelope &&
    cachedUserId === userId &&
    now - cachedAt < WORKSPACE_CACHE_TTL_MS
  ) {
    return cachedEnvelope;
  }
  if (!forceRefresh && inFlightEnvelope && cachedUserId === userId) {
    const res = await inFlightEnvelope;
    if (res) return res;
  }

  cachedUserId = userId;
  const loader = (async (): Promise<WorkspacesEnvelope> => {
    if (supabase) {
      try {
        let rpcTimedOut = false;
        const rpcResult = await withTimeout(
          Promise.resolve(supabase.rpc('fn_get_my_workspaces')),
          WORKSPACE_RPC_TIMEOUT_MS,
          () => {
            rpcTimedOut = true;
            return { data: null, error: null };
          }
        );
        const { data, error } = rpcResult;
        if (!rpcTimedOut && !error && data && typeof data === 'object') {
          const env = data as WorkspacesEnvelope;
          const localDraft = readLocalOnboardingDraft(userId);
          const merged: WorkspacesEnvelope = {
            ...env,
            user_id: env.user_id || userId,
            workspaces: Array.isArray(env.workspaces) ? env.workspaces : [],
            pending_invitations: Array.isArray(env.pending_invitations) ? env.pending_invitations : [],
            draft: env.draft || localDraft || null,
          };
          cachedEnvelope = merged;
          cachedAt = Date.now();
          writeCachedWorkspaceEnvelope(userId, merged);
          return merged;
        }
        if (rpcTimedOut) {
          const persisted = readCachedWorkspaceEnvelope(userId);
          if (persisted) {
            cachedEnvelope = persisted;
            cachedAt = Date.now();
            return persisted;
          }
        }
        if (error && !isMissingPhase98Error(error)) {
          console.warn('Workspace fetch notice:', error.message);
        }
      } catch {
        // Fall through to legacy compatibility envelope
      }
    }

    const legacy = await withTimeout(
      buildLegacyEnvelope(userId),
      WORKSPACE_RPC_TIMEOUT_MS,
      () =>
        readCachedWorkspaceEnvelope(userId) || {
          user_id: userId,
          is_super_admin: false,
          active_store_id: null,
          active_branch_id: null,
          profile_role: 'Owner',
          workspaces: [],
          draft: readLocalOnboardingDraft(userId),
          pending_invitations: [],
        }
    );
    cachedEnvelope = legacy;
    cachedAt = Date.now();
    if (legacy.workspaces.length > 0) {
      writeCachedWorkspaceEnvelope(userId, legacy);
    }
    return legacy;
  })();

  inFlightEnvelope = loader;
  try {
    return await loader;
  } finally {
    if (inFlightEnvelope === loader) {
      inFlightEnvelope = null;
    }
  }
};

export const switchActiveWorkspaceServer = async (
  userId: string,
  storeId: string,
  branchId?: string | null
): Promise<{ success: boolean; error?: string; data?: Record<string, unknown> }> => {
  const safeBranchId = branchId && branchId.endsWith('-main') ? null : branchId ?? null;

  if (supabase) {
    const { data, error } = await supabase.rpc('fn_switch_active_workspace', {
      p_store_id: storeId,
      p_branch_id: safeBranchId,
    });
    if (!error) {
      saveStoredLastWorkspace(userId, storeId, branchId ?? null);
      invalidateWorkspaceCache();
      return { success: true, data: (data || {}) as Record<string, unknown> };
    }
    if (!isMissingPhase98Error(error)) {
      return { success: false, error: error.message };
    }
  }

  // Fallback to Express backend if RPC not available
  const apiRes = await callWorkspaceApi<Record<string, unknown>>('/switch', 'POST', {
    storeId,
    branchId: safeBranchId,
  });
  if (apiRes.ok) {
    saveStoredLastWorkspace(userId, storeId, branchId ?? null);
    invalidateWorkspaceCache();
    return { success: true, data: apiRes.data };
  }

  // Legacy single-store fallback (Phase 98 not yet migrated)
  saveStoredLastWorkspace(userId, storeId, branchId ?? null);
  return { success: true };
};

export const saveOnboardingDraft = async (
  userId: string,
  draft: {
    draftId?: string | null;
    currentStep: number;
    completedSteps: number[];
    payload: Partial<OnboardingPayload>;
    idempotencyKey: string;
  }
): Promise<OnboardingDraftRecord> => {
  const localRecord: OnboardingDraftRecord = {
    id: draft.draftId || `local-${userId}`,
    current_step: draft.currentStep,
    completed_steps: draft.completedSteps,
    payload: draft.payload,
    idempotency_key: draft.idempotencyKey,
    status: 'draft',
    last_saved_at: new Date().toISOString(),
  };
  writeLocalOnboardingDraft(userId, localRecord);

  if (supabase) {
    try {
      const uuidOrNull =
        draft.draftId && !draft.draftId.startsWith('local-') ? draft.draftId : null;
      const { data, error } = await supabase.rpc('fn_save_onboarding_draft', {
        p_current_step: draft.currentStep,
        p_completed_steps: draft.completedSteps,
        p_payload: draft.payload,
        p_draft_id: uuidOrNull,
        p_idempotency_key: draft.idempotencyKey,
      });
      if (!error && data && typeof data === 'object') {
        const saved = data as OnboardingDraftRecord;
        writeLocalOnboardingDraft(userId, saved);
        return saved;
      }
    } catch {
      // keep local draft safely
    }
  }

  return localRecord;
};

export const createBusinessWorkspace = async (
  userId: string,
  payload: OnboardingPayload,
  idempotencyKey: string,
  draftId?: string | null
): Promise<{
  success: boolean;
  storeId?: string;
  storeCode?: string;
  storeName?: string;
  branchId?: string | null;
  alreadyCreated?: boolean;
  error?: string;
}> => {
  const uuidDraftId = draftId && !draftId.startsWith('local-') ? draftId : null;
  const rawCountry = (payload.location?.country || '').trim();
  const rawCc = (payload.location?.countryCode || '').trim().toUpperCase();
  const normalizedCountryCode =
    rawCc === '+91' || rawCc === '91' || rawCc === '0091' || rawCc === 'IND' || rawCc === 'INDIA' ||
    (!rawCc && rawCountry.toLowerCase() === 'india')
      ? 'IN'
      : rawCc || 'IN';
  const normalizedPayload: OnboardingPayload = {
    ...payload,
    location: {
      ...payload.location,
      country: rawCountry || 'India',
      countryCode: normalizedCountryCode,
    },
  };

  if (supabase) {
    const { data, error } = await supabase.rpc('fn_create_business_workspace', {
      p_payload: normalizedPayload,
      p_idempotency_key: idempotencyKey,
      p_draft_id: uuidDraftId,
    });

    if (!error && data && typeof data === 'object') {
      const r = data as Record<string, any>;
      writeLocalOnboardingDraft(userId, null);
      saveStoredLastWorkspace(userId, r.store_id, r.branch_id ?? null);
      invalidateWorkspaceCache();
      return {
        success: true,
        storeId: r.store_id,
        storeCode: r.store_code,
        storeName: r.store_name,
        branchId: r.branch_id ?? null,
        alreadyCreated: Boolean(r.already_created),
      };
    }

    if (error && !isMissingPhase98Error(error)) {
      return { success: false, error: error.message };
    }
  }

  // Fallback to Express backend API
  const apiRes = await callWorkspaceApi<Record<string, any>>('/', 'POST', {
    idempotencyKey,
    draftId: uuidDraftId,
    payload: normalizedPayload,
  });

  if (apiRes.ok && apiRes.data) {
    writeLocalOnboardingDraft(userId, null);
    saveStoredLastWorkspace(userId, apiRes.data.store_id, apiRes.data.branch_id ?? null);
    invalidateWorkspaceCache();
    return {
      success: true,
      storeId: apiRes.data.store_id,
      storeCode: apiRes.data.store_code,
      storeName: apiRes.data.store_name,
      branchId: apiRes.data.branch_id ?? null,
      alreadyCreated: Boolean(apiRes.data.already_created),
    };
  }

  return {
    success: false,
    error:
      apiRes.error ||
      'Please apply supabase/98_phase98_multi_business_onboarding.sql in Supabase SQL Editor to enable multi-business creation.',
  };
};

export const acceptBusinessInvitation = async (
  userId: string,
  token: string,
  options?: { autoSwitch?: boolean }
): Promise<{
  success: boolean;
  storeId?: string;
  storeName?: string;
  branchId?: string | null;
  role?: string;
  error?: string;
}> => {
  const clean = token.trim();
  if (!clean) return { success: false, error: 'Invitation token is required.' };
  const autoSwitch = options?.autoSwitch !== false;

  if (supabase) {
    const { data, error } = await supabase.rpc('fn_accept_business_invitation', { p_token: clean });
    if (!error && data && typeof data === 'object') {
      const r = data as Record<string, any>;
      if (autoSwitch) {
        saveStoredLastWorkspace(userId, r.store_id, r.branch_id ?? null);
      }
      invalidateWorkspaceCache();
      return {
        success: true,
        storeId: r.store_id,
        storeName: r.store_name ?? undefined,
        branchId: r.branch_id ?? null,
        role: r.role,
      };
    }
    if (error && !isMissingPhase98Error(error)) {
      return { success: false, error: error.message };
    }
  }

  const apiRes = await callWorkspaceApi<Record<string, any>>('/invitations/accept', 'POST', {
    token: clean,
  });
  if (apiRes.ok && apiRes.data) {
    if (autoSwitch) {
      saveStoredLastWorkspace(userId, apiRes.data.store_id, apiRes.data.branch_id ?? null);
    }
    invalidateWorkspaceCache();
    return {
      success: true,
      storeId: apiRes.data.store_id,
      storeName: apiRes.data.store_name ?? undefined,
      branchId: apiRes.data.branch_id ?? null,
      role: apiRes.data.role,
    };
  }

  return { success: false, error: apiRes.error || 'Could not accept invitation.' };
};

export const createBusinessInvitation = async (input: {
  storeId: string;
  email: string;
  role: 'Admin' | 'Manager' | 'Cashier' | 'inventory_staff' | 'packer' | 'delivery_boy';
  branchId?: string | null;
}): Promise<{ success: boolean; inviteToken?: string; expiresAt?: string; error?: string }> => {
  if (supabase) {
    const { data, error } = await supabase.rpc('fn_create_business_invitation', {
      p_store_id: input.storeId,
      p_email: input.email.trim(),
      p_role: input.role,
      p_branch_id: input.branchId ?? null,
    });
    if (!error && data && typeof data === 'object') {
      const r = data as Record<string, any>;
      return {
        success: true,
        inviteToken: r.invite_token,
        expiresAt: r.expires_at,
      };
    }
    if (error && !isMissingPhase98Error(error)) {
      return { success: false, error: error.message };
    }
  }

  const apiRes = await callWorkspaceApi<Record<string, any>>('/invitations', 'POST', input);
  if (apiRes.ok && apiRes.data) {
    return {
      success: true,
      inviteToken: apiRes.data.invite_token,
      expiresAt: apiRes.data.expires_at,
    };
  }
  return { success: false, error: apiRes.error || 'Failed to create invitation.' };
};

export interface BusinessTypeChangePreview {
  currentTypeLabel: string;
  nextTypeLabel: string;
  supportNote?: string;
  newlySuggestedModules: string[];
  preservedGuarantees: string[];
}

export const previewBusinessTypeChange = (
  currentTypeCode: string,
  nextTypeCode: string
): BusinessTypeChangePreview => {
  const currentDef = getBusinessTypeByCode(currentTypeCode);
  const nextDef = getBusinessTypeByCode(nextTypeCode);
  const allModules = [...INVENTORY_MODULES, ...BUSINESS_MODULES];
  const suggestedKeys = new Set([
    ...(nextDef?.suggestedInventoryModules || []),
    ...(nextDef?.suggestedBusinessModules || []),
  ]);
  const newlySuggestedModules = Array.from(suggestedKeys).map(
    (k) => allModules.find((m) => m.key === k)?.label || k
  );

  return {
    currentTypeLabel: currentDef?.name || currentTypeCode,
    nextTypeLabel: nextDef?.name || nextTypeCode,
    supportNote: nextDef?.supportNote,
    newlySuggestedModules,
    preservedGuarantees: [
      'All existing products and SKUs',
      'All sales, invoices, and payment history',
      'All stock quantities, batches, and expiry dates',
      'All customers, Udhar Khata, and suppliers',
    ],
  };
};

export const changeBusinessType = async (
  storeId: string,
  newTypeCode: string,
  customTypeName?: string
): Promise<{ success: boolean; error?: string }> => {
  if (supabase) {
    const { error } = await supabase.rpc('fn_change_business_type', {
      p_store_id: storeId,
      p_new_type_code: newTypeCode,
      p_custom_type_name: customTypeName || null,
    });
    if (!error) {
      invalidateWorkspaceCache();
      return { success: true };
    }
    if (!isMissingPhase98Error(error)) {
      return { success: false, error: error.message };
    }
  }

  const apiRes = await callWorkspaceApi(`/${storeId}/business-type`, 'PATCH', {
    businessTypeCode: newTypeCode,
    customBusinessType: customTypeName || null,
  });
  if (apiRes.ok) {
    invalidateWorkspaceCache();
    return { success: true };
  }
  return { success: false, error: apiRes.error || 'Could not update business type.' };
};

export const updateBusinessSettings = async (
  storeId: string,
  patch: {
    businessName?: string;
    inventoryModules?: Record<string, boolean>;
    businessModules?: Record<string, boolean>;
    billingPreferences?: Record<string, unknown>;
    regionalSettings?: Record<string, unknown>;
    taxSettings?: Record<string, unknown>;
    onboardingChecklistDismissed?: boolean;
  }
): Promise<{ success: boolean; error?: string }> => {
  if (supabase) {
    try {
      if (patch.businessName) {
        const { error: nameErr } = await supabase
          .from('stores')
          .update({ name: patch.businessName.trim() })
          .eq('id', storeId);
        if (nameErr) return { success: false, error: nameErr.message };
      }
      const upsertRow: Record<string, unknown> = { store_id: storeId };
      if (patch.inventoryModules) upsertRow.inventory_modules = patch.inventoryModules;
      if (patch.businessModules) upsertRow.business_modules = patch.businessModules;
      if (patch.billingPreferences) upsertRow.billing_preferences = patch.billingPreferences;
      if (patch.regionalSettings) upsertRow.regional_settings = patch.regionalSettings;
      if (patch.taxSettings) upsertRow.tax_settings = patch.taxSettings;
      if (typeof patch.onboardingChecklistDismissed === 'boolean') {
        upsertRow.onboarding_checklist_dismissed = patch.onboardingChecklistDismissed;
      }
      const { error } = await supabase
        .from('business_settings')
        .upsert(upsertRow, { onConflict: 'store_id' });
      if (!error) {
        invalidateWorkspaceCache();
        return { success: true };
      }
      if (!isMissingPhase98Error(error)) {
        return { success: false, error: error.message };
      }
    } catch {
      // fall through
    }
  }

  const apiRes = await callWorkspaceApi(`/${storeId}/settings`, 'PATCH', patch);
  if (apiRes.ok) {
    invalidateWorkspaceCache();
    return { success: true };
  }
  return { success: false, error: apiRes.error || 'Could not update business settings.' };
};

export const completeLegacyBusinessLocation = async (input: {
  storeId: string;
  stateName: string;
  city?: string;
  pincode?: string;
  address?: string;
}): Promise<{ success: boolean; error?: string }> => {
  if (!supabase) return { success: false, error: 'Cloud database is not connected.' };
  if (!input.storeId) return { success: false, error: 'No active business selected.' };

  const { error } = await supabase.rpc('fn_complete_legacy_business_location', {
    p_store_id: input.storeId,
    p_country_code: 'IN',
    p_state_name: input.stateName,
    p_city: input.city?.trim() || null,
    p_pincode: input.pincode?.trim() || null,
    p_address: input.address?.trim() || null,
  });

  if (error) return { success: false, error: error.message };
  invalidateWorkspaceCache();
  clearStateCatalogueCache();
  return { success: true };
};

export const addBusinessCategory = async (
  storeId: string,
  category: { key: string; name: string; parentKey?: string | null; isCustom?: boolean }
): Promise<{ success: boolean; row?: WorkspaceCategory; error?: string }> => {
  if (supabase) {
    const { data, error } = await supabase
      .from('business_categories')
      .upsert(
        {
          store_id: storeId,
          category_key: category.key.trim().toLowerCase(),
          name: category.name.trim(),
          parent_key: category.parentKey ?? null,
          is_custom: category.isCustom ?? true,
          is_archived: false,
        },
        { onConflict: 'store_id,category_key' }
      )
      .select('*')
      .single();
    if (!error && data) {
      invalidateWorkspaceCache();
      return { success: true, row: data as WorkspaceCategory };
    }
    if (error && !isMissingPhase98Error(error)) {
      return { success: false, error: error.message };
    }
  }

  const apiRes = await callWorkspaceApi<WorkspaceCategory>(`/${storeId}/categories`, 'POST', {
    categoryKey: category.key,
    name: category.name,
    parentKey: category.parentKey ?? null,
    isCustom: category.isCustom ?? true,
  });
  if (apiRes.ok && apiRes.data) {
    invalidateWorkspaceCache();
    return { success: true, row: apiRes.data };
  }
  return { success: false, error: apiRes.error || 'Failed to save category.' };
};

export const archiveBusinessCategory = async (
  storeId: string,
  categoryId: string,
  archived = true
): Promise<{ success: boolean; error?: string }> => {
  if (!supabase) return { success: false, error: 'Database not connected.' };
  const { error } = await supabase
    .from('business_categories')
    .update({ is_archived: archived })
    .eq('id', categoryId)
    .eq('store_id', storeId);
  if (error) return { success: false, error: error.message };
  invalidateWorkspaceCache();
  return { success: true };
};

export const addBusinessBranch = async (
  storeId: string,
  input: {
    branchCode: string;
    name: string;
    branchType: 'main' | 'branch' | 'warehouse' | 'dark_store';
    phone?: string;
    address?: string;
    city?: string;
    state?: string;
    pincode?: string;
  }
): Promise<{ success: boolean; branch?: WorkspaceBranch; error?: string }> => {
  if (supabase) {
    const { data, error } = await supabase
      .from('business_branches')
      .insert({
        store_id: storeId,
        branch_code: input.branchCode.trim().toUpperCase(),
        name: input.name.trim(),
        branch_type: input.branchType,
        phone: input.phone?.trim() || null,
        address: input.address?.trim() || null,
        city: input.city?.trim() || null,
        state: input.state?.trim() || null,
        pincode: input.pincode?.trim() || null,
        is_default: false,
        is_active: true,
      })
      .select('*')
      .single();
    if (!error && data) {
      invalidateWorkspaceCache();
      return { success: true, branch: data as WorkspaceBranch };
    }
    if (error && !isMissingPhase98Error(error)) {
      return { success: false, error: error.message };
    }
  }

  const apiRes = await callWorkspaceApi<WorkspaceBranch>(`/${storeId}/branches`, 'POST', input);
  if (apiRes.ok && apiRes.data) {
    invalidateWorkspaceCache();
    return { success: true, branch: apiRes.data };
  }
  return { success: false, error: apiRes.error || 'Failed to add branch.' };
};

export const exportBusinessDataSnapshot = (workspace: WorkspaceSummary): void => {
  const payload = {
    exportedAt: new Date().toISOString(),
    application: 'Quiker ERP',
    business: {
      id: workspace.store_id,
      code: workspace.code,
      name: workspace.name,
      legalName: workspace.legal_name,
      businessType: workspace.business_type_code,
      customBusinessType: workspace.custom_business_type,
      ownershipType: workspace.ownership_type,
      operatingModel: workspace.operating_model,
      status: workspace.status,
      city: workspace.city,
      state: workspace.state,
      country: workspace.country,
    },
    branches: workspace.branches,
    categories: workspace.categories,
    settings: workspace.settings,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `quiker-erp-${workspace.code.toLowerCase()}-business-config.json`;
  a.click();
  URL.revokeObjectURL(url);
};

export interface WorkspaceDataSummary {
  products: number;
  sales: number;
  invoices: number;
  workers: number;
  branches: number;
  customers: number;
}

export const fetchWorkspaceSummary = async (
  storeId: string
): Promise<WorkspaceDataSummary | null> => {
  if (!supabase || !storeId) return null;
  try {
    const { data, error } = await supabase.rpc('fn_get_workspace_summary', {
      p_store_id: storeId,
    });
    if (!error && data && typeof data === 'object') {
      const row = data as Record<string, unknown>;
      return {
        products: Number(row.products ?? 0),
        sales: Number(row.sales ?? 0),
        invoices: Number(row.invoices ?? 0),
        workers: Number(row.workers ?? 0),
        branches: Number(row.branches ?? 0),
        customers: Number(row.customers ?? 0),
      };
    }
  } catch {
    // Non-blocking fallback
  }
  return null;
};

export const archiveWorkspaceServer = async (
  storeId: string,
  reason?: string
): Promise<{ success: boolean; error?: string; nextStoreId?: string | null }> => {
  if (!supabase) return { success: false, error: 'Database not connected.' };
  try {
    const { data, error } = await supabase.rpc('fn_archive_workspace', {
      p_store_id: storeId,
      p_reason: reason?.trim() || null,
    });
    if (error) {
      return { success: false, error: error.message };
    }
    const result = (data || {}) as { success?: boolean; error?: string; next_store_id?: string | null };
    if (!result.success) {
      return { success: false, error: result.error || 'Could not archive workspace.' };
    }
    invalidateWorkspaceCache();
    return { success: true, nextStoreId: result.next_store_id ?? null };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to archive workspace.' };
  }
};

export const deleteWorkspacePermanentlyServer = async (
  storeId: string,
  confirmCode: string,
  reason?: string
): Promise<{
  success: boolean;
  error?: string;
  nextStoreId?: string | null;
  nextBranchId?: string | null;
  remainingWorkspaces?: number;
}> => {
  if (!supabase) return { success: false, error: 'Database not connected.' };
  const cleanCode = confirmCode.trim();
  if (!cleanCode) {
    return { success: false, error: 'Please enter the exact workspace code to confirm.' };
  }
  try {
    const { data, error } = await supabase.rpc('fn_delete_workspace_permanently', {
      p_store_id: storeId,
      p_confirm_code: cleanCode,
      p_reason: reason?.trim() || null,
    });
    if (error) {
      if (isMissingPhase98Error(error) || /fn_delete_workspace_permanently/i.test(error.message || '')) {
        return {
          success: false,
          error:
            'Please run SQL migration 117 (supabase/migrations/117_phase117_permanent_account_and_workspace_delete.sql) in Supabase SQL Editor first.',
        };
      }
      return { success: false, error: error.message };
    }
    const result = (data || {}) as {
      success?: boolean;
      error?: string;
      next_store_id?: string | null;
      next_branch_id?: string | null;
      remaining_workspaces?: number;
    };
    if (!result.success) {
      return { success: false, error: result.error || 'Could not permanently delete workspace.' };
    }
    invalidateWorkspaceCache();
    clearStateCatalogueCache();
    return {
      success: true,
      nextStoreId: result.next_store_id ?? null,
      nextBranchId: result.next_branch_id ?? null,
      remainingWorkspaces: Number(result.remaining_workspaces ?? 0),
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to permanently delete workspace.',
    };
  }
};

export const updateBusinessBranchServer = async (
  storeId: string,
  branchId: string,
  input: {
    name: string;
    branchType?: 'main' | 'branch' | 'warehouse' | 'dark_store';
    phone?: string;
    address?: string;
    city?: string;
    state?: string;
    pincode?: string;
  }
): Promise<{ success: boolean; error?: string }> => {
  if (!supabase) return { success: false, error: 'Database not connected.' };
  try {
    const { data, error } = await supabase.rpc('fn_update_business_branch', {
      p_store_id: storeId,
      p_branch_id: branchId,
      p_name: input.name.trim(),
      p_branch_type: input.branchType ?? null,
      p_phone: input.phone?.trim() || null,
      p_address: input.address?.trim() || null,
      p_city: input.city?.trim() || null,
      p_state: input.state?.trim() || null,
      p_pincode: input.pincode?.trim() || null,
    });
    if (error) return { success: false, error: error.message };
    const result = (data || {}) as { success?: boolean; error?: string };
    if (!result.success) return { success: false, error: result.error || 'Could not update branch.' };
    invalidateWorkspaceCache();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to update branch.' };
  }
};

export const setDefaultBranchServer = async (
  storeId: string,
  branchId: string
): Promise<{ success: boolean; error?: string }> => {
  if (!supabase) return { success: false, error: 'Database not connected.' };
  try {
    const { data, error } = await supabase.rpc('fn_set_default_branch', {
      p_store_id: storeId,
      p_branch_id: branchId,
    });
    if (error) return { success: false, error: error.message };
    const result = (data || {}) as { success?: boolean; error?: string };
    if (!result.success) return { success: false, error: result.error || 'Could not set default branch.' };
    invalidateWorkspaceCache();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to set default branch.' };
  }
};

export const archiveBusinessBranchServer = async (
  storeId: string,
  branchId: string
): Promise<{ success: boolean; error?: string }> => {
  if (!supabase) return { success: false, error: 'Database not connected.' };
  try {
    const { data, error } = await supabase.rpc('fn_archive_business_branch', {
      p_store_id: storeId,
      p_branch_id: branchId,
    });
    if (error) return { success: false, error: error.message };
    const result = (data || {}) as { success?: boolean; error?: string };
    if (!result.success) return { success: false, error: result.error || 'Could not archive branch.' };
    invalidateWorkspaceCache();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to archive branch.' };
  }
};

export interface AccountDeletionPreview {
  email: string;
  ownedStores: Array<{ store_id: string; code: string; name: string }>;
  membershipsCount: number;
}

export const fetchAccountDeletionPreview = async (): Promise<AccountDeletionPreview | null> => {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('fn_get_my_account_deletion_preview');
    if (error || !data || typeof data !== 'object') return null;
    const row = data as {
      success?: boolean;
      email?: string;
      owned_stores?: Array<{ store_id: string; code: string; name: string }>;
      memberships_count?: number;
    };
    if (!row.success) return null;
    return {
      email: row.email || '',
      ownedStores: Array.isArray(row.owned_stores) ? row.owned_stores : [],
      membershipsCount: Number(row.memberships_count ?? 0),
    };
  } catch {
    return null;
  }
};

export const deleteMyAccountPermanentlyServer = async (
  confirmEmail: string,
  reason?: string
): Promise<{
  success: boolean;
  error?: string;
  deletedStoresCount?: number;
  transferredStoresCount?: number;
}> => {
  const cleanEmail = confirmEmail.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { success: false, error: 'Please type your exact account email address to confirm.' };
  }

  if (supabase) {
    try {
      const { data, error } = await supabase.rpc('fn_delete_my_account_permanently', {
        p_confirm_email: cleanEmail,
        p_reason: reason?.trim() || null,
      });

      if (!error && data && typeof data === 'object') {
        const result = data as {
          success?: boolean;
          error?: string;
          deleted_stores_count?: number;
          transferred_stores_count?: number;
        };
        if (result.success) {
          invalidateWorkspaceCache();
          clearStateCatalogueCache();
          return {
            success: true,
            deletedStoresCount: Number(result.deleted_stores_count ?? 0),
            transferredStoresCount: Number(result.transferred_stores_count ?? 0),
          };
        }
        // Only fall through to Express Admin API if RPC specifically reported a permission error on auth.users
        if (!/permission denied.*users|must be owner/i.test(result.error || '')) {
          return { success: false, error: result.error || 'Could not delete account.' };
        }
      } else if (error && !/could not find the function|fn_delete_my_account_permanently|permission denied/i.test(error.message || '')) {
        return { success: false, error: error.message };
      }
    } catch {
      // Fallback to backend admin API below
    }
  }

  // Backend fallback using Supabase Admin API (service_role)
  const token = await getAccessToken();
  if (!token) {
    return { success: false, error: 'Authentication required. Please sign in again.' };
  }

  try {
    const res = await fetch(`${getApiBaseUrl()}/auth/account`, {
      method: 'DELETE',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ confirmEmail: cleanEmail, reason: reason?.trim() || undefined }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        success: false,
        error:
          json?.error?.message ||
          'Please run SQL migration 117 (supabase/migrations/117_phase117_permanent_account_and_workspace_delete.sql) in Supabase SQL Editor.',
      };
    }
    invalidateWorkspaceCache();
    clearStateCatalogueCache();
    return {
      success: true,
      deletedStoresCount: Number(json?.data?.deletedStoresCount ?? 0),
      transferredStoresCount: Number(json?.data?.transferredStoresCount ?? 0),
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : 'Please run SQL migration 117 in Supabase SQL Editor to enable permanent account deletion.',
    };
  }
};
