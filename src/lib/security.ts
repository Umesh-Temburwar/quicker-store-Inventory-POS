/**
 * Quiker ERP - Cryptographic Security & Anti-Tamper Service
 *
 * Strictly scoped per authenticated user account AND per device:
 *   - The Master Passcode hash belongs to the user's account.
 *   - Master Password Lock ON/OFF & Unlock Method are strictly PER-DEVICE
 *     (stored locally + synced to `public.user_device_security_settings`),
 *     so toggling lock ON/OFF on one device never toggles other devices.
 */

import { supabase } from './supabase';
import { isValidUuid } from './sanitize';
import {
  fetchOwnerCloudConfig,
  updateOwnerConfigCachePartial,
  invalidateOwnerConfigCache,
} from './ownerConfigCache';

const SALT = 'YDO_MASTER_PASSCODE_SALT_v1_2026';
// Legacy fallback hash preserved ONLY for original Yogeshwari Dairy accounts
const LEGACY_MASTER_HASH = '4b73c8ea67ccf828b42b2eed3ab6ac8fab85e62667607c1a572c044fa196cef1';

const LEGACY_EMAILS = new Set(['yogeshwaridairy9896@gmail.com', 'nilusakhare2003@gmail.com']);

const SECURITY_SETTINGS_EVENT = 'ydo_security_settings_changed';
const STORAGE_DEVICE_ID = 'quiker_device_id_v1';
const STORAGE_SESSION_TOKEN = 'ydo_sec_session_token_v1';
const STORAGE_FAILED_ATTEMPTS = 'ydo_sec_failed_attempts';
const STORAGE_LOCKOUT_UNTIL = 'ydo_sec_lockout_until';
const MAX_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5 minutes
const PASSCODE_REGEX = /^\d{1,16}$/;
export const MIN_PASSCODE_LENGTH = 1;
export const MAX_PASSCODE_LENGTH = 16;

export type MasterUnlockMethod = 'both' | 'password' | 'fingerprint';

let activeUserId: string | null = null;
let activeUserEmail: string | null = null;
let cachedDeviceId: string | null = null;

function isLegacyAccount(email?: string | null): boolean {
  const clean = (email || activeUserEmail || '').trim().toLowerCase();
  return Boolean(clean && LEGACY_EMAILS.has(clean));
}

function safeGetLocal(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSetLocal(key: string, val: string): void {
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(key, val);
    }
  } catch {}
}

function safeRemoveLocal(key: string): void {
  try {
    if (typeof window !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {}
}

/**
 * Returns a persistent, unique identifier for THIS browser/app installation.
 * Used to isolate Master Password Lock ON/OFF & Unlock Method per device.
 */
export function getOrCreateDeviceId(): string {
  if (cachedDeviceId) return cachedDeviceId;
  const existing = safeGetLocal(STORAGE_DEVICE_ID);
  if (existing && /^[a-zA-Z0-9._-]{8,120}$/.test(existing)) {
    cachedDeviceId = existing;
    return existing;
  }

  let nextId = '';
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      nextId = `dev_${crypto.randomUUID()}`;
    } else if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      nextId = `dev_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
    } else {
      nextId = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    }
  } catch {
    nextId = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  }

  cachedDeviceId = nextId.slice(0, 120);
  safeSetLocal(STORAGE_DEVICE_ID, cachedDeviceId);
  return cachedDeviceId;
}

/**
 * Returns a concise human-readable label for the current device/browser.
 */
export function getCurrentDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'This Device';
  const ua = navigator.userAgent || '';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua) && !/Chromium/i.test(ua)
    ? 'Chrome'
    : /Firefox\//i.test(ua)
    ? 'Firefox'
    : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
    ? 'Safari'
    : 'Browser';
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS'
    : /Windows/i.test(ua)
    ? 'Windows'
    : /Mac OS X/i.test(ua)
    ? 'macOS'
    : /Linux/i.test(ua)
    ? 'Linux'
    : 'Device';
  return `${browser} • ${os}`;
}

function getScopeKey(): string {
  const raw = (activeUserId || 'anon').replace(/[^a-zA-Z0-9_-]/g, '');
  return raw || 'anon';
}

function scopedKey(suffix: string): string {
  return `ydo_sec_v2_${getScopeKey()}_${suffix}`;
}

function deviceScopedKey(suffix: string): string {
  const dev = getOrCreateDeviceId().replace(/[^a-zA-Z0-9_-]/g, '');
  return `ydo_sec_v3_${getScopeKey()}_${dev}_${suffix}`;
}

export function setSecurityAccountContext(userId: string | null, email?: string | null): void {
  const nextId = userId ? userId.trim() : null;
  const nextEmail = email ? email.trim().toLowerCase() : null;
  const changed = nextId !== activeUserId || nextEmail !== activeUserEmail;
  activeUserId = nextId;
  activeUserEmail = nextEmail;

  if (changed) {
    invalidateOwnerConfigCache();
    if (isLegacyAccount(nextEmail) && !safeGetLocal(scopedKey('hash'))) {
      const legacyHash = safeGetLocal('ydo_sec_master_hash_v1');
      if (isValidSha256Hex(legacyHash)) {
        safeSetLocal(scopedKey('hash'), legacyHash.trim().toLowerCase());
      }
      const legacyLen = safeGetLocal('ydo_sec_master_length_v1');
      if (legacyLen) {
        safeSetLocal(scopedKey('length'), legacyLen);
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SECURITY_SETTINGS_EVENT));
    }
  }
}

export function clearSecurityAccountContext(): void {
  activeUserId = null;
  activeUserEmail = null;
  invalidateOwnerConfigCache();
  revokeSessionSecurity();
  clearFailedAttempts();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SECURITY_SETTINGS_EVENT));
  }
}

export function isValidMasterPasscodeFormat(value: string): boolean {
  return PASSCODE_REGEX.test(value.trim());
}

/** True only after this account has saved a master passcode (legacy shops count as configured). */
export function hasConfiguredMasterPasscode(): boolean {
  if (isLegacyAccount()) return true;
  return isValidSha256Hex(safeGetLocal(scopedKey('hash')));
}

/**
 * Per-device Master Password Lock toggle.
 * Defaults to OFF on every new device until explicitly enabled on that device.
 */
export function isMasterLockEnabled(): boolean {
  if (!hasConfiguredMasterPasscode()) return false;
  const deviceStored = safeGetLocal(deviceScopedKey('lock_enabled'));
  if (deviceStored === 'false') return false;
  if (deviceStored === 'true') return true;
  // Migrate prior local setting on this SAME browser only if user had explicitly saved it here
  const prevLocal = safeGetLocal(scopedKey('lock_enabled'));
  if (prevLocal === 'true' || prevLocal === 'false') {
    safeSetLocal(deviceScopedKey('lock_enabled'), prevLocal);
    return prevLocal === 'true';
  }
  return false;
}

export function setMasterLockEnabled(enabled: boolean): void {
  if (enabled && !hasConfiguredMasterPasscode()) return;
  const val = enabled ? 'true' : 'false';
  safeSetLocal(deviceScopedKey('lock_enabled'), val);
  // Keep legacy key mirrored on this device only to avoid local stale reads
  safeSetLocal(scopedKey('lock_enabled'), val);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SECURITY_SETTINGS_EVENT));
  }
  if (supabase && activeUserId) {
    void persistDeviceSecurityPrefsToCloud({ lockEnabled: enabled });
  }
}

export function getMasterUnlockMethod(): MasterUnlockMethod {
  const deviceStored = safeGetLocal(deviceScopedKey('unlock_method'));
  if (deviceStored === 'password' || deviceStored === 'fingerprint' || deviceStored === 'both') {
    return deviceStored;
  }
  const prevLocal = safeGetLocal(scopedKey('unlock_method'));
  if (prevLocal === 'password' || prevLocal === 'fingerprint' || prevLocal === 'both') {
    safeSetLocal(deviceScopedKey('unlock_method'), prevLocal);
    return prevLocal;
  }
  return 'both';
}

export function setMasterUnlockMethod(method: MasterUnlockMethod): void {
  safeSetLocal(deviceScopedKey('unlock_method'), method);
  safeSetLocal(scopedKey('unlock_method'), method);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SECURITY_SETTINGS_EVENT));
  }
  if (supabase && activeUserId) {
    void persistDeviceSecurityPrefsToCloud({ unlockMethod: method });
  }
}

export function subscribeToSecuritySettings(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handleCustom = () => listener();
  const handleStorage = (e: StorageEvent) => {
    if (e.key && (e.key.startsWith('ydo_sec_') || e.key === STORAGE_DEVICE_ID)) {
      listener();
    }
  };
  window.addEventListener(SECURITY_SETTINGS_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(SECURITY_SETTINGS_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}

function isValidSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value.trim());
}

/**
 * Returns true if the currently signed-in account has never configured a Master Passcode yet
 * and has Master Lock enabled on this device.
 */
export function needsMasterPasscodeSetup(): boolean {
  if (!activeUserId) return false;
  if (isLegacyAccount()) return false;
  if (!isMasterLockEnabled()) return false;
  const skipped = safeGetLocal(scopedKey('setup_skipped')) === 'true';
  if (skipped) return false;
  const storedHash = safeGetLocal(scopedKey('hash'));
  return !isValidSha256Hex(storedHash);
}

/**
 * Returns the active salted SHA-256 master passcode hash for the active user.
 */
export function getActiveMasterHash(): string {
  const stored = safeGetLocal(scopedKey('hash'));
  if (isValidSha256Hex(stored)) {
    return stored.trim().toLowerCase();
  }
  if (isLegacyAccount()) {
    return LEGACY_MASTER_HASH;
  }
  return '';
}

/**
 * Persists ONLY this device's lock ON/OFF and unlock method to
 * `public.user_device_security_settings` — NEVER touches other devices!
 */
async function persistDeviceSecurityPrefsToCloud(opts: {
  lockEnabled?: boolean;
  unlockMethod?: MasterUnlockMethod;
}): Promise<boolean> {
  if (!supabase || !activeUserId) return false;
  const deviceId = getOrCreateDeviceId();
  const deviceLabel = getCurrentDeviceLabel();

  try {
    const { error: rpcErr } = await supabase.rpc('fn_save_my_device_security', {
      p_device_id: deviceId,
      p_lock_enabled: opts.lockEnabled ?? null,
      p_unlock_method: opts.unlockMethod ?? null,
      p_device_label: deviceLabel,
    });
    if (!rpcErr) {
      updateOwnerConfigCachePartial({
        ...(opts.lockEnabled !== undefined ? { master_lock_enabled: opts.lockEnabled } : {}),
        ...(opts.unlockMethod !== undefined ? { master_unlock_method: opts.unlockMethod } : {}),
        device_setting_exists: true,
        device_id: deviceId,
      });
      return true;
    }
    // Pre-Phase 115 DB: keep setting strictly local on this device so we do NOT
    // accidentally overwrite other devices' global profiles.master_lock_enabled!
    return false;
  } catch {
    return false;
  }
}

async function persistSecurityPrefsToCloud(opts: {
  hash?: string;
  length?: number;
  lockEnabled?: boolean;
  unlockMethod?: MasterUnlockMethod;
}): Promise<boolean> {
  if (!supabase || !activeUserId) return false;
  const deviceId = getOrCreateDeviceId();
  const deviceLabel = getCurrentDeviceLabel();

  try {
    let { error: rpcErr } = await supabase.rpc('fn_save_my_master_passcode', {
      p_hash: opts.hash ?? null,
      p_length: opts.length ?? null,
      p_lock_enabled: opts.lockEnabled ?? null,
      p_unlock_method: opts.unlockMethod ?? null,
      p_device_id: deviceId,
      p_device_label: deviceLabel,
    });

    // Pre-Phase 115 fallback when changing only the hash (never overwrite global lock_enabled)
    if (rpcErr && /could not find the function|p_device_id/i.test(rpcErr.message || '') && opts.hash) {
      const legacyRpc = await supabase.rpc('fn_save_my_master_passcode', {
        p_hash: opts.hash,
        p_length: opts.length ?? null,
        p_lock_enabled: null,
        p_unlock_method: null,
      });
      rpcErr = legacyRpc.error;
    }

    if (!rpcErr) {
      updateOwnerConfigCachePartial({
        ...(opts.hash ? { master_passcode_hash: opts.hash, has_configured_passcode: true } : {}),
        ...(opts.length !== undefined ? { master_passcode_length: opts.length } : {}),
        ...(opts.lockEnabled !== undefined ? { master_lock_enabled: opts.lockEnabled } : {}),
        ...(opts.unlockMethod !== undefined ? { master_unlock_method: opts.unlockMethod } : {}),
        device_id: deviceId,
      });
      return true;
    }

    // Strict fallback for pre-Phase 89 DB: update ONLY caller's own profile hash
    if (opts.hash && isValidUuid(activeUserId)) {
      const { error: updErr } = await supabase
        .from('profiles')
        .update({
          master_passcode_hash: opts.hash,
          updated_at: new Date().toISOString(),
        })
        .or(`id.eq.${activeUserId},auth_user_id.eq.${activeUserId}`);
      if (!updErr) {
        updateOwnerConfigCachePartial({
          master_passcode_hash: opts.hash,
          has_configured_passcode: true,
        });
        return true;
      }
    }
  } catch {
    // Offline or RPC unavailable
  }
  return false;
}

/**
 * Syncs custom master passcode hash from the current user's profile AND
 * lock ON/OFF + unlock method strictly for THIS device_id.
 */
export async function syncMasterPasscodeHashFromCloud(forceRefresh = false): Promise<string> {
  if (!supabase || !activeUserId) return getActiveMasterHash();

  const deviceId = getOrCreateDeviceId();

  try {
    const config = await fetchOwnerCloudConfig(forceRefresh, deviceId);

    if (config) {
      if (isValidSha256Hex(config.master_passcode_hash)) {
        const cloudHash = config.master_passcode_hash.trim().toLowerCase();
        safeSetLocal(scopedKey('hash'), cloudHash);
        safeRemoveLocal(scopedKey('setup_skipped'));
      }
      if (typeof config.master_passcode_length === 'number' && config.master_passcode_length > 0) {
        safeSetLocal(scopedKey('length'), String(config.master_passcode_length));
      }

      const hasHash = isValidSha256Hex(config.master_passcode_hash) || isLegacyAccount();
      if (!hasHash || config.has_configured_passcode === false) {
        safeSetLocal(deviceScopedKey('lock_enabled'), 'false');
        safeSetLocal(scopedKey('lock_enabled'), 'false');
      } else if (config.device_setting_exists === true && typeof config.master_lock_enabled === 'boolean') {
        const enabled = config.master_lock_enabled;
        safeSetLocal(deviceScopedKey('lock_enabled'), enabled ? 'true' : 'false');
        safeSetLocal(scopedKey('lock_enabled'), enabled ? 'true' : 'false');
      }
      // NOTE: When device_setting_exists is false/undefined (pre-Phase 115 or brand new device),
      // we intentionally keep THIS device's own local setting instead of copying another device's flag!

      if (
        config.device_setting_exists === true &&
        (config.master_unlock_method === 'both' ||
          config.master_unlock_method === 'password' ||
          config.master_unlock_method === 'fingerprint')
      ) {
        safeSetLocal(deviceScopedKey('unlock_method'), config.master_unlock_method);
        safeSetLocal(scopedKey('unlock_method'), config.master_unlock_method);
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(SECURITY_SETTINGS_EVENT));
      }

      if (isValidSha256Hex(config.master_passcode_hash)) {
        return config.master_passcode_hash.trim().toLowerCase();
      }
    }
  } catch {
    // Graceful offline fallback
  }

  return getActiveMasterHash();
}

export function getMasterPasscodeLength(): number | null {
  const stored = safeGetLocal(scopedKey('length'));
  if (stored) {
    const parsed = parseInt(stored, 10);
    if (Number.isFinite(parsed) && parsed >= MIN_PASSCODE_LENGTH && parsed <= MAX_PASSCODE_LENGTH) {
      return parsed;
    }
  }
  if (isLegacyAccount() && getActiveMasterHash() === LEGACY_MASTER_HASH) {
    return 8;
  }
  return null;
}

export function setMasterPasscodeLength(len: number): void {
  if (Number.isFinite(len) && len >= MIN_PASSCODE_LENGTH && len <= MAX_PASSCODE_LENGTH) {
    safeSetLocal(scopedKey('length'), len.toString());
  }
}

export async function testMasterPasscodeSilently(enteredPin: string): Promise<boolean> {
  const trimmed = enteredPin.trim();
  if (!trimmed) return false;
  const activeHash = getActiveMasterHash();
  if (!activeHash) return false;
  const computed = await computeSha256Hex(SALT + trimmed);
  return computed.length === 64 && computed.toLowerCase() === activeHash.toLowerCase();
}

export async function computeSha256Hex(text: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);

  const subtle =
    (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) ||
    (typeof window !== 'undefined' && window.crypto?.subtle);

  if (subtle) {
    const hashBuffer = await subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  return '';
}

/**
 * Computes the salted SHA-256 hex digest for a numeric 4-16 digit Master Passcode PIN.
 */
export async function hashMasterPasscodePin(pin: string): Promise<string | null> {
  const clean = pin.trim();
  if (!isValidMasterPasscodeFormat(clean) || clean.length < 4) {
    return null;
  }
  const digest = (await computeSha256Hex(SALT + clean)).toLowerCase();
  return isValidSha256Hex(digest) ? digest : null;
}

/**
 * First-time Master Passcode creation for newly registered accounts.
 * Turns lock ON for THIS device only.
 */
export async function setupInitialMasterPasscode(
  newPin: string,
  confirmPin: string
): Promise<{
  success: boolean;
  error?: 'INVALID_NEW_FORMAT' | 'PASSCODE_MISMATCH' | 'CRYPTO_UNAVAILABLE';
}> {
  const cleanNew = newPin.trim();
  const cleanConfirm = confirmPin.trim();

  if (!isValidMasterPasscodeFormat(cleanNew) || cleanNew.length < 4) {
    return { success: false, error: 'INVALID_NEW_FORMAT' };
  }
  if (cleanNew !== cleanConfirm) {
    return { success: false, error: 'PASSCODE_MISMATCH' };
  }

  const newHash = (await computeSha256Hex(SALT + cleanNew)).toLowerCase();
  if (!isValidSha256Hex(newHash)) {
    return { success: false, error: 'CRYPTO_UNAVAILABLE' };
  }

  safeSetLocal(scopedKey('hash'), newHash);
  safeSetLocal(scopedKey('length'), String(cleanNew.length));
  safeSetLocal(deviceScopedKey('lock_enabled'), 'true');
  safeSetLocal(scopedKey('lock_enabled'), 'true');
  safeRemoveLocal(scopedKey('setup_skipped'));

  clearFailedAttempts();
  const token = await generateSessionToken();
  try {
    sessionStorage.setItem(STORAGE_SESSION_TOKEN, token);
  } catch {}

  await persistSecurityPrefsToCloud({
    hash: newHash,
    length: cleanNew.length,
    lockEnabled: true,
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SECURITY_SETTINGS_EVENT));
  }

  return { success: true };
}

export async function skipInitialMasterPasscodeSetup(): Promise<void> {
  safeSetLocal(scopedKey('setup_skipped'), 'true');
  safeSetLocal(deviceScopedKey('lock_enabled'), 'false');
  safeSetLocal(scopedKey('lock_enabled'), 'false');
  clearFailedAttempts();
  const token = await generateSessionToken();
  try {
    sessionStorage.setItem(STORAGE_SESSION_TOKEN, token);
  } catch {}
  await persistDeviceSecurityPrefsToCloud({ lockEnabled: false });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SECURITY_SETTINGS_EVENT));
  }
}

export async function verifyMasterPasscode(enteredPin: string): Promise<{
  success: boolean;
  attemptsLeft: number;
  lockedUntil: number | null;
  error?: string;
}> {
  const now = Date.now();
  const lockoutUntil = getLockoutTimestamp();

  if (lockoutUntil && now < lockoutUntil) {
    return {
      success: false,
      attemptsLeft: 0,
      lockedUntil: lockoutUntil,
      error: 'SECURITY_LOCKED',
    };
  }

  const activeHash = getActiveMasterHash();
  if (!activeHash) {
    return {
      success: false,
      attemptsLeft: MAX_ATTEMPTS,
      lockedUntil: null,
      error: 'PASSCODE_NOT_CONFIGURED',
    };
  }

  const computed = await computeSha256Hex(SALT + enteredPin.trim());
  const isValid = computed.length === 64 && computed.toLowerCase() === activeHash.toLowerCase();

  if (isValid) {
    clearFailedAttempts();
    const token = await generateSessionToken();
    try {
      sessionStorage.setItem(STORAGE_SESSION_TOKEN, token);
    } catch {}
    return { success: true, attemptsLeft: MAX_ATTEMPTS, lockedUntil: null };
  }

  const failed = incrementFailedAttempts();
  const attemptsLeft = Math.max(0, MAX_ATTEMPTS - failed);

  if (attemptsLeft === 0) {
    const lockTime = now + LOCKOUT_DURATION_MS;
    setLockoutTimestamp(lockTime);
    return {
      success: false,
      attemptsLeft: 0,
      lockedUntil: lockTime,
      error: 'SECURITY_LOCKED',
    };
  }

  return {
    success: false,
    attemptsLeft,
    lockedUntil: null,
    error: 'INVALID_PASSCODE',
  };
}

export async function verifyCurrentMasterPasscodeForChange(currentPin: string): Promise<{
  success: boolean;
  attemptsLeft: number;
  lockedUntil: number | null;
  error?: 'SECURITY_LOCKED' | 'INVALID_FORMAT' | 'INVALID_CURRENT_PASSCODE';
}> {
  const now = Date.now();
  const lockoutUntil = getLockoutTimestamp();

  if (lockoutUntil && now < lockoutUntil) {
    return {
      success: false,
      attemptsLeft: 0,
      lockedUntil: lockoutUntil,
      error: 'SECURITY_LOCKED',
    };
  }

  const trimmed = currentPin.trim();
  if (!isValidMasterPasscodeFormat(trimmed)) {
    return {
      success: false,
      attemptsLeft: Math.max(0, MAX_ATTEMPTS - getFailedAttempts()),
      lockedUntil: null,
      error: 'INVALID_FORMAT',
    };
  }

  const activeHash = await syncMasterPasscodeHashFromCloud(true);
  if (!activeHash) {
    return { success: true, attemptsLeft: MAX_ATTEMPTS, lockedUntil: null };
  }

  const computed = await computeSha256Hex(SALT + trimmed);
  const isValid = computed.length === 64 && computed.toLowerCase() === activeHash.toLowerCase();

  if (isValid) {
    clearFailedAttempts();
    return { success: true, attemptsLeft: MAX_ATTEMPTS, lockedUntil: null };
  }

  const failed = incrementFailedAttempts();
  const attemptsLeft = Math.max(0, MAX_ATTEMPTS - failed);

  if (attemptsLeft === 0) {
    const lockTime = now + LOCKOUT_DURATION_MS;
    setLockoutTimestamp(lockTime);
    return {
      success: false,
      attemptsLeft: 0,
      lockedUntil: lockTime,
      error: 'SECURITY_LOCKED',
    };
  }

  return {
    success: false,
    attemptsLeft,
    lockedUntil: null,
    error: 'INVALID_CURRENT_PASSCODE',
  };
}

export async function changeMasterPasscode(
  currentPin: string,
  newPin: string,
  confirmPin: string,
  actor?: { name?: string; email?: string; role?: string }
): Promise<{
  success: boolean;
  cloudSynced?: boolean;
  attemptsLeft?: number;
  lockedUntil?: number | null;
  error?:
    | 'SECURITY_LOCKED'
    | 'INVALID_CURRENT_PASSCODE'
    | 'INVALID_NEW_FORMAT'
    | 'PASSCODE_MISMATCH'
    | 'SAME_AS_CURRENT'
    | 'CRYPTO_UNAVAILABLE';
}> {
  const cleanCurrent = currentPin.trim();
  const cleanNew = newPin.trim();
  const cleanConfirm = confirmPin.trim();

  if (!isValidMasterPasscodeFormat(cleanNew)) {
    return { success: false, error: 'INVALID_NEW_FORMAT' };
  }

  if (cleanNew !== cleanConfirm) {
    return { success: false, error: 'PASSCODE_MISMATCH' };
  }

  if (cleanCurrent && cleanNew === cleanCurrent) {
    return { success: false, error: 'SAME_AS_CURRENT' };
  }

  if (getActiveMasterHash()) {
    const verifyRes = await verifyCurrentMasterPasscodeForChange(cleanCurrent);
    if (!verifyRes.success) {
      return {
        success: false,
        attemptsLeft: verifyRes.attemptsLeft,
        lockedUntil: verifyRes.lockedUntil,
        error: verifyRes.error === 'SECURITY_LOCKED' ? 'SECURITY_LOCKED' : 'INVALID_CURRENT_PASSCODE',
      };
    }
  }

  const newHash = (await computeSha256Hex(SALT + cleanNew)).toLowerCase();
  if (!isValidSha256Hex(newHash)) {
    return { success: false, error: 'CRYPTO_UNAVAILABLE' };
  }

  safeSetLocal(scopedKey('hash'), newHash);
  setMasterPasscodeLength(cleanNew.length);
  safeRemoveLocal(scopedKey('setup_skipped'));

  try {
    const token = await generateSessionToken();
    sessionStorage.setItem(STORAGE_SESSION_TOKEN, token);
  } catch {}

  // Update shared passcode hash ONLY (does NOT change lock ON/OFF on other devices)
  const cloudSynced = await persistSecurityPrefsToCloud({
    hash: newHash,
    length: cleanNew.length,
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SECURITY_SETTINGS_EVENT));
  }

  if (supabase && actor?.email) {
    try {
      await supabase.from('admin_audit_logs').insert({
        admin_name: actor.name || 'Counter User',
        admin_email: actor.email,
        admin_role: actor.role || 'Owner',
        action_type: 'PRODUCT_UPDATED',
        title: 'Master Passcode Changed',
        details: 'Updated master security passcode from settings.',
        counter_name: actor.role === 'Admin' ? 'Billing Counter' : 'Owner Master Counter',
      });
    } catch {}
  }

  return { success: true, cloudSynced };
}

export async function isSessionSecurityValid(): Promise<boolean> {
  if (!activeUserId) return false;
  if (!isMasterLockEnabled()) return true;
  try {
    const token = sessionStorage.getItem(STORAGE_SESSION_TOKEN);
    if (!token) return false;

    const parts = token.split('.');
    if (parts.length !== 3 && parts.length !== 2) return false;

    if (parts.length === 3) {
      const [tokenUid, timestampStr, signature] = parts;
      if (tokenUid !== activeUserId) return false;
      const expectedSig = await computeSha256Hex(SALT + activeUserId + timestampStr + 'UNLOCKED');
      return signature === expectedSig;
    }

    if (!isLegacyAccount()) return false;
    const [timestampStr, signature] = parts;
    const expectedSig = await computeSha256Hex(SALT + timestampStr + 'UNLOCKED');
    return signature === expectedSig;
  } catch {
    return false;
  }
}

export function revokeSessionSecurity(): void {
  try {
    sessionStorage.removeItem(STORAGE_SESSION_TOKEN);
  } catch {}
}

export async function grantBiometricSecurityUnlock(): Promise<boolean> {
  try {
    clearFailedAttempts();
    const token = await generateSessionToken();
    sessionStorage.setItem(STORAGE_SESSION_TOKEN, token);
    return true;
  } catch {
    return false;
  }
}

async function generateSessionToken(): Promise<string> {
  const timestamp = Date.now().toString();
  const uid = activeUserId || 'anon';
  const signature = await computeSha256Hex(SALT + uid + timestamp + 'UNLOCKED');
  return `${uid}.${timestamp}.${signature}`;
}

export function getFailedAttempts(): number {
  try {
    const val = sessionStorage.getItem(STORAGE_FAILED_ATTEMPTS);
    return val ? parseInt(val, 10) : 0;
  } catch {
    return 0;
  }
}

function incrementFailedAttempts(): number {
  try {
    const next = getFailedAttempts() + 1;
    sessionStorage.setItem(STORAGE_FAILED_ATTEMPTS, next.toString());
    return next;
  } catch {
    return 1;
  }
}

function clearFailedAttempts(): void {
  try {
    sessionStorage.removeItem(STORAGE_FAILED_ATTEMPTS);
    sessionStorage.removeItem(STORAGE_LOCKOUT_UNTIL);
  } catch {}
}

export function getLockoutTimestamp(): number | null {
  try {
    const val = sessionStorage.getItem(STORAGE_LOCKOUT_UNTIL);
    if (!val) return null;
    const time = parseInt(val, 10);
    if (Date.now() > time) {
      clearFailedAttempts();
      return null;
    }
    return time;
  } catch {
    return null;
  }
}

function setLockoutTimestamp(time: number): void {
  try {
    sessionStorage.setItem(STORAGE_LOCKOUT_UNTIL, time.toString());
  } catch {}
}
