import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ENV } from '../config/env.js';
import { isSupabaseConfigured } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { isDevAuthAllowed } from '../middleware/authMiddleware.js';
import type {
  AddCategoryInput,
  ChangeBusinessTypeInput,
  CreateBranchInput,
  CreateInvitationInput,
  CreateWorkspaceInput,
  SaveDraftInput,
  UpdateBusinessSettingsInput,
} from '../schemas/workspaceSchemas.js';

export interface WorkspaceCaller {
  userId: string;
  email: string;
  role: string;
  fullName?: string;
  accessToken: string | null;
}

// ---------------------------------------------------------------------------
// In-memory store strictly for unit tests & ALLOW_DEV_AUTH local mode
// ---------------------------------------------------------------------------

interface SimBranch {
  id: string;
  store_id: string;
  branch_code: string;
  name: string;
  branch_type: string;
  city: string;
  state: string;
  is_default: boolean;
  is_active: boolean;
}

interface SimCategory {
  id: string;
  category_key: string;
  name: string;
  parent_key?: string | null;
  is_custom: boolean;
  is_archived: boolean;
}

interface SimWorkspace {
  store_id: string;
  code: string;
  name: string;
  legal_name: string;
  logo_url: string | null;
  owner_auth_user_id: string;
  business_type_code: string;
  custom_business_type: string | null;
  ownership_type: string;
  operating_model: string;
  status: 'active' | 'suspended' | 'onboarding' | 'archived';
  onboarding_completed: boolean;
  structure_type: string;
  city: string;
  state: string;
  country: string;
  idempotency_key: string;
  branches: SimBranch[];
  categories: SimCategory[];
  settings: Record<string, unknown>;
  created_at: string;
}

interface SimMembership {
  auth_user_id: string;
  store_id: string;
  role: string;
  is_primary_owner: boolean;
  status: 'active' | 'suspended';
  default_branch_id: string | null;
  permissions: Record<string, boolean>;
  last_accessed_at: string;
}

interface SimDraft {
  id: string;
  auth_user_id: string;
  current_step: number;
  completed_steps: number[];
  payload: Record<string, unknown>;
  idempotency_key: string | null;
  status: 'draft' | 'completed';
  last_saved_at: string;
}

interface SimInvitation {
  id: string;
  store_id: string;
  branch_id: string | null;
  email: string;
  role: string;
  permissions: Record<string, boolean>;
  token_hash: string;
  status: 'pending' | 'accepted' | 'expired' | 'revoked';
  invited_by: string;
  expires_at: string;
}

const simStores = new Map<string, SimWorkspace>();
const simMemberships: SimMembership[] = [];
const simDrafts = new Map<string, SimDraft>();
const simActiveStore = new Map<string, { storeId: string; branchId: string | null }>();
const simInvitations = new Map<string, SimInvitation>();

export const resetSimulatedWorkspaces = (): void => {
  simStores.clear();
  simMemberships.length = 0;
  simDrafts.clear();
  simActiveStore.clear();
  simInvitations.clear();
};

const getUserSupabase = (accessToken: string | null): SupabaseClient | null => {
  if (!isSupabaseConfigured() || !accessToken) return null;
  const anonKey = ENV.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '';
  if (!ENV.SUPABASE_URL || !anonKey) return null;
  return createClient(ENV.SUPABASE_URL, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
};

const shouldSimulate = (caller: WorkspaceCaller): boolean =>
  isDevAuthAllowed() && (!isSupabaseConfigured() || !caller.accessToken);

const assertRealBackend = (client: SupabaseClient | null, caller: WorkspaceCaller) => {
  if (!client && !shouldSimulate(caller)) {
    throw new AppError('Workspace service unavailable', 503, 'WORKSPACE_SERVICE_UNAVAILABLE');
  }
};

const hashInviteToken = (rawToken: string): string =>
  createHash('sha256').update(rawToken.trim()).digest('hex');

const ensureMembership = (userId: string, storeId: string, requireOwner = false): SimMembership => {
  const mem = simMemberships.find(
    (m) => m.auth_user_id === userId && m.store_id === storeId && m.status === 'active'
  );
  if (!mem) {
    throw new AppError('You do not have access to this business workspace', 403, 'FORBIDDEN');
  }
  if (requireOwner && !mem.is_primary_owner && !['owner', 'store_admin'].includes(mem.role.toLowerCase())) {
    throw new AppError('Only the business owner can perform this action', 403, 'FORBIDDEN');
  }
  return mem;
};

export const getMyWorkspaces = async (caller: WorkspaceCaller) => {
  const client = getUserSupabase(caller.accessToken);
  if (client) {
    const { data, error } = await client.rpc('fn_get_my_workspaces');
    if (error) throw new AppError(error.message, 400, 'WORKSPACE_FETCH_FAILED');
    return { source: 'cloud' as const, data };
  }

  assertRealBackend(client, caller);
  const active = simActiveStore.get(caller.userId) ?? null;
  const workspaces = simMemberships
    .filter((m) => m.auth_user_id === caller.userId && (m.status === 'active' || m.status === 'suspended'))
    .map((m) => {
      const store = simStores.get(m.store_id);
      if (!store) return null;
      return {
        store_id: store.store_id,
        code: store.code,
        name: store.name,
        legal_name: store.legal_name,
        logo_url: store.logo_url,
        business_type_code: store.business_type_code,
        custom_business_type: store.custom_business_type,
        ownership_type: store.ownership_type,
        operating_model: store.operating_model,
        status: store.status,
        onboarding_completed: store.onboarding_completed,
        structure_type: store.structure_type,
        role: m.role,
        is_primary_owner: m.is_primary_owner,
        membership_status: m.status,
        permissions: m.permissions,
        default_branch_id: m.default_branch_id,
        is_last_used: active?.storeId === store.store_id,
        city: store.city,
        state: store.state,
        country: store.country,
        branch_count: store.branches.filter((b) => b.is_active).length,
        branches: store.branches.filter((b) => b.is_active),
        categories: store.categories.filter((c) => !c.is_archived),
        settings: store.settings,
        last_accessed_at: m.last_accessed_at,
        created_at: store.created_at,
      };
    })
    .filter(Boolean);

  const draft = Array.from(simDrafts.values()).find(
    (d) => d.auth_user_id === caller.userId && d.status === 'draft'
  ) ?? null;

  const pendingInvitations = Array.from(simInvitations.values())
    .filter(
      (i) =>
        i.status === 'pending' &&
        i.email.toLowerCase() === caller.email.toLowerCase() &&
        new Date(i.expires_at).getTime() > Date.now()
    )
    .map((i) => ({
      id: i.id,
      store_id: i.store_id,
      store_name: simStores.get(i.store_id)?.name ?? 'Quiker Store',
      store_code: simStores.get(i.store_id)?.code ?? '',
      role: i.role,
      expires_at: i.expires_at,
    }));

  return {
    source: 'simulation' as const,
    data: {
      user_id: caller.userId,
      is_super_admin: caller.role === 'super_admin',
      active_store_id: active?.storeId ?? null,
      active_branch_id: active?.branchId ?? null,
      profile_role: caller.role,
      workspaces,
      draft,
      pending_invitations: pendingInvitations,
    },
  };
};

export const createWorkspace = async (caller: WorkspaceCaller, input: CreateWorkspaceInput) => {
  const client = getUserSupabase(caller.accessToken);
  if (client) {
    const { data, error } = await client.rpc('fn_create_business_workspace', {
      p_payload: input.payload,
      p_idempotency_key: input.idempotencyKey,
      p_draft_id: input.draftId ?? null,
    });
    if (error) throw new AppError(error.message, 400, 'WORKSPACE_CREATE_FAILED');
    return { source: 'cloud' as const, data };
  }

  assertRealBackend(client, caller);
  const existing = Array.from(simStores.values()).find(
    (s) => s.owner_auth_user_id === caller.userId && s.idempotency_key === input.idempotencyKey
  );
  if (existing) {
    return {
      source: 'simulation' as const,
      data: {
        already_created: true,
        store_id: existing.store_id,
        store_code: existing.code,
        store_name: existing.name,
        branch_id: existing.branches[0]?.id ?? null,
      },
    };
  }

  const storeId = randomUUID();
  const branchId = randomUUID();
  const code =
    input.payload.businessCode?.trim().toUpperCase() ||
    `QKR-${storeId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;

  const defaultBranch: SimBranch = {
    id: branchId,
    store_id: storeId,
    branch_code: 'MAIN',
    name: input.payload.defaultBranchName?.trim() || `${input.payload.businessName} — Main`,
    branch_type: input.payload.structureType === 'multiple_warehouses' ? 'warehouse' : 'main',
    city: input.payload.location.city || '',
    state: input.payload.location.state || '',
    is_default: true,
    is_active: true,
  };

  const store: SimWorkspace = {
    store_id: storeId,
    code,
    name: input.payload.businessName,
    legal_name: input.payload.legalBusinessName || '',
    logo_url: input.payload.logoUrl ?? null,
    owner_auth_user_id: caller.userId,
    business_type_code: input.payload.primaryBusinessType,
    custom_business_type: input.payload.customBusinessType || null,
    ownership_type: input.payload.ownershipType,
    operating_model: input.payload.operatingModel,
    status: 'active',
    onboarding_completed: true,
    structure_type: input.payload.structureType,
    city: input.payload.location.city || '',
    state: input.payload.location.state || '',
    country: input.payload.location.country || 'India',
    idempotency_key: input.idempotencyKey,
    branches: [defaultBranch],
    categories: input.payload.selectedCategories.map((c) => ({
      id: randomUUID(),
      category_key: c.key.toLowerCase(),
      name: c.name,
      parent_key: c.parentKey ?? null,
      is_custom: Boolean(c.isCustom),
      is_archived: false,
    })),
    settings: {
      primary_business_type: input.payload.primaryBusinessType,
      custom_business_type: input.payload.customBusinessType || null,
      ownership_type: input.payload.ownershipType,
      operating_model: input.payload.operatingModel,
      inventory_modules: input.payload.inventoryModules,
      business_modules: input.payload.businessModules,
      billing_preferences: input.payload.billingPreferences,
      regional_settings: input.payload.regionalSettings,
      tax_settings: {
        gst_registered: input.payload.tax.gstRegistered,
        gstin: input.payload.tax.gstRegistered ? input.payload.tax.gstin || null : null,
        registered_business_name: input.payload.tax.registeredBusinessName || null,
        pricing_mode: input.payload.tax.pricingMode,
      },
      onboarding_checklist_dismissed: false,
    },
    created_at: new Date().toISOString(),
  };

  simStores.set(storeId, store);
  simMemberships.push({
    auth_user_id: caller.userId,
    store_id: storeId,
    role: 'Owner',
    is_primary_owner: true,
    status: 'active',
    default_branch_id: branchId,
    permissions: {
      pos: true,
      inventory_view: true,
      inventory_edit: true,
      online_orders: true,
      khata: true,
      expenses: true,
      reports: true,
    },
    last_accessed_at: new Date().toISOString(),
  });
  simActiveStore.set(caller.userId, { storeId, branchId });

  for (const draft of simDrafts.values()) {
    if (draft.auth_user_id === caller.userId && draft.status === 'draft') {
      draft.status = 'completed';
    }
  }

  return {
    source: 'simulation' as const,
    data: {
      already_created: false,
      store_id: storeId,
      store_code: code,
      store_name: store.name,
      branch_id: branchId,
      plan_id: 'free',
      requested_plan_id: input.payload.planId || 'free',
    },
  };
};

export const switchWorkspace = async (
  caller: WorkspaceCaller,
  storeId: string,
  branchId?: string | null
) => {
  const client = getUserSupabase(caller.accessToken);
  if (client) {
    const { data, error } = await client.rpc('fn_switch_active_workspace', {
      p_store_id: storeId,
      p_branch_id: branchId ?? null,
    });
    if (error) {
      const status = error.message.includes('FORBIDDEN') || error.message.includes('SUSPENDED') ? 403 : 400;
      throw new AppError(error.message, status, 'WORKSPACE_SWITCH_FAILED');
    }
    return { source: 'cloud' as const, data };
  }

  assertRealBackend(client, caller);
  const mem = ensureMembership(caller.userId, storeId);
  const store = simStores.get(storeId);
  if (!store) throw new AppError('Business workspace not found', 404, 'NOT_FOUND');
  if (store.status === 'suspended') {
    throw new AppError('This business workspace is currently suspended', 403, 'BUSINESS_SUSPENDED');
  }

  let resolvedBranchId = branchId ?? null;
  if (resolvedBranchId) {
    const branch = store.branches.find((b) => b.id === resolvedBranchId && b.is_active);
    if (!branch) throw new AppError('Invalid branch for this business', 400, 'INVALID_BRANCH');
  } else {
    resolvedBranchId = mem.default_branch_id ?? store.branches[0]?.id ?? null;
  }

  mem.last_accessed_at = new Date().toISOString();
  mem.default_branch_id = resolvedBranchId;
  simActiveStore.set(caller.userId, { storeId, branchId: resolvedBranchId });

  return {
    source: 'simulation' as const,
    data: {
      store_id: storeId,
      branch_id: resolvedBranchId,
      store_name: store.name,
      store_code: store.code,
      role: mem.role,
      is_store_owner: mem.is_primary_owner,
    },
  };
};

export const saveDraft = async (caller: WorkspaceCaller, input: SaveDraftInput) => {
  const client = getUserSupabase(caller.accessToken);
  if (client) {
    const { data, error } = await client.rpc('fn_save_onboarding_draft', {
      p_current_step: input.currentStep,
      p_completed_steps: input.completedSteps,
      p_payload: input.payload,
      p_draft_id: input.draftId ?? null,
      p_idempotency_key: input.idempotencyKey ?? null,
    });
    if (error) throw new AppError(error.message, 400, 'DRAFT_SAVE_FAILED');
    return { source: 'cloud' as const, data };
  }

  assertRealBackend(client, caller);
  const existing = Array.from(simDrafts.values()).find(
    (d) => d.auth_user_id === caller.userId && d.status === 'draft'
  );
  const draft: SimDraft = existing ?? {
    id: randomUUID(),
    auth_user_id: caller.userId,
    current_step: input.currentStep,
    completed_steps: input.completedSteps,
    payload: input.payload,
    idempotency_key: input.idempotencyKey ?? null,
    status: 'draft',
    last_saved_at: new Date().toISOString(),
  };
  draft.current_step = input.currentStep;
  draft.completed_steps = input.completedSteps;
  draft.payload = input.payload;
  draft.idempotency_key = input.idempotencyKey ?? draft.idempotency_key;
  draft.last_saved_at = new Date().toISOString();
  simDrafts.set(draft.id, draft);

  return { source: 'simulation' as const, data: draft };
};

export const createInvitation = async (caller: WorkspaceCaller, input: CreateInvitationInput) => {
  const client = getUserSupabase(caller.accessToken);
  if (client) {
    const { data, error } = await client.rpc('fn_create_business_invitation', {
      p_store_id: input.storeId,
      p_email: input.email,
      p_role: input.role,
      p_branch_id: input.branchId ?? null,
      p_permissions: input.permissions ?? null,
      p_expires_hours: input.expiresHours ?? 72,
    });
    if (error) {
      throw new AppError(error.message, error.message.includes('FORBIDDEN') ? 403 : 400, 'INVITE_CREATE_FAILED');
    }
    return { source: 'cloud' as const, data };
  }

  assertRealBackend(client, caller);
  ensureMembership(caller.userId, input.storeId, true);
  const rawToken = randomBytes(24).toString('hex');
  const inv: SimInvitation = {
    id: randomUUID(),
    store_id: input.storeId,
    branch_id: input.branchId ?? null,
    email: input.email.toLowerCase(),
    role: input.role,
    permissions: input.permissions ?? {
      pos: true,
      inventory_view: true,
      inventory_edit: false,
      online_orders: true,
      khata: false,
      expenses: false,
      reports: false,
    },
    token_hash: hashInviteToken(rawToken),
    status: 'pending',
    invited_by: caller.userId,
    expires_at: new Date(Date.now() + (input.expiresHours ?? 72) * 3600 * 1000).toISOString(),
  };
  simInvitations.set(inv.id, inv);
  return {
    source: 'simulation' as const,
    data: {
      id: inv.id,
      store_id: inv.store_id,
      email: inv.email,
      role: inv.role,
      invite_token: rawToken,
      expires_at: inv.expires_at,
    },
  };
};

export const acceptInvitation = async (caller: WorkspaceCaller, token: string) => {
  const client = getUserSupabase(caller.accessToken);
  if (client) {
    const { data, error } = await client.rpc('fn_accept_business_invitation', { p_token: token });
    if (error) throw new AppError(error.message, 400, 'INVITE_ACCEPT_FAILED');
    return { source: 'cloud' as const, data };
  }

  assertRealBackend(client, caller);
  const tokenHash = hashInviteToken(token);
  const inv = Array.from(simInvitations.values()).find(
    (i) => i.token_hash === tokenHash && i.status === 'pending'
  );
  if (!inv) {
    throw new AppError('Invalid or already used invitation token', 404, 'INVITE_NOT_FOUND');
  }
  if (new Date(inv.expires_at).getTime() < Date.now()) {
    inv.status = 'expired';
    throw new AppError('This invitation has expired', 410, 'INVITE_EXPIRED');
  }
  if (inv.email.toLowerCase() !== caller.email.toLowerCase()) {
    throw new AppError('This invitation was issued to a different email address', 403, 'INVITE_EMAIL_MISMATCH');
  }

  simMemberships.push({
    auth_user_id: caller.userId,
    store_id: inv.store_id,
    role: inv.role,
    is_primary_owner: false,
    status: 'active',
    default_branch_id: inv.branch_id,
    permissions: inv.permissions,
    last_accessed_at: new Date().toISOString(),
  });
  inv.status = 'accepted';
  simActiveStore.set(caller.userId, { storeId: inv.store_id, branchId: inv.branch_id });

  return {
    source: 'simulation' as const,
    data: {
      accepted: true,
      store_id: inv.store_id,
      branch_id: inv.branch_id,
      role: inv.role,
    },
  };
};

export const changeBusinessType = async (
  caller: WorkspaceCaller,
  storeId: string,
  input: ChangeBusinessTypeInput
) => {
  const client = getUserSupabase(caller.accessToken);
  if (client) {
    const { data, error } = await client.rpc('fn_change_business_type', {
      p_store_id: storeId,
      p_new_type_code: input.businessTypeCode,
      p_custom_type_name: input.customBusinessType ?? null,
    });
    if (error) {
      throw new AppError(error.message, error.message.includes('FORBIDDEN') ? 403 : 400, 'BUSINESS_TYPE_CHANGE_FAILED');
    }
    return { source: 'cloud' as const, data };
  }

  assertRealBackend(client, caller);
  ensureMembership(caller.userId, storeId, true);
  const store = simStores.get(storeId);
  if (!store) throw new AppError('Business workspace not found', 404, 'NOT_FOUND');

  const previousType = store.business_type_code;
  store.business_type_code = input.businessTypeCode;
  store.custom_business_type = input.businessTypeCode === 'custom' ? input.customBusinessType ?? null : null;
  store.settings.primary_business_type = input.businessTypeCode;
  store.settings.custom_business_type = store.custom_business_type;

  return {
    source: 'simulation' as const,
    data: {
      store_id: storeId,
      previous_type: previousType,
      new_type: store.business_type_code,
      custom_type_name: store.custom_business_type,
      data_preserved: true,
    },
  };
};

export const updateBusinessSettings = async (
  caller: WorkspaceCaller,
  storeId: string,
  input: UpdateBusinessSettingsInput
) => {
  const client = getUserSupabase(caller.accessToken);
  if (client) {
    const patch: Record<string, unknown> = { updated_by: caller.userId };
    if (input.inventoryModules) patch.inventory_modules = input.inventoryModules;
    if (input.businessModules) patch.business_modules = input.businessModules;
    if (input.billingPreferences) patch.billing_preferences = input.billingPreferences;
    if (input.regionalSettings) patch.regional_settings = input.regionalSettings;
    if (input.taxSettings) patch.tax_settings = input.taxSettings;
    if (typeof input.onboardingChecklistDismissed === 'boolean') {
      patch.onboarding_checklist_dismissed = input.onboardingChecklistDismissed;
    }

    if (input.businessName) {
      const { error: nameErr } = await client
        .from('stores')
        .update({ name: input.businessName })
        .eq('id', storeId);
      if (nameErr) throw new AppError(nameErr.message, 403, 'BUSINESS_UPDATE_FAILED');
    }

    const { data, error } = await client
      .from('business_settings')
      .upsert({ store_id: storeId, ...patch }, { onConflict: 'store_id' })
      .select('*')
      .single();
    if (error) throw new AppError(error.message, 403, 'BUSINESS_SETTINGS_UPDATE_FAILED');
    return { source: 'cloud' as const, data };
  }

  assertRealBackend(client, caller);
  ensureMembership(caller.userId, storeId, true);
  const store = simStores.get(storeId);
  if (!store) throw new AppError('Business workspace not found', 404, 'NOT_FOUND');

  if (input.businessName) store.name = input.businessName;
  if (input.inventoryModules) store.settings.inventory_modules = input.inventoryModules;
  if (input.businessModules) store.settings.business_modules = input.businessModules;
  if (input.billingPreferences) store.settings.billing_preferences = input.billingPreferences;
  if (input.regionalSettings) store.settings.regional_settings = input.regionalSettings;
  if (input.taxSettings) store.settings.tax_settings = input.taxSettings;
  if (typeof input.onboardingChecklistDismissed === 'boolean') {
    store.settings.onboarding_checklist_dismissed = input.onboardingChecklistDismissed;
  }

  return { source: 'simulation' as const, data: store.settings };
};

export const createBranch = async (
  caller: WorkspaceCaller,
  storeId: string,
  input: CreateBranchInput
) => {
  const client = getUserSupabase(caller.accessToken);
  if (client) {
    const { data, error } = await client
      .from('business_branches')
      .insert({
        store_id: storeId,
        branch_code: input.branchCode.toUpperCase(),
        name: input.name,
        branch_type: input.branchType,
        phone: input.phone || null,
        address: input.address || null,
        city: input.city || null,
        state: input.state || null,
        pincode: input.pincode || null,
        is_default: false,
        is_active: true,
      })
      .select('*')
      .single();
    if (error) throw new AppError(error.message, 400, 'BRANCH_CREATE_FAILED');
    return { source: 'cloud' as const, data };
  }

  assertRealBackend(client, caller);
  ensureMembership(caller.userId, storeId, true);
  const store = simStores.get(storeId);
  if (!store) throw new AppError('Business workspace not found', 404, 'NOT_FOUND');

  const branch: SimBranch = {
    id: randomUUID(),
    store_id: storeId,
    branch_code: input.branchCode.toUpperCase(),
    name: input.name,
    branch_type: input.branchType,
    city: input.city || '',
    state: input.state || '',
    is_default: false,
    is_active: true,
  };
  store.branches.push(branch);
  return { source: 'simulation' as const, data: branch };
};

export const addCategory = async (
  caller: WorkspaceCaller,
  storeId: string,
  input: AddCategoryInput
) => {
  const client = getUserSupabase(caller.accessToken);
  if (client) {
    const { data, error } = await client
      .from('business_categories')
      .upsert(
        {
          store_id: storeId,
          category_key: input.categoryKey.toLowerCase(),
          name: input.name,
          parent_key: input.parentKey ?? null,
          is_custom: input.isCustom ?? true,
          is_archived: false,
        },
        { onConflict: 'store_id,category_key' }
      )
      .select('*')
      .single();
    if (error) throw new AppError(error.message, 400, 'CATEGORY_CREATE_FAILED');
    return { source: 'cloud' as const, data };
  }

  assertRealBackend(client, caller);
  ensureMembership(caller.userId, storeId, true);
  const store = simStores.get(storeId);
  if (!store) throw new AppError('Business workspace not found', 404, 'NOT_FOUND');

  const cat: SimCategory = {
    id: randomUUID(),
    category_key: input.categoryKey.toLowerCase(),
    name: input.name,
    parent_key: input.parentKey ?? null,
    is_custom: Boolean(input.isCustom),
    is_archived: false,
  };
  store.categories.push(cat);
  return { source: 'simulation' as const, data: cat };
};
