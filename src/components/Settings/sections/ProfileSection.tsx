import React, { useRef, useState } from 'react';
import {
  Camera,
  Loader2,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Lock,
  LogOut,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { uploadUserProfilePhoto } from '../../../lib/profilePhotoService';
import { formatFileSize } from '../../../lib/productImageService';

interface ProfileSectionProps {
  passcodeReady: boolean;
  onOpenDeleteAccount: () => void;
}

export const ProfileSection: React.FC<ProfileSectionProps> = ({
  passcodeReady,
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
    masterLockEnabled,
  } = useAuth();

  // Profile Photo Upload State (any raw size -> strictly <= 20 KB compressed)
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [avatarStatus, setAvatarStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const currentUserName =
    typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
      ? user.user_metadata.full_name.trim()
      : role === 'Owner'
      ? 'Shop Owner'
      : 'Store Worker';

  const roleLabel =
    role === 'Owner'
      ? 'Owner'
      : workerProfile?.staffRole || 'Operator';

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input so selecting the same file again still triggers onChange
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
      setAvatarStatus({
        type: 'success',
        message: 'Profile photo reset to default',
      });
    } catch {
      setAvatarStatus({
        type: 'error',
        message: 'Could not reset profile photo',
      });
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  return (
    <section
      id="settings-profile"
      data-settings-section="profile"
      data-settings-label="Profile"
      aria-label="Profile Summary"
      className="bg-white dark:bg-[#131F1B] rounded-2xl border border-slate-200/80 dark:border-[#24352F] shadow-sm p-4 space-y-3.5 scroll-mt-32"
    >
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
          className="relative w-14 h-14 rounded-full shrink-0 group focus:outline-none focus:ring-2 focus:ring-emerald-500/50 cursor-pointer disabled:opacity-70"
        >
          <div className="w-full h-full rounded-full overflow-hidden border-2 border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40">
            <img
              src={avatarUrl}
              alt={currentUserName}
              className="w-full h-full object-cover"
            />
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
          <div className="text-[15px] font-bold text-slate-900 dark:text-[#E7F0EC] truncate">
            {currentUserName}
          </div>
          <div className="flex items-center gap-2 mt-0.5 min-w-0 flex-wrap">
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold shrink-0">
              {roleLabel}
            </span>
            {workerProfile?.workerCode && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#1A2A25] text-slate-700 dark:text-slate-200 font-mono text-[11px] font-bold shrink-0">
                ID: {workerProfile.workerCode}
              </span>
            )}
            {role !== 'Owner' && workerProfile?.username ? (
              <span className="text-xs font-mono text-slate-500 dark:text-[#8FA69C] truncate">
                @{workerProfile.username}
              </span>
            ) : user?.email && (
              <span className="text-xs text-slate-500 dark:text-[#8FA69C] truncate">
                {user.email}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 dark:text-[#7E968C] mt-1 truncate">
            Any photo size auto-compressed to ≤20 KB
          </p>
        </div>
      </div>

      {/* Profile Photo Actions */}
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
            title="Reset to default photo"
            className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 hover:bg-slate-100 dark:bg-[#1A2A25] dark:hover:bg-[#223630] text-slate-600 dark:text-[#9DB2A9] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98] disabled:opacity-60 shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>Reset</span>
          </button>
        )}
      </div>

      {/* Live Compression / Upload Feedback */}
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

      {/* Lock Counter & Logout Quick Actions */}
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
          onClick={() => signOut()}
          className="min-h-[44px] px-3 py-2 rounded-xl border border-red-300 dark:border-rose-800/70 bg-red-50/60 hover:bg-red-100/80 dark:bg-rose-950/25 dark:hover:bg-rose-950/50 text-red-700 dark:text-rose-300 text-xs font-bold inline-flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span className="truncate">Logout</span>
        </button>
      </div>

      {/* Danger Zone: Permanently Delete Personal Account */}
      {user?.email && (
        <div className="pt-2 border-t border-slate-100 dark:border-[#24352F] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-rose-700 dark:text-rose-400">Delete Quiker ERP Account</p>
            <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] truncate">
              Permanently delete your login, profile &amp; solo-owned workspaces
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenDeleteAccount}
            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-rose-400 dark:border-rose-700 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-bold shrink-0 cursor-pointer"
          >
            Delete Account
          </button>
        </div>
      )}
    </section>
  );
};
