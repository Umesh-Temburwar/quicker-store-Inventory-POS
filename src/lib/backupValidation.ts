/**
 * Safe JSON Backup Validation & Sanitization Utilities
 * Pure module shared by DataBackupRestore UI and automated unit tests.
 */

export const BACKUP_TAG = 'quiker-inventory-backup';
export const BACKUP_VERSION = 1;

/** localStorage suffixes used by StoreContext for the per-user offline cache. */
export const BACKUP_CACHE_KEYS = [
  'products',
  'batches',
  'sales',
  'purchases',
  'damages',
  'customers',
  'udhar_transactions',
  'expenses',
  'returns',
  'supplier_returns',
] as const;

export type BackupCacheKey = (typeof BACKUP_CACHE_KEYS)[number];

export interface BackupPayload {
  app: string;
  version: number;
  exportedAt: string;
  storeId?: string | null;
  storeCode?: string | null;
  counts: Record<BackupCacheKey, number>;
  data: Record<BackupCacheKey, unknown[]>;
}

export interface BackupValidationResult {
  valid: boolean;
  error?: string;
  payload?: BackupPayload;
  counts?: Record<BackupCacheKey, number>;
  exportedAt?: string;
  crossWorkspaceMismatch?: boolean;
}

const SENSITIVE_KEY_PATTERN = /^(password|passcode|token|access_token|refresh_token|secret|api_?key|service_?role)$/i;

export const stripSensitiveFieldsDeep = <T>(value: T): T => {
  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveFieldsDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) continue;
      out[k] = stripSensitiveFieldsDeep(v);
    }
    return out as T;
  }
  return value;
};

export const emptyBackupCounts = (): Record<BackupCacheKey, number> =>
  BACKUP_CACHE_KEYS.reduce(
    (acc, key) => ({ ...acc, [key]: 0 }),
    {} as Record<BackupCacheKey, number>
  );

export const validateBackupJson = (
  rawText: string,
  activeStoreId?: string | null
): BackupValidationResult => {
  if (!rawText || !rawText.trim()) {
    return { valid: false, error: 'Backup file is empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { valid: false, error: 'Backup file could not be read (invalid JSON).' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, error: 'Invalid backup structure.' };
  }

  const candidate = parsed as Partial<BackupPayload>;
  if (candidate.app !== BACKUP_TAG) {
    return { valid: false, error: 'This is not a valid Quiker ERP backup file.' };
  }
  if (!candidate.data || typeof candidate.data !== 'object' || Array.isArray(candidate.data)) {
    return { valid: false, error: 'Backup file is missing shop data payload.' };
  }
  if (typeof candidate.version === 'number' && candidate.version > BACKUP_VERSION) {
    return {
      valid: false,
      error: `Backup version (${candidate.version}) is newer than this app supports (${BACKUP_VERSION}).`,
    };
  }

  const backupStoreId = typeof candidate.storeId === 'string' && candidate.storeId.trim()
    ? candidate.storeId.trim()
    : null;
  const activeId = activeStoreId && activeStoreId.trim() ? activeStoreId.trim() : null;
  const crossWorkspaceMismatch = Boolean(backupStoreId && activeId && backupStoreId !== activeId);

  const counts = emptyBackupCounts();
  const sanitizedData = {} as Record<BackupCacheKey, unknown[]>;
  for (const key of BACKUP_CACHE_KEYS) {
    const rawArr = (candidate.data as Record<string, unknown>)[key];
    if (rawArr !== undefined && !Array.isArray(rawArr)) {
      return { valid: false, error: `Backup section "${key}" is malformed.` };
    }
    const safeArr = Array.isArray(rawArr) ? stripSensitiveFieldsDeep(rawArr) : [];
    counts[key] = safeArr.length;
    sanitizedData[key] = safeArr;
  }

  if (crossWorkspaceMismatch) {
    return {
      valid: false,
      crossWorkspaceMismatch: true,
      error: `Cross-workspace restore blocked: this backup belongs to another store (${candidate.storeCode || backupStoreId}). Switch to that business before restoring.`,
    };
  }

  return {
    valid: true,
    counts,
    exportedAt: typeof candidate.exportedAt === 'string' ? candidate.exportedAt : 'unknown date',
    payload: {
      app: BACKUP_TAG,
      version: typeof candidate.version === 'number' ? candidate.version : BACKUP_VERSION,
      exportedAt: typeof candidate.exportedAt === 'string' ? candidate.exportedAt : new Date().toISOString(),
      storeId: backupStoreId,
      storeCode: candidate.storeCode ?? null,
      counts,
      data: sanitizedData,
    },
  };
};
