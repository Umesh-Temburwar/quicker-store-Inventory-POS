/**
 * Deduplicated, TTL-cached cloud loader for the CURRENT user's profile
 * security & redirect configuration (`fn_get_my_security_config` / `public.profiles`).
 * Strictly scoped to the signed-in user AND current device_id so:
 *   - New shop owners never read another store owner's passcode hash.
 *   - Master Password ON/OFF & unlock method are isolated per device.
 */

import { supabase } from './supabase';
import { isValidUuid } from './sanitize';

export interface OwnerCloudConfig {
  default_redirect_view: string | null;
  master_passcode_hash: string | null;
  master_passcode_length?: number | null;
  master_lock_enabled?: boolean | null;
  master_unlock_method?: string | null;
  has_configured_passcode?: boolean;
  device_setting_exists?: boolean;
  device_id?: string | null;
}

const OWNER_CONFIG_TTL_MS = 5 * 60 * 1000; // 5 minutes

let cachedConfig: OwnerCloudConfig | null = null;
let cachedUserId: string | null = null;
let cachedDeviceId: string | null = null;
let cachedAt = 0;
let inFlightPromise: Promise<OwnerCloudConfig | null> | null = null;

export function invalidateOwnerConfigCache(): void {
  cachedConfig = null;
  cachedUserId = null;
  cachedDeviceId = null;
  cachedAt = 0;
  inFlightPromise = null;
}

export function updateOwnerConfigCachePartial(partial: Partial<OwnerCloudConfig>): void {
  cachedConfig = {
    default_redirect_view:
      partial.default_redirect_view !== undefined
        ? partial.default_redirect_view
        : cachedConfig?.default_redirect_view ?? null,
    master_passcode_hash:
      partial.master_passcode_hash !== undefined
        ? partial.master_passcode_hash
        : cachedConfig?.master_passcode_hash ?? null,
    master_passcode_length:
      partial.master_passcode_length !== undefined
        ? partial.master_passcode_length
        : cachedConfig?.master_passcode_length ?? null,
    master_lock_enabled:
      partial.master_lock_enabled !== undefined
        ? partial.master_lock_enabled
        : cachedConfig?.master_lock_enabled ?? null,
    master_unlock_method:
      partial.master_unlock_method !== undefined
        ? partial.master_unlock_method
        : cachedConfig?.master_unlock_method ?? null,
    has_configured_passcode:
      partial.has_configured_passcode !== undefined
        ? partial.has_configured_passcode
        : cachedConfig?.has_configured_passcode,
    device_setting_exists:
      partial.device_setting_exists !== undefined
        ? partial.device_setting_exists
        : cachedConfig?.device_setting_exists,
    device_id:
      partial.device_id !== undefined
        ? partial.device_id
        : cachedConfig?.device_id ?? null,
  };
  cachedAt = Date.now();
}

export async function fetchOwnerCloudConfig(
  forceRefresh = false,
  deviceId?: string | null
): Promise<OwnerCloudConfig | null> {
  if (!supabase) return null;

  const client = supabase;
  const { data: authData } = await client.auth.getUser();
  const authUser = authData?.user;
  if (!authUser || !isValidUuid(authUser.id)) {
    invalidateOwnerConfigCache();
    return null;
  }

  const normalizedDevice = (deviceId || '').trim() || null;
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedConfig !== null &&
    cachedUserId === authUser.id &&
    cachedDeviceId === normalizedDevice &&
    now - cachedAt < OWNER_CONFIG_TTL_MS
  ) {
    return cachedConfig;
  }

  if (
    inFlightPromise &&
    !forceRefresh &&
    cachedUserId === authUser.id &&
    cachedDeviceId === normalizedDevice
  ) {
    return inFlightPromise;
  }

  cachedUserId = authUser.id;
  cachedDeviceId = normalizedDevice;

  const request = (async (): Promise<OwnerCloudConfig | null> => {
    try {
      // 1. Prefer Phase 115 device-aware SECURITY DEFINER RPC (strictly scoped to auth.uid() + device_id)
      try {
        let { data: rpcCfg, error: rpcErr } = await client.rpc('fn_get_my_security_config', {
          p_device_id: normalizedDevice,
        });

        // Pre-Phase 115 compatibility: retry without parameter if signature doesn't accept p_device_id yet
        if (rpcErr && /could not find the function|p_device_id/i.test(rpcErr.message || '')) {
          const fallback = await client.rpc('fn_get_my_security_config');
          rpcCfg = fallback.data;
          rpcErr = fallback.error;
        }

        if (!rpcErr && rpcCfg && typeof rpcCfg === 'object') {
          const row = rpcCfg as Record<string, any>;
          const hash = typeof row.master_passcode_hash === 'string' ? row.master_passcode_hash : null;
          const result: OwnerCloudConfig = {
            default_redirect_view: row.default_redirect_view ?? null,
            master_passcode_hash: hash,
            master_passcode_length:
              typeof row.master_passcode_length === 'number' ? row.master_passcode_length : null,
            master_lock_enabled:
              typeof row.master_lock_enabled === 'boolean' ? row.master_lock_enabled : null,
            master_unlock_method:
              typeof row.master_unlock_method === 'string' ? row.master_unlock_method : null,
            has_configured_passcode: Boolean(row.has_configured_passcode || (hash && hash.trim())),
            device_setting_exists:
              typeof row.device_setting_exists === 'boolean'
                ? row.device_setting_exists
                : undefined,
            device_id: typeof row.device_id === 'string' ? row.device_id : normalizedDevice,
          };
          cachedConfig = result;
          cachedAt = Date.now();
          return result;
        }
      } catch {
        // Fallback when security RPC has not yet been applied
      }

      // 2. Fallback: direct query strictly for the authenticated user's OWN profile
      const { data, error } = await client
        .from('profiles')
        .select('default_redirect_view, master_passcode_hash')
        .or(`id.eq.${authUser.id},auth_user_id.eq.${authUser.id}`)
        .limit(1)
        .maybeSingle();

      if (!error && data) {
        const row = data as {
          default_redirect_view?: string | null;
          master_passcode_hash?: string | null;
        };
        const hash = row.master_passcode_hash ?? null;
        const result: OwnerCloudConfig = {
          default_redirect_view: row.default_redirect_view ?? null,
          master_passcode_hash: hash,
          has_configured_passcode: Boolean(hash && hash.trim()),
          device_setting_exists: false,
          device_id: normalizedDevice,
        };
        cachedConfig = result;
        cachedAt = Date.now();
        return result;
      }

      if (error && /master_passcode_hash/i.test(error.message || '')) {
        const { data: fallbackData, error: fallbackErr } = await client
          .from('profiles')
          .select('default_redirect_view')
          .or(`id.eq.${authUser.id},auth_user_id.eq.${authUser.id}`)
          .limit(1)
          .maybeSingle();

        if (!fallbackErr && fallbackData) {
          const row = fallbackData as { default_redirect_view?: string | null };
          const result: OwnerCloudConfig = {
            default_redirect_view: row.default_redirect_view ?? null,
            master_passcode_hash: null,
            has_configured_passcode: false,
            device_setting_exists: false,
            device_id: normalizedDevice,
          };
          cachedConfig = result;
          cachedAt = Date.now();
          return result;
        }
      }
    } catch {
      // Graceful offline fallback
    }

    // Never return another user's cached config on transient failure
    return cachedUserId === authUser.id ? cachedConfig : null;
  })();

  inFlightPromise = request;
  try {
    return await request;
  } finally {
    if (inFlightPromise === request) {
      inFlightPromise = null;
    }
  }
}
