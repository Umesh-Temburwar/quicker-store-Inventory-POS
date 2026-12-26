import { supabase } from '../lib/supabase';
import { hashMasterPasscodePin } from '../lib/security';

export interface WorkerPermissions {
  pos: boolean;
  inventory_view: boolean;
  inventory_edit: boolean;
  online_orders: boolean;
  khata: boolean;
  expenses: boolean;
  reports: boolean;
}

export type WorkerRoleOption =
  | 'Cashier'
  | 'Manager'
  | 'Admin'
  | 'inventory_staff'
  | 'packer'
  | 'delivery_boy';

export interface StoreWorkerRecord {
  id: string;
  store_id: string;
  profile_id: string | null;
  auth_user_id: string | null;
  worker_code: string;
  username: string;
  login_email: string;
  full_name: string;
  phone: string | null;
  role: string;
  counter_name: string | null;
  permissions: WorkerPermissions;
  is_active: boolean;
  must_change_password: boolean;
  master_passcode_configured?: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateWorkerInput {
  fullName: string;
  username: string;
  workerCode: string;
  password: string;
  role: WorkerRoleOption;
  email?: string;
  phone?: string;
  counterName?: string;
  permissions?: WorkerPermissions;
  mustChangePassword?: boolean;
  masterPasscodePin?: string;
}

export interface UpdateWorkerCredentialsInput {
  workerId: string;
  username?: string;
  workerCode?: string;
  newPassword?: string;
  fullName?: string;
  phone?: string;
  role?: WorkerRoleOption;
  counterName?: string;
  permissions?: WorkerPermissions;
  isActive?: boolean;
  mustChangePassword?: boolean;
  newMasterPasscodePin?: string;
}

export interface ResolvedWorkerLogin {
  resolved: boolean;
  login_email?: string;
  username?: string;
  worker_code?: string;
  store_code?: string;
  store_name?: string;
  must_change_password?: boolean;
  ambiguous?: boolean;
  error?: string;
}

export const DEFAULT_PERMISSIONS_BY_ROLE: Record<WorkerRoleOption, WorkerPermissions> = {
  Cashier: {
    pos: true,
    inventory_view: true,
    inventory_edit: false,
    online_orders: true,
    khata: false,
    expenses: false,
    reports: false,
  },
  Manager: {
    pos: true,
    inventory_view: true,
    inventory_edit: true,
    online_orders: true,
    khata: true,
    expenses: true,
    reports: true,
  },
  Admin: {
    pos: true,
    inventory_view: true,
    inventory_edit: true,
    online_orders: true,
    khata: true,
    expenses: false,
    reports: false,
  },
  inventory_staff: {
    pos: false,
    inventory_view: true,
    inventory_edit: true,
    online_orders: false,
    khata: false,
    expenses: false,
    reports: false,
  },
  packer: {
    pos: false,
    inventory_view: true,
    inventory_edit: false,
    online_orders: true,
    khata: false,
    expenses: false,
    reports: false,
  },
  delivery_boy: {
    pos: false,
    inventory_view: false,
    inventory_edit: false,
    online_orders: true,
    khata: false,
    expenses: false,
    reports: false,
  },
};

export const normalizePermissions = (raw: unknown, role?: string): WorkerPermissions => {
  const fallback =
    role && role in DEFAULT_PERMISSIONS_BY_ROLE
      ? DEFAULT_PERMISSIONS_BY_ROLE[role as WorkerRoleOption]
      : DEFAULT_PERMISSIONS_BY_ROLE.Cashier;

  if (!raw || typeof raw !== 'object') return { ...fallback };
  const obj = raw as Record<string, unknown>;
  return {
    pos: typeof obj.pos === 'boolean' ? obj.pos : fallback.pos,
    inventory_view: typeof obj.inventory_view === 'boolean' ? obj.inventory_view : fallback.inventory_view,
    inventory_edit: typeof obj.inventory_edit === 'boolean' ? obj.inventory_edit : fallback.inventory_edit,
    online_orders: typeof obj.online_orders === 'boolean' ? obj.online_orders : fallback.online_orders,
    khata: typeof obj.khata === 'boolean' ? obj.khata : fallback.khata,
    expenses: typeof obj.expenses === 'boolean' ? obj.expenses : fallback.expenses,
    reports: typeof obj.reports === 'boolean' ? obj.reports : fallback.reports,
  };
};

export const extractSupabaseErrorMessage = (err: unknown, fallback = 'Operation failed.'): string => {
  if (!err) return fallback;
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err;
  if (typeof err === 'object') {
    const e = err as { message?: unknown; details?: unknown; hint?: unknown; error_description?: unknown; code?: unknown };
    const parts: string[] = [];
    if (typeof e.message === 'string' && e.message.trim()) parts.push(e.message.trim());
    if (typeof e.details === 'string' && e.details.trim()) parts.push(e.details.trim());
    if (typeof e.hint === 'string' && e.hint.trim()) parts.push(e.hint.trim());
    if (parts.length > 0) return parts.join(' — ');
    if (typeof e.error_description === 'string' && e.error_description.trim()) {
      return e.error_description.trim();
    }
    if (typeof e.code === 'string' && e.code.trim()) {
      return `Database error (${e.code})`;
    }
  }
  return fallback;
};

export const isMissingPhase87SchemaError = (err: unknown): boolean => {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const msg = (e.message || '').toLowerCase();
  return (
    e.code === '42P01' ||
    e.code === '42883' ||
    e.code === 'PGRST202' ||
    e.code === 'PGRST205' ||
    msg.includes('store_workers') ||
    msg.includes('fn_owner_create_worker') ||
    msg.includes('could not find the function')
  );
};

export const resolveWorkerLoginIdentifier = async (
  identifier: string,
  storeCode?: string
): Promise<ResolvedWorkerLogin> => {
  const clean = identifier.trim();
  if (!clean) {
    return { resolved: false, error: 'Please enter email, username, or Worker ID.' };
  }

  // Standard email addresses go directly to Supabase Auth without requiring an RPC roundtrip
  const looksLikeStandardEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
  if (looksLikeStandardEmail) {
    return { resolved: true, login_email: clean.toLowerCase() };
  }

  if (!supabase) {
    return { resolved: false, error: 'Supabase is not initialized. Use your email to sign in.' };
  }

  try {
    const { data, error } = await supabase.rpc('fn_resolve_worker_login_email', {
      p_identifier: clean,
      p_store_code: storeCode?.trim() || null,
    });

    if (error) {
      if (isMissingPhase87SchemaError(error)) {
        return {
          resolved: false,
          error: 'Worker ID login requires Phase 87 SQL migration. Please run Phase 87 SQL in Supabase or sign in with full email.',
        };
      }
      return { resolved: false, error: error.message || 'Could not resolve Worker ID / Username.' };
    }

    const res = (data || {}) as ResolvedWorkerLogin;
    if (!res.resolved || !res.login_email) {
      return {
        resolved: false,
        ambiguous: res.ambiguous,
        error: res.error || 'Worker ID or Username not found.',
      };
    }

    return res;
  } catch (err) {
    return {
      resolved: false,
      error: err instanceof Error ? err.message : 'Failed to resolve Worker ID.',
    };
  }
};

export const listStoreWorkers = async (): Promise<StoreWorkerRecord[]> => {
  if (!supabase) {
    throw new Error('Supabase client is not initialized.');
  }

  const { data, error } = await supabase
    .from('store_workers')
    .select('id, store_id, auth_user_id, full_name, username, worker_code, email, login_email, phone, role, counter_name, permissions, is_active, must_change_password, created_at, updated_at')
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingPhase87SchemaError(error)) throw error;
    throw new Error(extractSupabaseErrorMessage(error, 'Failed to load store workers.'));
  }

  return (data || []).map((row) => ({
    ...(row as StoreWorkerRecord),
    permissions: normalizePermissions((row as { permissions?: unknown }).permissions, (row as { role?: string }).role),
  }));
};

export const createStoreWorker = async (input: CreateWorkerInput): Promise<{
  worker_id: string;
  worker_code: string;
  username: string;
  login_email: string;
  store_code: string;
  role: string;
  master_passcode_configured?: boolean;
}> => {
  if (!supabase) {
    throw new Error('Supabase client is not initialized.');
  }

  let masterHash: string | null = null;
  let masterLength: number | null = null;
  const cleanPin = input.masterPasscodePin?.trim() || '';
  if (cleanPin.length > 0) {
    masterHash = await hashMasterPasscodePin(cleanPin);
    if (!masterHash) {
      throw new Error('Master Passcode PIN must be 4 to 16 numeric digits (and requires HTTPS/localhost).');
    }
    masterLength = cleanPin.length;
  }

  const basePayload = {
    p_full_name: input.fullName.trim(),
    p_username: input.username.trim().toLowerCase(),
    p_worker_code: input.workerCode.trim().toUpperCase(),
    p_password: input.password,
    p_role: input.role,
    p_email: input.email?.trim() || null,
    p_phone: input.phone?.trim() || null,
    p_counter_name: input.counterName?.trim() || 'Counter 1',
    p_permissions: input.permissions || DEFAULT_PERMISSIONS_BY_ROLE[input.role],
    p_must_change_password: input.mustChangePassword ?? true,
  };

  let { data, error } = await supabase.rpc('fn_owner_create_worker', {
    ...basePayload,
    ...(masterHash
      ? {
          p_master_passcode_hash: masterHash,
          p_master_passcode_length: masterLength,
          p_master_unlock_method: 'password',
        }
      : {}),
  });

  // Graceful fallback if DB is still on Phase 87 (10-arg RPC) & caller left PIN blank
  if (error && !masterHash && (error.code === 'PGRST202' || error.message?.includes('fn_owner_create_worker'))) {
    const retry = await supabase.rpc('fn_owner_create_worker', basePayload);
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    if (masterHash && (error.code === 'PGRST202' || error.message?.includes('p_master_passcode_hash'))) {
      throw new Error('Master PIN support requires Phase 91 SQL. Please run supabase/91_phase91_worker_master_passcode_on_create.sql in Supabase SQL Editor.');
    }
    if (isMissingPhase87SchemaError(error)) throw error;
    throw new Error(extractSupabaseErrorMessage(error, 'Failed to create worker account.'));
  }

  return data as {
    worker_id: string;
    worker_code: string;
    username: string;
    login_email: string;
    store_code: string;
    role: string;
    master_passcode_configured?: boolean;
  };
};

export const updateStoreWorkerCredentials = async (
  input: UpdateWorkerCredentialsInput
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase client is not initialized.');
  }

  let masterHash: string | null = null;
  let masterLength: number | null = null;
  const cleanPin = input.newMasterPasscodePin?.trim() || '';
  if (cleanPin.length > 0) {
    masterHash = await hashMasterPasscodePin(cleanPin);
    if (!masterHash) {
      throw new Error('New Master Passcode PIN must be 4 to 16 numeric digits.');
    }
    masterLength = cleanPin.length;
  }

  const basePayload = {
    p_worker_id: input.workerId,
    p_username: input.username !== undefined ? input.username.trim().toLowerCase() : null,
    p_worker_code: input.workerCode !== undefined ? input.workerCode.trim().toUpperCase() : null,
    p_new_password: input.newPassword && input.newPassword.length > 0 ? input.newPassword : null,
    p_full_name: input.fullName !== undefined ? input.fullName.trim() : null,
    p_phone: input.phone !== undefined ? input.phone.trim() : null,
    p_role: input.role ?? null,
    p_counter_name: input.counterName !== undefined ? input.counterName.trim() : null,
    p_permissions: input.permissions ?? null,
    p_is_active: input.isActive !== undefined ? input.isActive : null,
    p_must_change_password:
      input.mustChangePassword !== undefined ? input.mustChangePassword : null,
  };

  let { error } = await supabase.rpc('fn_owner_update_worker_credentials', {
    ...basePayload,
    ...(masterHash
      ? {
          p_master_passcode_hash: masterHash,
          p_master_passcode_length: masterLength,
          p_master_unlock_method: 'password',
        }
      : {}),
  });

  if (error && !masterHash && (error.code === 'PGRST202' || error.message?.includes('fn_owner_update_worker_credentials'))) {
    const retry = await supabase.rpc('fn_owner_update_worker_credentials', basePayload);
    error = retry.error;
  }

  if (error) {
    if (masterHash && (error.code === 'PGRST202' || error.message?.includes('p_master_passcode_hash'))) {
      throw new Error('Resetting Worker Master PIN requires Phase 91 SQL. Please run supabase/91_phase91_worker_master_passcode_on_create.sql in Supabase SQL Editor.');
    }
    if (isMissingPhase87SchemaError(error)) throw error;
    throw new Error(extractSupabaseErrorMessage(error, 'Failed to update worker credentials.'));
  }
};

export const revokeStoreWorker = async (workerId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase client is not initialized.');
  }

  const { error } = await supabase.rpc('fn_owner_revoke_worker', {
    p_worker_id: workerId,
  });

  if (error) {
    if (isMissingPhase87SchemaError(error)) throw error;
    throw new Error(extractSupabaseErrorMessage(error, 'Failed to revoke worker account.'));
  }
};

export const deleteStoreWorker = async (workerId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase client is not initialized.');
  }

  const { error } = await supabase.rpc('fn_owner_delete_worker', {
    p_worker_id: workerId,
  });

  if (error) {
    if (
      error.code === '42883' ||
      error.code === 'PGRST202' ||
      error.message?.includes('fn_owner_delete_worker')
    ) {
      throw new Error(
        'Permanent worker delete requires Phase 92 SQL. Please run supabase/92_phase92_worker_delete_and_settings.sql in Supabase SQL Editor.'
      );
    }
    throw new Error(extractSupabaseErrorMessage(error, 'Failed to delete worker account.'));
  }
};
