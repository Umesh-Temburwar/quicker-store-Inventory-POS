/**
 * Multi-Device Settings Sync & Optimistic Concurrency Helpers (Phase 9)
 * Prevents stale offline writes from silently overwriting newer store settings
 * and keeps sync metadata strictly tenant-scoped.
 */

export interface SettingsSyncState {
  storeId: string;
  version: number;
  lastSyncedAt: string;
}

export interface ConflictCheckResult {
  hasConflict: boolean;
  localVersion: number;
  remoteVersion: number;
  message?: string;
}

export const SETTINGS_SYNC_PREFIX = 'quiker_settings_sync_v1_';

export const getSettingsSyncState = (storeId?: string | null): SettingsSyncState | null => {
  if (!storeId || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${SETTINGS_SYNC_PREFIX}${storeId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SettingsSyncState>;
    if (parsed.storeId !== storeId) return null;
    return {
      storeId,
      version: typeof parsed.version === 'number' ? parsed.version : 1,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
};

export const saveSettingsSyncState = (storeId: string, version: number): SettingsSyncState => {
  const next: SettingsSyncState = {
    storeId,
    version: Math.max(1, Math.floor(version || 1)),
    lastSyncedAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`${SETTINGS_SYNC_PREFIX}${storeId}`, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  return next;
};

export const detectSettingsConflict = (
  localVersion: number,
  remoteVersion: number
): ConflictCheckResult => {
  const local = Math.max(0, Math.floor(localVersion || 0));
  const remote = Math.max(0, Math.floor(remoteVersion || 0));
  if (remote > local) {
    return {
      hasConflict: true,
      localVersion: local,
      remoteVersion: remote,
      message: `Newer settings (v${remote}) exist on another device (your local copy is v${local}). Refresh before saving to avoid overwriting.`,
    };
  }
  return { hasConflict: false, localVersion: local, remoteVersion: remote };
};
