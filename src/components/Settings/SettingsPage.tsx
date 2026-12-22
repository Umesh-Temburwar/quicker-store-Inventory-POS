import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ShieldCheck,
  KeyRound,
  Activity,
  ScanLine,
  Download,
  Image as ImageIcon,
  HeartPulse,
  Layers,
  Tag,
  Lock,
  LogOut,
  RefreshCw,
  Camera,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Fingerprint,
  Trash2,
  Wifi,
  WifiOff,
  Vibrate,
  CloudUpload,
  Clock,
  ShoppingBag,
  Users,
  Store,
  Upload,
  Save,
  LifeBuoy
} from 'lucide-react';
import { fetchOnlineStoreConfig, updateOnlineStoreDeliveryTime, updateOnlineStoreStatus } from '../../services/onlineOrdersService';
import { useStore } from '../../context/StoreContext';
import { useTheme, BRAND_THEMES } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import { isMobileDevice, requestMotionPermission } from '../../hooks/useShakeDetector';
import { uploadUserProfilePhoto } from '../../lib/profilePhotoService';
import { formatFileSize } from '../../lib/productImageService';
import { isBiometricSupported } from '../../lib/biometricAuth';
import {
  hasConfiguredMasterPasscode,
  subscribeToSecuritySettings,
  type MasterUnlockMethod,
} from '../../lib/security';
import { getHapticSettings, saveHapticSettings, triggerHaptic, HapticMode } from '../../services/hapticService';
import { useNetworkSync } from '../../hooks/useNetworkSync';
import {
  isAuditStreamEnabledSync,
  setAuditStreamEnabled,
  subscribeToAuditStreamSetting
} from '../../lib/auditStreamConfig';
import {
  SettingSection,
  SettingRow,
  ToggleSwitch
} from './SettingsPrimitives';
import { CURRENT_APP_VERSION, CURRENT_BUILD_NUMBER } from '../../config/appVersion';
import { PLATFORM_BRANDING } from '../../config/branding';
import { INDIAN_STATES } from '../../config/businessCatalog';
import {
  useActiveStoreProfile,
  hasCustomStoreLogo,
  updateMyStoreBranding,
  uploadStoreLogoFile
} from '../../services/storeProfileService';
import { QuickerStoreLogo } from '../Common/QuickerStoreLogo';
import { QLoader } from '../brand/QLoader';
import { getEffectiveUserAccess } from '../../lib/permissions';
import { NotificationPreferencesSection } from './NotificationPreferencesSection';
import { BusinessSettingsSection } from './BusinessSettingsSection';
import { SettingsSectionIndex, useSettingsSectionNav, buildSettingsPanelStyles } from './SettingsSectionIndex';
import { DataBackupRestore } from './DataBackupRestore';
import { completeLegacyBusinessLocation } from '../../services/workspaceService';
import { triggerLegalDocModal, triggerPermissionsManagerModal } from '../Legal/legalModalsBridge';
import { FileText, Info } from 'lucide-react';

interface SettingsPageProps {
  onOpenChangePasscode: () => void;
  onOpenPhotoDatabase: () => void;
  onOpenCategoryPhotos?: () => void;
  onOpenBrandLogos?: () => void;
  onOpenWorkerManager?: () => void;
  onOpenImageHealth?: () => void;
  onOpenAppDownload: () => void;
  onCheckAppUpdate?: () => Promise<any>;
  isCheckingAppUpdate?: boolean;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  onOpenChangePasscode,
  onOpenPhotoDatabase,
  onOpenCategoryPhotos,
  onOpenBrandLogos,
  onOpenWorkerManager,
  onOpenImageHealth,
  onOpenAppDownload,
  onCheckAppUpdate,
  isCheckingAppUpdate = false
}) => {
  const {
    products,
    adminActivities,
    clearAdminActivities,
    refreshData,
    isSyncing,
    triggerGlobalBillingScanner,
    setActiveView
  } = useStore();
  const { brandTheme, setBrandTheme, themeMeta } = useTheme();
  const activeStore = useActiveStoreProfile();
  const {
    user,
    role,
    workerProfile,
    lockSecurity,
    signOut,
    avatarUrl,
    hasCustomAvatar,
    updateProfileAvatar,
    refreshProfileAvatars,
    masterLockEnabled,
    setMasterLockEnabled,
    unlockMethod,
    setUnlockMethod
  } = useAuth();
  const isOwner = getEffectiveUserAccess(role, workerProfile).hasOwnerUiAccess;

  // Section navigator: clicking one of the 14 options shows only that section
  const contentRef = useRef<HTMLDivElement | null>(null);
  const { sections, activeId, selectSection } = useSettingsSectionNav(contentRef, [isOwner]);

  const [biometricSupported, setBiometricSupported] = useState(false);
  const [passcodeReady, setPasscodeReady] = useState(() => hasConfiguredMasterPasscode());
  const [confirmClearAudit, setConfirmClearAudit] = useState(false);
  const [isClearingAudit, setIsClearingAudit] = useState(false);
  const [auditClearFeedback, setAuditClearFeedback] = useState<string | null>(null);

  // Profile Photo Upload State (any raw size -> strictly <= 20 KB compressed)
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [avatarStatus, setAvatarStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Security Controls (Audit Stream)
  const [isAuditStreamEnabled, setIsAuditStreamEnabledState] = useState<boolean>(() => isAuditStreamEnabledSync());

  // Online Store & Delivery ETA Setting
  const [onlineStoreOpen, setOnlineStoreOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ydo_online_store_open') !== 'false';
    } catch {
      return true;
    }
  });
  const [deliveryEtaSetting, setDeliveryEtaSetting] = useState<string>(() => {
    try {
      return localStorage.getItem('ydo_online_delivery_time') || '15-25 mins';
    } catch {
      return '15-25 mins';
    }
  });
  const [isUpdatingOnlineSetting, setIsUpdatingOnlineSetting] = useState<boolean>(false);
  const [onlineSettingFeedback, setOnlineSettingFeedback] = useState<string | null>(null);

  // Shop Profile & Bill Branding Editor State (Owner)
  const storeLogoInputRef = useRef<HTMLInputElement | null>(null);
  const [shopNameInput, setShopNameInput] = useState<string>(() => activeStore.name || '');
  const [shopLogoInput, setShopLogoInput] = useState<string>(() =>
    hasCustomStoreLogo(activeStore) ? activeStore.logo_url || '' : ''
  );
  const [shopTaglineInput, setShopTaglineInput] = useState<string>(() => activeStore.tagline || '');
  const [shopPhoneInput, setShopPhoneInput] = useState<string>(() => activeStore.phone || '');
  const [shopAddressInput, setShopAddressInput] = useState<string>(() => activeStore.address || '');
  const [shopCityInput, setShopCityInput] = useState<string>(() => activeStore.city || '');
  const [shopStateInput, setShopStateInput] = useState<string>(() => activeStore.state || '');
  const [shopPincodeInput, setShopPincodeInput] = useState<string>(() => activeStore.pincode || '');
  const [shopGstInput, setShopGstInput] = useState<string>(() => activeStore.gst_number || '');
  const [shopFssaiInput, setShopFssaiInput] = useState<string>(() => activeStore.fssai_number || '');
  const [shopUpiInput, setShopUpiInput] = useState<string>(() => activeStore.upi_id || '');
  const [shopFooterInput, setShopFooterInput] = useState<string>(() => activeStore.bill_footer_note || '');
  const [isUploadingShopLogo, setIsUploadingShopLogo] = useState<boolean>(false);
  const [isSavingShopBranding, setIsSavingShopBranding] = useState<boolean>(false);
  const [shopBrandingStatus, setShopBrandingStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    return subscribeToSecuritySettings(() => {
      setPasscodeReady(hasConfiguredMasterPasscode());
    });
  }, []);

  useEffect(() => {
    setShopNameInput(activeStore.name || '');
    setShopLogoInput(hasCustomStoreLogo(activeStore) ? activeStore.logo_url || '' : '');
    setShopTaglineInput(activeStore.tagline || '');
    setShopPhoneInput(activeStore.phone || '');
    setShopAddressInput(activeStore.address || '');
    setShopCityInput(activeStore.city || '');
    setShopStateInput(activeStore.state || '');
    setShopPincodeInput(activeStore.pincode || '');
    setShopGstInput(activeStore.gst_number || '');
    setShopFssaiInput(activeStore.fssai_number || '');
    setShopUpiInput(activeStore.upi_id || '');
    setShopFooterInput(activeStore.bill_footer_note || '');
  }, [activeStore]);

  const handleShopLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setIsUploadingShopLogo(true);
    setShopBrandingStatus(null);
    const res = await uploadStoreLogoFile(file, activeStore.id);
    setIsUploadingShopLogo(false);
    if (res.error || !res.publicUrl) {
      setShopBrandingStatus({
        type: 'error',
        message: res.error || 'Failed to upload shop logo.',
      });
      return;
    }
    setShopLogoInput(res.publicUrl);
    setShopBrandingStatus({
      type: 'success',
      message: 'Logo uploaded! Tap "Save Shop Profile" to apply on all bills.',
    });
  };

  const handleSaveShopBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (role !== 'Owner' || isSavingShopBranding) return;
    if (!activeStore.id) {
      setShopBrandingStatus({ type: 'error', message: 'No active business selected.' });
      return;
    }
    if (!shopStateInput.trim()) {
      setShopBrandingStatus({ type: 'error', message: 'Select your registered business state before saving.' });
      return;
    }
    setIsSavingShopBranding(true);
    setShopBrandingStatus(null);
    const res = await updateMyStoreBranding({
      name: shopNameInput,
      logo_url: shopLogoInput.trim() || '',
      tagline: shopTaglineInput,
      phone: shopPhoneInput,
      address: shopAddressInput,
      city: shopCityInput,
      state: shopStateInput,
      pincode: shopPincodeInput,
      gst_number: shopGstInput,
      fssai_number: shopFssaiInput,
      upi_id: shopUpiInput,
      bill_footer_note: shopFooterInput,
    });
    if (res.error) {
      setIsSavingShopBranding(false);
      setShopBrandingStatus({ type: 'error', message: res.error });
      return;
    }
    const locationRes = await completeLegacyBusinessLocation({
      storeId: activeStore.id || '',
      stateName: shopStateInput,
      city: shopCityInput,
      pincode: shopPincodeInput,
      address: shopAddressInput,
    });
    if (!locationRes.success) {
      setIsSavingShopBranding(false);
      setShopBrandingStatus({
        type: 'error',
        message: `Shop profile saved, but location setup failed: ${locationRes.error || 'Please try again.'}`,
      });
      return;
    }
    setIsSavingShopBranding(false);
    setShopBrandingStatus({
      type: 'success',
      message: `Saved! Bills & receipts now show "${res.profile?.name}" and your shop logo.`,
    });
  };

  // Shake-to-Scan setting
  const [shakeToScanEnabled, setShakeToScanEnabled] = useLocalStorage<boolean>('ydo_shake_to_scan_enabled', true);

  // Haptic & Vibration setting
  const [hapticConfig, setHapticConfig] = useState(getHapticSettings);
  const { isOnline, pendingCount, isSyncing: isOfflineSyncing, syncNow: syncOfflineNow } = useNetworkSync();

  const handleToggleHaptic = () => {
    const next = saveHapticSettings({ enabled: !hapticConfig.enabled });
    setHapticConfig(next);
    if (next.enabled) triggerHaptic('success');
  };

  const handleSelectHapticMode = (mode: HapticMode) => {
    const next = saveHapticSettings({ mode });
    setHapticConfig(next);
    triggerHaptic('tap');
  };

  const handleCustomDurationChange = (dur: number) => {
    const next = saveHapticSettings({ customDurationMs: dur, mode: 'custom' });
    setHapticConfig(next);
    triggerHaptic('tap');
  };

  useEffect(() => {
    fetchOnlineStoreConfig().then((cfg) => {
      setOnlineStoreOpen(cfg.isOpen);
      setDeliveryEtaSetting(cfg.deliveryTime);
    }).catch(() => {});
    const unsubAudit = subscribeToAuditStreamSetting(setIsAuditStreamEnabledState);
    isBiometricSupported().then(setBiometricSupported).catch(() => setBiometricSupported(false));
    return () => {
      unsubAudit();
    };
  }, []);

  const handleToggleOnlineStore = async () => {
    setIsUpdatingOnlineSetting(true);
    const nextOpen = !onlineStoreOpen;
    setOnlineStoreOpen(nextOpen);
    try {
      await updateOnlineStoreStatus(nextOpen, deliveryEtaSetting);
      setOnlineSettingFeedback(`Online store is now ${nextOpen ? 'OPEN' : 'CLOSED'}`);
      setTimeout(() => setOnlineSettingFeedback(null), 3000);
    } catch (e) {
      console.warn('Failed to update online store status:', e);
    } finally {
      setIsUpdatingOnlineSetting(false);
    }
  };

  const handleUpdateDeliveryEta = async (newEta: string) => {
    setIsUpdatingOnlineSetting(true);
    setDeliveryEtaSetting(newEta);
    const ok = await updateOnlineStoreDeliveryTime(newEta);
    setIsUpdatingOnlineSetting(false);
    if (ok) {
      setOnlineSettingFeedback(`⚡ Delivery time set to "${newEta}". E-Commerce app updated live!`);
      setTimeout(() => setOnlineSettingFeedback(null), 3500);
    }
  };

  // Count products missing or with invalid image URLs from existing store state (zero extra queries)
  const imageIssueCount = useMemo(() => {
    return products.reduce((count, prod) => {
      const url = (prod.image_url || '').trim();
      const hasValidUrl = /^https?:\/\//i.test(url);
      return hasValidUrl ? count : count + 1;
    }, 0);
  }, [products]);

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

  const handleToggleAuditStream = () => {
    if (role !== 'Owner') return;
    const nextVal = !isAuditStreamEnabled;
    setAuditStreamEnabled(nextVal);
    setIsAuditStreamEnabledState(nextVal);
  };

  const handleToggleShakeScanner = async () => {
    const nextEnabled = !shakeToScanEnabled;
    setShakeToScanEnabled(nextEnabled);
    if (nextEnabled) {
      try {
        await requestMotionPermission();
      } catch {
        // Non-blocking on Android Chrome
      }
    }
  };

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
        userId: user?.id || null
      });
      await updateProfileAvatar(result.avatarUrl);
      const origLabel = formatFileSize(result.compressed.originalBytes);
      const finalLabel = formatFileSize(result.compressed.compressedBytes);
      const fmtLabel = result.compressed.extension.toUpperCase();
      setAvatarStatus({
        type: 'success',
        message: result.syncedAcrossDevices
          ? `Synced across devices (${origLabel} → ${finalLabel} ${fmtLabel})`
          : `Updated (${origLabel} → ${finalLabel} ${fmtLabel})`
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not update profile photo. Please try another image.';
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
        message: 'Profile photo reset to default'
      });
    } catch {
      setAvatarStatus({
        type: 'error',
        message: 'Could not reset profile photo'
      });
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleClearAuditStream = async () => {
    if (role !== 'Owner' || isClearingAudit) return;
    setIsClearingAudit(true);
    setAuditClearFeedback(null);
    try {
      const res = await clearAdminActivities();
      setConfirmClearAudit(false);
      setAuditClearFeedback(
        res.error
          ? res.error
          : `Cleared ${res.deletedCount} audit log${res.deletedCount === 1 ? '' : 's'}`
      );
    } finally {
      setIsClearingAudit(false);
    }
  };

  const [updateFeedback, setUpdateFeedback] = useState<string | null>(null);

  const handleManualCheckUpdate = async () => {
    if (!onCheckAppUpdate || isCheckingAppUpdate) return;
    setUpdateFeedback('Checking for latest updates...');
    try {
      const res = await onCheckAppUpdate();
      if (!res?.hasUpdate) {
        setUpdateFeedback(`You are using the latest version (v${CURRENT_APP_VERSION}). No updates needed!`);
        setTimeout(() => setUpdateFeedback(null), 4500);
      } else {
        setUpdateFeedback(null);
      }
    } catch {
      setUpdateFeedback('Unable to check for updates. Please check connection.');
      setTimeout(() => setUpdateFeedback(null), 4500);
    }
  };

  const handleTestShakeScanner = () => {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([80]);
      } catch {
        // Ignore unsupported vibration API errors
      }
    }
    triggerGlobalBillingScanner();
  };

  const shakeSubtitle = shakeToScanEnabled
    ? isMobileDevice()
      ? 'Active — shake phone to open scanner'
      : 'Enabled on mobile devices'
    : 'Turned OFF — phone shake disabled';

  return (
    <div className="-mx-2.5 -mt-2.5 sm:-mx-6 sm:-mt-6 min-h-full bg-slate-50 dark:bg-[#0B1210]">
      {/* Sticky Page Header Bar with Sync Button */}
      <div className="sticky top-0 z-20 bg-white/95 dark:bg-[#131F1B]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-[#24352F]">
        <div className="max-w-5xl mx-auto px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <h1 className="text-base font-bold text-slate-900 dark:text-[#E7F0EC] tracking-tight truncate">
              Settings & Security
            </h1>
          </div>

          <button
            type="button"
            disabled={isSyncing}
            onClick={() => {
              if (!isSyncing) {
                refreshData();
                void refreshProfileAvatars();
              }
            }}
            aria-label="Sync Database"
            className="h-9 px-3.5 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition active:scale-95 shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing...' : 'Sync'}</span>
          </button>
        </div>

        {/* Mobile / tablet: horizontal section chips (sticks with the header) */}
        <div className="max-w-5xl mx-auto px-4">
          <SettingsSectionIndex variant="strip" sections={sections} activeId={activeId} onSelect={selectSection} />
        </div>
      </div>

      {/* One-section-at-a-time visibility + side slide animation */}
      <style>{buildSettingsPanelStyles(sections)}</style>

      {/* Main Content */}
      <div className="max-w-5xl mx-auto px-4 pt-4 pb-[calc(7rem+env(safe-area-inset-bottom))] lg:pb-10 lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-6 lg:items-start">
        {/* Desktop: sticky section rail */}
        <aside className="hidden lg:block sticky top-24 self-start">
          <SettingsSectionIndex variant="rail" sections={sections} activeId={activeId} onSelect={selectSection} />
        </aside>

        {/* Section content column — only the selected section stays visible */}
        <div
          ref={contentRef}
          data-settings-viewport="true"
          data-active={activeId ?? ''}
          className="min-w-0"
        >
        {/* Compact Profile Summary Card + Profile Photo Updater + Quick Counter Actions */}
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
        </section>

        {/* SECTION 1: SECURITY (Owner-only lock management, Worker Accounts & Audit Stream) */}
        {isOwner && (
          <SettingSection title="SECURITY" anchorId="settings-security" indexLabel="Security">
          <SettingRow
            icon={<Lock className="w-5 h-5" />}
            tone={masterLockEnabled ? 'emerald' : 'amber'}
            title="Master Password Lock"
            subtitle={
              !passcodeReady
                ? 'Set a master password first. The counter stays open until then.'
                : masterLockEnabled
                ? 'ON — Require unlock after login or idle'
                : 'OFF — Open app directly without lock screen'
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
            <div className="px-4 py-3.5 space-y-2.5 bg-white dark:bg-[#131F1B]">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                  <Fingerprint className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-slate-900 dark:text-[#E7F0EC] leading-snug">
                    Unlock Method
                  </div>
                  <div className="text-xs text-slate-500 dark:text-[#8FA69C] leading-snug">
                    {unlockMethod === 'fingerprint'
                      ? 'Unlock with mobile fingerprint (password fallback available)'
                      : unlockMethod === 'password'
                      ? 'Unlock using master password only'
                      : 'Unlock with mobile fingerprint or master password'}
                  </div>
                </div>
              </div>

              <div
                role="radiogroup"
                aria-label="Master password unlock method"
                className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#0F1916] border border-slate-200/80 dark:border-[#24352F]"
              >
                {(
                  [
                    { id: 'password', label: 'Password' },
                    { id: 'fingerprint', label: 'Fingerprint' },
                    { id: 'both', label: 'Both' }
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
                        active
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-[#9DB2A9] hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <p className="text-[11px] text-slate-400 dark:text-[#7E968C]">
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
            subtitle="Numeric digits passcode (any length)"
            onClick={onOpenChangePasscode}
            showChevron
          />

          {onOpenWorkerManager && role === 'Owner' && (
            <SettingRow
              icon={<Users className="w-5 h-5" />}
              tone="emerald"
              title="Workers, IDs & Passwords"
              subtitle="Create Worker IDs, customize usernames, passwords & store permissions"
              onClick={onOpenWorkerManager}
              showChevron
            />
          )}

          <SettingRow
            icon={<Activity className="w-5 h-5" />}
            tone="amber"
            title="Live Audit Stream"
            subtitle={isAuditStreamEnabled ? 'Active (ON)' : 'Paused (OFF)'}
            onClick={role === 'Owner' ? handleToggleAuditStream : undefined}
            disabled={role !== 'Owner'}
            rightContent={
              <ToggleSwitch
                checked={isAuditStreamEnabled}
                onChange={handleToggleAuditStream}
                disabled={role !== 'Owner'}
                ariaLabel="Live Audit Stream"
              />
            }
          />

          {/* Delete / Clear Live Audit Stream Data (Owner only) */}
          {role === 'Owner' && (
            <div className="px-4 py-3.5 bg-white dark:bg-[#131F1B] space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-red-50 dark:bg-rose-950/50 text-red-600 dark:text-rose-400">
                    <Trash2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold text-slate-900 dark:text-[#E7F0EC] leading-snug">
                      Delete Live Audit Stream Data
                    </div>
                    <div className="text-xs text-slate-500 dark:text-[#8FA69C] leading-snug">
                      {auditClearFeedback
                        ? auditClearFeedback
                        : `${adminActivities.length} audit log${adminActivities.length === 1 ? '' : 's'} currently stored`}
                    </div>
                  </div>
                </div>

                {!confirmClearAudit && (
                  <button
                    type="button"
                    disabled={isClearingAudit}
                    onClick={() => {
                      setAuditClearFeedback(null);
                      setConfirmClearAudit(true);
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 border border-red-200 dark:border-rose-800/60 text-red-700 dark:text-rose-300 text-xs font-bold transition active:scale-95 shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    Clear Data
                  </button>
                )}
              </div>

              {confirmClearAudit && (
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-red-50/80 dark:bg-rose-950/35 border border-red-200 dark:border-rose-800/60">
                  <span className="text-[11px] font-semibold text-red-800 dark:text-rose-200">
                    Permanently delete all live audit logs?
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isClearingAudit}
                      onClick={() => setConfirmClearAudit(false)}
                      className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isClearingAudit}
                      onClick={() => void handleClearAuditStream()}
                      className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      {isClearingAudit ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </SettingSection>
        )}

        {/* SECTION: NOTIFICATIONS & REMINDERS (OWNER ONLY) */}
        {isOwner && (
          <div
            id="settings-notifications"
            data-settings-section="notifications"
            data-settings-label="Notifications"
            className="scroll-mt-32"
          >
            <NotificationPreferencesSection />
          </div>
        )}

        {/* SECTION: MULTI-BUSINESS & WORKSPACE (OWNER ONLY) */}
        {isOwner && <BusinessSettingsSection />}

        {/* SECTION 2: OFFLINE & CLOUD SYNC */}
        <SettingSection title="OFFLINE & CLOUD SYNC" anchorId="settings-sync" indexLabel="Cloud Sync">
          <div className="p-4 bg-white dark:bg-[#131F1B] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  isOnline 
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400' 
                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400'
                }`}>
                  {isOnline ? <Wifi className="w-5 h-5" /> : <WifiOff className="w-5 h-5" />}
                </div>
                <div>
                  <div className="text-[14px] font-semibold text-slate-900 dark:text-[#E7F0EC] leading-snug">
                    {isOnline ? 'Online (Connected to Cloud)' : 'Offline Mode Active'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-[#8FA69C]">
                    {pendingCount > 0 
                      ? `${pendingCount} action(s) waiting to sync` 
                      : 'All records synced with database'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={isOfflineSyncing || (!isOnline && pendingCount === 0)}
                onClick={() => void syncOfflineNow()}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold transition disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                {isOfflineSyncing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Syncing...</span>
                  </>
                ) : (
                  <>
                    <CloudUpload className="w-3.5 h-3.5" />
                    <span>Sync Now</span>
                  </>
                )}
              </button>
            </div>
            
            <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] leading-relaxed">
              When internet is disconnected, the app automatically works in offline mode. All billings, inventory stock, and returns are stored safely on your device and will auto-sync when network returns.
            </p>
          </div>
        </SettingSection>

        {/* SECTION 3: PREFERENCES & HAPTICS */}
        <SettingSection title="PREFERENCES" anchorId="settings-preferences" indexLabel="Preferences">
          <div className="p-4 bg-white dark:bg-[#131F1B] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-[#E7F0EC]">
                  App &amp; Website Theme (4 Themes)
                </h4>
                <p className="text-xs text-slate-500 dark:text-[#8FA69C]">
                  Active: {themeMeta.label} ({themeMeta.mode === 'dark' ? 'Dark' : 'Light'})
                </p>
              </div>
              <span
                className="w-4 h-4 rounded-full border border-black/15 dark:border-white/25 shrink-0"
                style={{ backgroundColor: themeMeta.primary }}
              />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {BRAND_THEMES.map((meta) => {
                const isActive = brandTheme === meta.id;
                return (
                  <button
                    key={meta.id}
                    type="button"
                    onClick={() => setBrandTheme(meta.id)}
                    aria-pressed={isActive}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition cursor-pointer ${
                      isActive
                        ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/50 text-slate-900 dark:text-white shadow-2xs'
                        : 'border-slate-200 dark:border-[#24352F] bg-slate-50/60 dark:bg-[#0F1A17] text-slate-600 dark:text-[#8FA69C] hover:border-emerald-400/60'
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-full shrink-0 border border-black/15 dark:border-white/20"
                      style={{ backgroundColor: meta.primary }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{meta.label}</div>
                      <div className="text-[10px] opacity-75 truncate">
                        {meta.mode === 'dark' ? 'Dark' : 'Light'}
                        {meta.recommended ? ' • Default' : ''}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
          <SettingRow
            icon={<LifeBuoy className="w-5 h-5" />}
            tone="emerald"
            title="Help &amp; Support Form"
            subtitle="Report an issue or contact store support desk"
            onClick={() => setActiveView('support')}
            showChevron
          />
        </SettingSection>

        {/* SECTION: MY SHOP PROFILE, BILL BRANDING & ONLINE STORE (Owner Editable — merged former "Online Store" option) */}
        {isOwner && (
          <SettingSection title="SHOP PROFILE, BRANDING & ONLINE STORE" anchorId="settings-shop-profile" indexLabel="Shop & Online Store">
              {!activeStore.state?.trim() && (
                <div role="status" className="mb-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  Complete your shop location to enable state-based barcode catalogue access.
                </div>
              )}
            <form
              onSubmit={(e) => void handleSaveShopBranding(e)}
              className="p-4 bg-white dark:bg-[#131F1B] space-y-4"
            >
              <input
                ref={storeLogoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => void handleShopLogoUpload(e)}
                className="hidden"
              />

              {shopBrandingStatus && (
                <div
                  className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 border ${
                    shopBrandingStatus.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {shopBrandingStatus.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{shopBrandingStatus.message}</span>
                </div>
              )}

              {/* Shop Logo Picker */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 p-3 rounded-2xl bg-slate-50 dark:bg-[#1A2A25] border border-slate-200/80 dark:border-[#24352F]">
                <div className="w-16 h-16 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] flex items-center justify-center overflow-hidden shrink-0 p-1 shadow-2xs">
                  {shopLogoInput ? (
                    <img
                      src={shopLogoInput}
                      alt={shopNameInput || 'Shop Logo'}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <QuickerStoreLogo size="md" showWordmark={false} />
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isUploadingShopLogo}
                      onClick={() => storeLogoInputRef.current?.click()}
                      className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs active:scale-95 transition cursor-pointer disabled:opacity-60"
                    >
                      {isUploadingShopLogo ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>{shopLogoInput ? 'Change Shop Logo' : 'Upload Shop Logo'}</span>
                    </button>

                    {shopLogoInput && (
                      <button
                        type="button"
                        onClick={() => setShopLogoInput('')}
                        className="h-9 px-3 rounded-xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] text-slate-600 dark:text-slate-300 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-[#22352E] cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <input
                    type="url"
                    value={shopLogoInput}
                    onChange={(e) => setShopLogoInput(e.target.value)}
                    placeholder="Or paste custom shop logo URL (https://...)"
                    className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] text-slate-900 dark:text-[#E7F0EC] text-xs font-mono focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
                  />
                </div>
              </div>

              {/* Shop Details Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                    Shop Name (Shown on Bills, PDFs &amp; Receipts) *
                  </label>
                  <div className="relative">
                    <Store className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={shopNameInput}
                      onChange={(e) => setShopNameInput(e.target.value)}
                      placeholder="e.g. Shree Ganesh Dairy & Kirana"
                      className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-sm font-semibold focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                    Bill Subtitle / Tagline
                  </label>
                  <input
                    type="text"
                    value={shopTaglineInput}
                    onChange={(e) => setShopTaglineInput(e.target.value)}
                    placeholder="e.g. Fresh Milk, Dairy, Groceries & Daily Essentials"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                    Shop Phone Number
                  </label>
                  <input
                    type="tel"
                    value={shopPhoneInput}
                    onChange={(e) => setShopPhoneInput(e.target.value)}
                    placeholder="e.g. +91 98XXXXXXXX"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                    Store UPI ID (for Bills &amp; QR)
                  </label>
                  <input
                    type="text"
                    value={shopUpiInput}
                    onChange={(e) => setShopUpiInput(e.target.value)}
                    placeholder="e.g. yourshop@ybl"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-mono focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                    Shop Address
                  </label>
                  <input
                    type="text"
                    value={shopAddressInput}
                    onChange={(e) => setShopAddressInput(e.target.value)}
                    placeholder="Street / Market / Landmark"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                    City
                  </label>
                  <input
                    type="text"
                    value={shopCityInput}
                    onChange={(e) => setShopCityInput(e.target.value)}
                    placeholder="City"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                    State / Union Territory
                  </label>
                  <select
                    value={shopStateInput}
                    onChange={(e) => setShopStateInput(e.target.value)}
                    required
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
                  >
                    <option value="">Select state</option>
                    {INDIAN_STATES.map((state) => (
                      <option key={state} value={state}>{state}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                    PIN Code
                  </label>
                  <input
                    type="text"
                    value={shopPincodeInput}
                    onChange={(e) => setShopPincodeInput(e.target.value)}
                    placeholder="431517"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-mono focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                    GSTIN (Optional)
                  </label>
                  <input
                    type="text"
                    value={shopGstInput}
                    onChange={(e) => setShopGstInput(e.target.value.toUpperCase())}
                    placeholder="27ABCDE1234F1Z5"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-mono uppercase focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                    FSSAI / License No. (Optional)
                  </label>
                  <input
                    type="text"
                    value={shopFssaiInput}
                    onChange={(e) => setShopFssaiInput(e.target.value)}
                    placeholder="Optional license number"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-mono focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
                    Bill Thank-You / Footer Note
                  </label>
                  <input
                    type="text"
                    value={shopFooterInput}
                    onChange={(e) => setShopFooterInput(e.target.value)}
                    placeholder="Thank you! Visit again"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSavingShopBranding}
                aria-busy={isSavingShopBranding}
                className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition cursor-pointer disabled:opacity-60"
              >
                {isSavingShopBranding ? (
                  <QLoader variant="button" label="Saving Shop Branding" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>{isSavingShopBranding ? 'Saving Shop Branding...' : 'Save Shop Profile & Bill Branding'}</span>
              </button>
            </form>

          {onlineSettingFeedback && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-2 animate-fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{onlineSettingFeedback}</span>
            </div>
          )}

          <SettingRow
            icon={<ShoppingBag className="w-5 h-5" />}
            tone={onlineStoreOpen ? 'emerald' : 'rose'}
            title="Online Customer Store"
            subtitle={
              onlineStoreOpen
                ? 'Store is OPEN • Customers can place orders online'
                : 'Store is CLOSED • Customer app shows "Shop is Closed"'
            }
            onClick={handleToggleOnlineStore}
            rightContent={
              <ToggleSwitch
                checked={onlineStoreOpen}
                onChange={handleToggleOnlineStore}
                ariaLabel="Toggle Online Store Open/Closed"
              />
            }
          />

          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-500" />
                <span className="text-xs font-bold text-slate-800 dark:text-[#E7F0EC]">
                  E-Commerce Delivery Time Promise:
                </span>
              </div>
              <span className="text-xs font-extrabold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-0.5 rounded-full border border-amber-300 dark:border-amber-700">
                ⚡ {deliveryEtaSetting}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-[#8FA69C]">
              This promise time will be displayed in real-time across the customer web app (Header, Banners & Cart):
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {[
                '10-15 mins',
                '15-25 mins',
                '20-30 mins',
                '30-45 mins',
                '45-60 mins',
              ].map((eta) => (
                <button
                  key={eta}
                  type="button"
                  disabled={isUpdatingOnlineSetting}
                  onClick={() => handleUpdateDeliveryEta(eta)}
                  className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    deliveryEtaSetting === eta
                      ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-xs'
                      : 'bg-slate-50 dark:bg-[#1A2A25] border-slate-200 dark:border-[#2A3E37] text-slate-700 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  {eta}
                </button>
              ))}
            </div>
          </div>
          </SettingSection>
        )}

        {/* SECTION 3: POS TOOLS & HAPTICS (merged former "Haptics" option) */}
        <SettingSection title="POS TOOLS & HAPTICS" anchorId="settings-pos-tools" indexLabel="POS Tools & Haptics">
          <SettingRow
            icon={<ScanLine className="w-5 h-5" />}
            tone="emerald"
            title="Shake to Open Scanner"
            subtitle={shakeSubtitle}
            onClick={() => void handleToggleShakeScanner()}
            rightContent={
              <ToggleSwitch
                checked={shakeToScanEnabled}
                onChange={() => void handleToggleShakeScanner()}
                ariaLabel="Shake to Open Scanner"
              />
            }
          />

          {isOwner && (
            <SettingRow
              icon={<ScanLine className="w-5 h-5" />}
              tone="amber"
              title="Test Shake Scanner"
              onClick={handleTestShakeScanner}
              showChevron
            />
          )}

          <SettingRow
            icon={<Vibrate className="w-5 h-5" />}
            tone={hapticConfig.enabled ? 'emerald' : 'amber'}
            title="Vibration Feedback"
            subtitle={
              hapticConfig.enabled
                ? `ON — Mode: ${hapticConfig.mode.toUpperCase()}${hapticConfig.mode === 'custom' ? ` (${hapticConfig.customDurationMs}ms)` : ''}`
                : 'OFF — Haptic vibration disabled'
            }
            onClick={handleToggleHaptic}
            rightContent={
              <ToggleSwitch
                checked={hapticConfig.enabled}
                onChange={handleToggleHaptic}
                ariaLabel="Toggle Vibration Feedback"
              />
            }
          />

          {isOwner && hapticConfig.enabled && (
            <div className="px-4 py-3.5 space-y-3 bg-white dark:bg-[#131F1B]">
              <div className="text-xs font-bold text-slate-700 dark:text-[#E7F0EC]">
                Feedback Intensity:
              </div>
              <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#0F1916] border border-slate-200/80 dark:border-[#24352F]">
                {(['light', 'medium', 'strong', 'custom'] as HapticMode[]).map((m) => {
                  const isActive = hapticConfig.mode === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleSelectHapticMode(m)}
                      className={`min-h-[34px] px-2 py-1 rounded-lg text-xs font-bold capitalize transition active:scale-95 cursor-pointer ${
                        isActive
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-[#9DB2A9] hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>

              {hapticConfig.mode === 'custom' && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex justify-between text-xs text-slate-600 dark:text-[#8FA69C]">
                    <span>Custom Vibration Duration:</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {hapticConfig.customDurationMs} ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min="5"
                    max="120"
                    step="5"
                    value={hapticConfig.customDurationMs}
                    onChange={(e) => handleCustomDurationChange(parseInt(e.target.value, 10))}
                    className="w-full accent-emerald-600 cursor-pointer"
                  />
                </div>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => triggerHaptic('tap')}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1A2A25] dark:hover:bg-[#253932] text-xs font-bold text-slate-700 dark:text-[#E7F0EC] transition active:scale-95 cursor-pointer"
                >
                  ⚡ Test Vibration
                </button>
              </div>
            </div>
          )}

        </SettingSection>

        {/* SECTION 4: ABOUT, APP UPDATES & ACTIVE STORE (Owner Only — merged former "App Updates" option) */}
        {isOwner && (
          <SettingSection title="ABOUT, UPDATES & ACTIVE STORE" anchorId="settings-about" indexLabel="About & Updates">
            <SettingRow
              icon={<RefreshCw className={`w-5 h-5 ${isCheckingAppUpdate ? 'animate-spin' : ''}`} />}
              tone="emerald"
              title="Check for App Updates"
              subtitle={
                updateFeedback 
                  ? updateFeedback 
                  : `Current: v${CURRENT_APP_VERSION} (Build ${CURRENT_BUILD_NUMBER}) • Tap to verify new APK`
              }
              onClick={handleManualCheckUpdate}
              showChevron
            />

            <SettingRow
              icon={<Download className="w-5 h-5" />}
              tone="teal"
              title="Download / Install Official APK"
              subtitle={`Install official ${PLATFORM_BRANDING.appName} app for Android`}
              onClick={onOpenAppDownload}
              showChevron
            />

            <div className="p-4 space-y-3 bg-white dark:bg-[#131F1B]">
              <div className="flex items-center justify-between gap-3">
                <QuickerStoreLogo size="md" showWordmark showSubtitle />
                <span className="px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/40 shrink-0">
                  v{CURRENT_APP_VERSION}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-[#8FA69C]">
                {PLATFORM_BRANDING.appDescription} &bull; {PLATFORM_BRANDING.tagline}
              </p>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1A2A25] border border-slate-200/80 dark:border-[#24352F] space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800 dark:text-white">
                    Active Store: {activeStore.name}
                  </span>
                  <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                    {activeStore.code}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-[#8FA69C]">
                  {activeStore.address}, {activeStore.city} - {activeStore.pincode} &bull; {activeStore.phone}
                </p>
              </div>
            </div>
          </SettingSection>
        )}

        {!isOwner && (
          <p className="text-center text-[11px] text-slate-400 dark:text-[#7E968C] px-2 pt-1">
            Shop branding, worker accounts, and Master Security PIN are managed by your Shop Owner ({activeStore.name}).
          </p>
        )}

        {/* PLAY STORE COMPLIANCE, PRIVACY & PERMISSIONS (All Users) */}
        <SettingSection title="PRIVACY, TERMS & PERMISSIONS" anchorId="settings-privacy" indexLabel="Privacy & Terms">
          <SettingRow
            icon={<ShieldCheck className="w-5 h-5" />}
            tone="emerald"
            title="App Permissions & Consent Manager"
            subtitle="Review or update Camera & Notification permissions"
            onClick={() => triggerPermissionsManagerModal()}
            showChevron
          />
          <SettingRow
            icon={<Lock className="w-5 h-5" />}
            tone="teal"
            title="Privacy Policy"
            subtitle="Data protection, RLS isolation & device usage disclosure"
            onClick={() => triggerLegalDocModal('privacy')}
            showChevron
          />
          <SettingRow
            icon={<FileText className="w-5 h-5" />}
            tone="amber"
            title="Terms & Conditions"
            subtitle="Play Store app license, GST & counter billing terms"
            onClick={() => triggerLegalDocModal('terms')}
            showChevron
          />
          <SettingRow
            icon={<Trash2 className="w-5 h-5" />}
            tone="rose"
            title="Account & Data Deletion Policy"
            subtitle="How to permanently delete store & worker data"
            onClick={() => triggerLegalDocModal('data-deletion')}
            showChevron
          />
          <SettingRow
            icon={<Info className="w-5 h-5" />}
            tone="teal"
            title="About Quiker — Inventory & POS Billing"
            subtitle={`v${CURRENT_APP_VERSION} • Android package com.yogeshwari.dairyinventory`}
            onClick={() => triggerLegalDocModal('about')}
            showChevron
          />
        </SettingSection>

        {/* SECTION 5: DATA & PHOTOS (Owner Only) */}
        {isOwner && (
          <SettingSection title="DATA & PHOTOS" anchorId="settings-data" indexLabel="Data & Photos">
            <SettingRow
              icon={<ImageIcon className="w-5 h-5" />}
              tone="emerald"
              title="Product Photo Database"
              subtitle="Audit & update packshots"
              onClick={onOpenPhotoDatabase}
              showChevron
            />

            {onOpenCategoryPhotos && (
              <SettingRow
                icon={<Layers className="w-5 h-5" />}
                tone="emerald"
                title="Category Photos & Custom URLs"
                subtitle="Update category images for E-Commerce & POS"
                onClick={onOpenCategoryPhotos}
                showChevron
              />
            )}

            {onOpenBrandLogos && (
              <SettingRow
                icon={<Tag className="w-5 h-5" />}
                tone="emerald"
                title="Brand Master & Logos"
                subtitle="Manage brand logos, priority order & E-Commerce visibility"
                onClick={onOpenBrandLogos}
                showChevron
              />
            )}

            {onOpenImageHealth && (
              <SettingRow
                icon={<HeartPulse className="w-5 h-5" />}
                tone={imageIssueCount > 0 ? 'amber' : 'emerald'}
                title="Product Image Health"
                subtitle="Fix missing, broken, or non-square product photos"
                onClick={onOpenImageHealth}
                badgeCount={imageIssueCount}
                showChevron
              />
            )}

            {/* Backup & Restore (device-level JSON export / import) */}
            <DataBackupRestore />
          </SettingSection>
        )}
        </div>
      </div>
    </div>
  );
};
