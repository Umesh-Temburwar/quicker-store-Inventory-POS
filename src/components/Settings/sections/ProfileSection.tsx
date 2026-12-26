import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Loader2,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Lock,
  LogOut,
  Fingerprint,
  KeyRound,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { COUNTRY_CODES } from '../../../config/businessCatalog';
import { uploadUserProfilePhoto } from '../../../lib/profilePhotoService';
import { formatFileSize } from '../../../lib/productImageService';
import { isBiometricSupported } from '../../../lib/biometricAuth';
import { getCurrentDeviceLabel, type MasterUnlockMethod } from '../../../lib/security';
import { validateProfileFields } from '../../../lib/taxInvoiceUtils';
import { SettingRow, ToggleSwitch } from '../SettingsPrimitives';
import { SettingsScopeBadge } from '../components/SettingsScopeBadge';
import { StickySaveBar } from '../components/StickySaveBar';
import { useRegisterDirtySection, useUnsavedChangesContext } from '../hooks/useUnsavedChanges';
import { useSettingsAccess } from '../hooks/useSettingsAccess';
import { DeviceManagementCard } from '../parts/DeviceManagementCard';
import { recordSettingsAuditEvent } from '../../../lib/settingsSyncAudit';

interface ProfileSectionProps {
  passcodeReady: boolean;
  onOpenChangePasscode: () => void;
  onOpenDeleteAccount: () => void;
}

const getInitialName = (meta: Record<string, unknown> | undefined, role: string): string => {
  if (typeof meta?.full_name === 'string' && meta.full_name.trim()) return meta.full_name.trim();
  return role === 'Owner' ? '' : '';
};

const getInitialPhone = (meta: Record<string, unknown> | undefined): string => {
  const raw =
    typeof meta?.phone === 'string'
      ? meta.phone
      : typeof meta?.mobile === 'string'
      ? meta.mobile
      : '';
  return raw.replace(/\D/g, '');
};

const getInitialCountryCode = (meta: Record<string, unknown> | undefined): string => {
  const cc = typeof meta?.phone_country_code === 'string' ? meta.phone_country_code.trim() : '';
  return cc || '+91';
};

export const ProfileSection: React.FC<ProfileSectionProps> = ({
  passcodeReady,
  onOpenChangePasscode,
  onOpenDeleteAccount,
}) => {
  const {
    user,
    role,
    workerProfile,
    lockSecurity,
    signOut,
    avatarUrl,
    hasCustomAvatar,
    updateProfileAvatar,
    updateMyProfileInfo,
    masterLockEnabled,
    setMasterLockEnabled,
    unlockMethod,
    setUnlockMethod,
  } = useAuth();
  const { activeWorkspace } = useWorkspace();
  const { isOwner } = useSettingsAccess();
  const { guardNavigation } = useUnsavedChangesContext();

  const meta = user?.user_metadata as Record<string, unknown> | undefined;
  const savedBaseline = useMemo(
    () => ({
      fullName: getInitialName(meta, role),
      phone: getInitialPhone(meta),
      countryCode: getInitialCountryCode(meta),
    }),
    // Only recompute baseline when actual metadata values change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [meta?.full_name, meta?.phone, meta?.mobile, meta?.phone_country_code, role]
  );

  // Editable Profile Form State
  const [fullName, setFullName] = useState(savedBaseline.fullName);
  const [phone, setPhone] = useState(savedBaseline.phone);
  const [countryCode, setCountryCode] = useState(savedBaseline.countryCode);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileStatus, setProfileStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [touched, setTouched] = useState<{ fullName?: boolean; phone?: boolean }>({});

  useEffect(() => {
    setFullName(savedBaseline.fullName);
    setPhone(savedBaseline.phone);
    setCountryCode(savedBaseline.countryCode);
  }, [savedBaseline]);

  const validation = useMemo(
    () => validateProfileFields(fullName, phone, countryCode),
    [fullName, phone, countryCode]
  );

  const modifiedCount = useMemo(() => {
    let count = 0;
    if (fullName.trim() !== savedBaseline.fullName.trim()) count += 1;
    if (phone.replace(/\D/g, '') !== savedBaseline.phone.replace(/\D/g, '')) count += 1;
    if (countryCode.trim() !== savedBaseline.countryCode.trim()) count += 1;
    return count;
  }, [fullName, phone, countryCode, savedBaseline]);

  const isDirty = modifiedCount > 0;

  const handleDiscardProfile = useCallback(() => {
    setFullName(savedBaseline.fullName);
    setPhone(savedBaseline.phone);
    setCountryCode(savedBaseline.countryCode);
    setTouched({});
    setProfileStatus(null);
  }, [savedBaseline]);

  const handleSaveProfile = useCallback(async (): Promise<boolean> => {
    if (isSavingProfile) return false;
    setTouched({ fullName: true, phone: true });
    if (!validation.valid) {
      setProfileStatus({
        type: 'error',
        text: validation.fullNameError || validation.phoneError || 'Fix validation errors.',
      });
      return false;
    }
    setIsSavingProfile(true);
    setProfileStatus(null);
    try {
      const res = await updateMyProfileInfo({
        fullName: validation.cleanName,
        phone: validation.cleanPhone,
        phoneCountryCode: validation.cleanCountryCode,
      });
      if (!res.success) {
        setProfileStatus({ type: 'error', text: res.error || 'Could not update profile.' });
        return false;
      }
      setProfileStatus({ type: 'success', text: 'Profile updated across your account.' });
      void recordSettingsAuditEvent({
        storeId: activeWorkspace?.store_id,
        action: 'profile.updated',
        entityType: 'profile',
        entityId: user?.id,
        metadata: { countryCode: validation.cleanCountryCode, hasPhone: Boolean(validation.cleanPhone) },
      });
      setTimeout(() => setProfileStatus(null), 4000);
      return true;
    } finally {
      setIsSavingProfile(false);
    }
  }, [isSavingProfile, validation, updateMyProfileInfo, activeWorkspace?.store_id, user?.id]);

  useRegisterDirtySection('profile-info', {
    label: 'Account Profile',
    isDirty,
    modifiedCount,
    discard: handleDiscardProfile,
    save: validation.valid ? handleSaveProfile : undefined,
  });

  // Biometric sensor detection for owner device lock section
  const [biometricSupported, setBiometricSupported] = useState(false);
  useEffect(() => {
    if (!isOwner) return;
    isBiometricSupported().then(setBiometricSupported).catch(() => setBiometricSupported(false));
  }, [isOwner]);

  // Avatar Upload State (strictly <= 20 KB compressed)
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [avatarStatus, setAvatarStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const displayName =
    savedBaseline.fullName || (role === 'Owner' ? 'Shop Owner' : 'Store Worker');
  const roleLabel = role === 'Owner' ? 'Owner' : workerProfile?.staffRole || 'Operator';
  const emailVerified = Boolean(user?.email_confirmed_at);
  const createdDateLabel = user?.created_at
    ? new Date(user.created_at).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : null;

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isUploadingAvatar) return;

    setIsUploadingAvatar(true);
    setAvatarStatus(null);
    try {
      const result = await uploadUserProfilePhoto({
        file,
        userEmail: user?.email || null,
        userRole: role,
        userId: user?.id || null,
      });
      await updateProfileAvatar(result.avatarUrl);
      const origLabel = formatFileSize(result.compressed.originalBytes);
      const finalLabel = formatFileSize(result.compressed.compressedBytes);
      const fmtLabel = result.compressed.extension.toUpperCase();
      setAvatarStatus({
        type: 'success',
        message: result.syncedAcrossDevices
          ? `Synced across devices (${origLabel} → ${finalLabel} ${fmtLabel})`
          : `Updated (${origLabel} → ${finalLabel} ${fmtLabel})`,
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not update profile photo. Please try another image.';
      setAvatarStatus({ type: 'error', message: msg });
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleResetAvatar = async () => {
    if (isUploadingAvatar) return;
    setIsUploadingAvatar(true);
    setAvatarStatus(null);
    try {
      await updateProfileAvatar(null);
      setAvatarStatus({ type: 'success', message: 'Profile photo reset to default' });
    } catch {
      setAvatarStatus({ type: 'error', message: 'Could not reset profile photo' });
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  return (
    <div id="settings-profile" data-settings-section="profile" data-settings-label="Profile" className="space-y-5 scroll-mt-36">
      {/* Card 1: Profile Summary & Avatar */}
      <section
        aria-label="Profile Summary & Editor"
        className="rounded-2xl border shadow-sm p-4 sm:p-5 space-y-4"
        style={{ backgroundColor: 'var(--surface-1)', borderColor: 'var(--border)' }}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2" style={{ color: 'var(--fg)' }}>
              <UserIcon className="w-4 h-4 opacity-80" aria-hidden="true" />
              <span>My Profile</span>
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--fg-muted)' }}>
              Update your photo, display name and contact number
            </p>
          </div>
          <SettingsScopeBadge scope="account" />
        </div>

        <input
          ref={avatarInputRef}
          id="profile-avatar-upload"
          name="profile_avatar_upload"
          type="file"
          accept="image/*"
          onChange={(e) => void handleAvatarFileSelected(e)}
          className="hidden"
        />

        <div className="flex items-center gap-3.5 min-w-0">
          <button
            type="button"
            onClick={() => avatarInputRef.current?.click()}
            disabled={isUploadingAvatar}
            aria-label="Update profile photo"
            title="Tap to update profile photo (auto-compressed to ≤20 KB)"
            className="relative w-14 h-14 rounded-full shrink-0 group focus:outline-none focus:ring-2 cursor-pointer disabled:opacity-70"
            style={{ ['--tw-ring-color' as string]: 'rgb(var(--primary-rgb) / 0.45)' }}
          >
            <div className="w-full h-full rounded-full overflow-hidden border-2 border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-center">
              {avatarUrl ? (
                <img src={avatarUrl} alt={displayName} className="w-full h-full object-cover" />
              ) : (
                <span className="text-lg font-black text-emerald-700 dark:text-emerald-300">
                  {(displayName[0] || 'U').toUpperCase()}
                </span>
              )}
            </div>
            {isUploadingAvatar ? (
              <span className="absolute inset-0 rounded-full bg-black/55 flex items-center justify-center">
                <Loader2 className="w-5 h-5 text-white animate-spin" />
              </span>
            ) : (
              <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-emerald-600 group-hover:bg-emerald-700 text-white border-2 border-white dark:border-[#131F1B] flex items-center justify-center shadow-xs transition">
                <Camera className="w-3 h-3" />
              </span>
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-bold truncate" style={{ color: 'var(--fg)' }}>
              {displayName}
            </div>
            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold shrink-0">
                {roleLabel}
              </span>
              {workerProfile?.workerCode && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#1A2A25] text-slate-700 dark:text-slate-200 font-mono text-[11px] font-bold shrink-0">
                  ID: {workerProfile.workerCode}
                </span>
              )}
              {role !== 'Owner' && workerProfile?.username ? (
                <span className="text-xs font-mono truncate" style={{ color: 'var(--fg-muted)' }}>
                  @{workerProfile.username}
                </span>
              ) : user?.email ? (
                <span className="text-xs truncate" style={{ color: 'var(--fg-muted)' }}>
                  {user.email}
                </span>
              ) : null}
            </div>
            <p className="text-[11px] mt-1 truncate" style={{ color: 'var(--fg-muted)' }}>
              Any photo size auto-compressed to ≤20 KB
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isUploadingAvatar}
            onClick={() => avatarInputRef.current?.click()}
            className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100/90 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98] disabled:opacity-60 cursor-pointer"
          >
            {isUploadingAvatar ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>Compressing to ≤20 KB...</span>
              </>
            ) : (
              <>
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span>{hasCustomAvatar ? 'Change Profile Photo' : 'Update Profile Photo'}</span>
              </>
            )}
          </button>

          {hasCustomAvatar && (
            <button
              type="button"
              disabled={isUploadingAvatar}
              onClick={() => void handleResetAvatar()}
              aria-label="Reset profile photo to default"
              className="min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98] disabled:opacity-60 shrink-0 cursor-pointer"
              style={{
                borderColor: 'var(--border)',
                backgroundColor: 'var(--surface-2)',
                color: 'var(--fg-muted)',
              }}
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {avatarStatus && (
          <div
            role="status"
            className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 ${
              avatarStatus.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/50'
                : 'bg-red-50 dark:bg-rose-950/40 text-red-700 dark:text-rose-300 border border-red-200/80 dark:border-rose-800/50'
            }`}
          >
            {avatarStatus.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600 dark:text-rose-400" />
            )}
            <span className="min-w-0 truncate">{avatarStatus.message}</span>
          </div>
        )}

        {/* Editable Personal Info Fields (fn_update_my_profile) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSaveProfile();
          }}
          className="pt-3 border-t space-y-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <div>
            <label
              htmlFor="profile-full-name"
              className="block text-[11px] font-bold mb-1"
              style={{ color: 'var(--fg-muted)' }}
            >
              Full Name *
            </label>
            <input
              id="profile-full-name"
              type="text"
              value={fullName}
              onBlur={() => setTouched((t) => ({ ...t, fullName: true }))}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Enter your full name"
              autoComplete="name"
              aria-invalid={Boolean(touched.fullName && validation.fullNameError)}
              className="w-full h-11 px-3 rounded-xl border text-sm font-medium focus:outline-none focus:ring-2"
              style={{
                backgroundColor: 'var(--surface-2)',
                borderColor:
                  touched.fullName && validation.fullNameError ? '#e11d48' : 'var(--border)',
                color: 'var(--fg)',
                ['--tw-ring-color' as string]: 'rgb(var(--primary-rgb) / 0.35)',
              }}
            />
            {touched.fullName && validation.fullNameError && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1 font-medium">
                {validation.fullNameError}
              </p>
            )}
          </div>

          <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2.5">
            <div>
              <label
                htmlFor="profile-country-code"
                className="block text-[11px] font-bold mb-1"
                style={{ color: 'var(--fg-muted)' }}
              >
                Code
              </label>
              <select
                id="profile-country-code"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                className="w-full h-11 px-2.5 rounded-xl border text-xs font-semibold focus:outline-none focus:ring-2"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  borderColor: 'var(--border)',
                  color: 'var(--fg)',
                  ['--tw-ring-color' as string]: 'rgb(var(--primary-rgb) / 0.35)',
                }}
              >
                {COUNTRY_CODES.map((cc) => (
                  <option key={cc.code} value={cc.code}>
                    {cc.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="profile-mobile"
                className="block text-[11px] font-bold mb-1"
                style={{ color: 'var(--fg-muted)' }}
              >
                Contact Mobile Number
              </label>
              <input
                id="profile-mobile"
                type="tel"
                inputMode="tel"
                value={phone}
                onBlur={() => setTouched((t) => ({ ...t, phone: true }))}
                onChange={(e) => setPhone(e.target.value.replace(/[^\d+\- ]/g, ''))}
                placeholder={countryCode === '+91' ? '98XXXXXXXX' : 'Phone number'}
                autoComplete="tel-national"
                aria-invalid={Boolean(touched.phone && validation.phoneError)}
                className="w-full h-11 px-3 rounded-xl border text-sm font-mono focus:outline-none focus:ring-2"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  borderColor:
                    touched.phone && validation.phoneError ? '#e11d48' : 'var(--border)',
                  color: 'var(--fg)',
                  ['--tw-ring-color' as string]: 'rgb(var(--primary-rgb) / 0.35)',
                }}
              />
            </div>
          </div>

          {touched.phone && validation.phoneError && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
              {validation.phoneError}
            </p>
          )}
          <p className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
            Contact number is separate from your authentication login phone and is not marked OTP-verified when edited here.
          </p>
        </form>

        {/* Read-Only Account Identity */}
        <div
          className="pt-3 border-t grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="p-2.5 rounded-xl border" style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)' }}>
            <span className="block text-[10px] font-bold uppercase tracking-wide" style={{ color: 'var(--fg-muted)' }}>
              Registered Email
            </span>
            <span className="font-mono font-semibold truncate block mt-0.5">{user?.email || '—'}</span>
          </div>
          <div className="p-2.5 rounded-xl border" style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)' }}>
            <span className="block text-[10px] font-bold uppercase tracking-wide" style={{ color: 'var(--fg-muted)' }}>
              Verification Status
            </span>
            <span className={`font-semibold block mt-0.5 ${emailVerified ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
              {emailVerified ? 'Email verified' : 'Pending email verification'}
            </span>
          </div>
          <div className="p-2.5 rounded-xl border" style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)' }}>
            <span className="block text-[10px] font-bold uppercase tracking-wide" style={{ color: 'var(--fg-muted)' }}>
              Account Created
            </span>
            <span className="font-semibold block mt-0.5">{createdDateLabel || '—'}</span>
          </div>
          <div className="p-2.5 rounded-xl border" style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)' }}>
            <span className="block text-[10px] font-bold uppercase tracking-wide" style={{ color: 'var(--fg-muted)' }}>
              Active Business / Workspace
            </span>
            <span className="font-semibold truncate block mt-0.5">
              {activeWorkspace ? `${activeWorkspace.name} (${activeWorkspace.code})` : '—'}
            </span>
          </div>
        </div>
      </section>

      <StickySaveBar
        isDirty={isDirty}
        modifiedCount={modifiedCount}
        isSaving={isSavingProfile}
        isValid={validation.valid}
        statusMessage={profileStatus}
        onSave={() => void handleSaveProfile()}
        onDiscard={handleDiscardProfile}
        saveLabel="Save Profile"
        sectionLabel="Account Profile"
      />

      {/* Card 2: Owner Device Lock & Master Passcode (relocated from Security & Access) */}
      {isOwner && (
        <section
          id="settings-device-lock"
          aria-label="Device Lock & Master Passcode"
          className="rounded-2xl border shadow-sm overflow-hidden divide-y"
          style={{
            backgroundColor: 'var(--surface-1)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="px-4 py-3 flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2" style={{ color: 'var(--fg)' }}>
                <ShieldCheck className="w-4 h-4 opacity-80" aria-hidden="true" />
                <span>Device Lock &amp; Master Passcode</span>
              </h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--fg-muted)' }}>
                Lock ON/OFF and unlock method are stored per device; passcode hash is shared across your devices
              </p>
            </div>
            <SettingsScopeBadge scope="per_device_synced" />
          </div>

          <SettingRow
            icon={<Lock className="w-5 h-5" />}
            tone={masterLockEnabled ? 'emerald' : 'amber'}
            title="Master Password Lock"
            subtitle={
              !passcodeReady
                ? 'Set a master password first. The counter stays open until then.'
                : masterLockEnabled
                ? `ON on this device (${getCurrentDeviceLabel()}) — other devices stay separate`
                : `OFF on this device (${getCurrentDeviceLabel()}) — other devices stay separate`
            }
            onClick={() => {
              if (!passcodeReady) {
                onOpenChangePasscode();
                return;
              }
              setMasterLockEnabled(!masterLockEnabled);
            }}
            rightContent={
              <ToggleSwitch
                checked={passcodeReady && masterLockEnabled}
                onChange={() => {
                  if (!passcodeReady) {
                    onOpenChangePasscode();
                    return;
                  }
                  setMasterLockEnabled(!masterLockEnabled);
                }}
                ariaLabel="Master Password Lock"
              />
            }
          />

          {masterLockEnabled && (
            <div className="px-4 py-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                    <Fingerprint className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold leading-snug" style={{ color: 'var(--fg)' }}>
                      Unlock Method
                    </div>
                    <div className="text-xs leading-snug" style={{ color: 'var(--fg-muted)' }}>
                      {unlockMethod === 'fingerprint'
                        ? 'Unlock with mobile fingerprint (password fallback available)'
                        : unlockMethod === 'password'
                        ? 'Unlock using master password only'
                        : 'Unlock with mobile fingerprint or master password'}
                    </div>
                  </div>
                </div>
                <SettingsScopeBadge scope="per_device_synced" />
              </div>

              <div
                role="radiogroup"
                aria-label="Master password unlock method"
                className="grid grid-cols-3 gap-1.5 p-1 rounded-xl border"
                style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)' }}
              >
                {(
                  [
                    { id: 'password', label: 'Password' },
                    { id: 'fingerprint', label: 'Fingerprint' },
                    { id: 'both', label: 'Both' },
                  ] as Array<{ id: MasterUnlockMethod; label: string }>
                ).map((opt) => {
                  const active = unlockMethod === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setUnlockMethod(opt.id)}
                      className={`min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                        active ? 'text-white shadow-xs' : 'hover:opacity-90'
                      }`}
                      style={
                        active
                          ? { backgroundColor: 'var(--brand-primary)' }
                          : { color: 'var(--fg-muted)' }
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <p className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
                {biometricSupported
                  ? '✓ Fingerprint / biometric sensor ready on this device.'
                  : 'Fingerprint unlocks automatically on mobile phones with a biometric sensor.'}
              </p>
            </div>
          )}

          <SettingRow
            icon={<KeyRound className="w-5 h-5" />}
            tone="emerald"
            title="Change Master Passcode"
            subtitle="Numeric digits passcode (any length) • Account-wide PIN hash"
            rightContent={<SettingsScopeBadge scope="account" />}
            onClick={onOpenChangePasscode}
            showChevron
          />
        </section>
      )}

      {/* Card 2b: Registered Synced Devices (Phase 9) */}
      {isOwner && <DeviceManagementCard />}

      {/* Card 3: Session & Danger Zone */}
      <section
        aria-label="Session and Account Deletion"
        className="rounded-2xl border shadow-sm p-4 space-y-3"
        style={{ backgroundColor: 'var(--surface-1)', borderColor: 'var(--border)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--fg-muted)' }}>
            Session
          </span>
          <SettingsScopeBadge scope="this_device" />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={!passcodeReady || !masterLockEnabled}
            onClick={() => {
              if (!passcodeReady || !masterLockEnabled) return;
              lockSecurity();
            }}
            className="min-h-[44px] px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50/60 hover:bg-amber-100/80 dark:bg-amber-950/25 dark:hover:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center justify-center gap-2 transition active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <Lock className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {!passcodeReady ? 'Set password first' : masterLockEnabled ? 'Lock Counter' : 'Lock is OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => guardNavigation(() => void signOut())}
            className="min-h-[44px] px-3 py-2 rounded-xl border border-red-300 dark:border-rose-800/70 bg-red-50/60 hover:bg-red-100/80 dark:bg-rose-950/25 dark:hover:bg-rose-950/50 text-red-700 dark:text-rose-300 text-xs font-bold inline-flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span className="truncate">Logout</span>
          </button>
        </div>

        {user?.email && (
          <div className="pt-3 border-t flex items-center justify-between gap-2" style={{ borderColor: 'var(--border)' }}>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-xs font-bold text-rose-700 dark:text-rose-400">
                  Delete Quiker ERP Account
                </p>
                <SettingsScopeBadge scope="account" />
              </div>
              <p className="text-[11px] truncate mt-0.5" style={{ color: 'var(--fg-muted)' }}>
                Permanently delete your login, profile &amp; solo-owned workspaces
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenDeleteAccount}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-rose-400 dark:border-rose-700 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-bold shrink-0 cursor-pointer"
            >
              Delete Account
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
