import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck, RefreshCw } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { hasConfiguredMasterPasscode, subscribeToSecuritySettings } from '../../lib/security';
import { useActiveStoreProfile } from '../../services/storeProfileService';
import { getEffectiveUserAccess } from '../../lib/permissions';
import { NotificationPreferencesSection } from './NotificationPreferencesSection';
import { BusinessSettingsSection } from './BusinessSettingsSection';
import {
  SettingsSectionIndex,
  useSettingsSectionNav,
  buildSettingsPanelStyles,
} from './SettingsSectionIndex';
import { ProfileSection } from './sections/ProfileSection';
import { SecuritySection } from './sections/SecuritySection';
import { CloudSyncSection } from './sections/CloudSyncSection';
import { PreferencesSection } from './sections/PreferencesSection';
import { ShopOnlineStoreSection } from './sections/ShopOnlineStoreSection';
import { PosToolsHapticsSection } from './sections/PosToolsHapticsSection';
import { AboutUpdatesSection } from './sections/AboutUpdatesSection';
import { PrivacyTermsSection } from './sections/PrivacyTermsSection';
import { DataPhotosSection } from './sections/DataPhotosSection';
import { DeleteAccountModal } from './modals/DeleteAccountModal';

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
  isCheckingAppUpdate = false,
}) => {
  const { refreshData, isSyncing } = useStore();
  const activeStore = useActiveStoreProfile();
  const { role, workerProfile, refreshProfileAvatars } = useAuth();
  const isOwner = getEffectiveUserAccess(role, workerProfile).hasOwnerUiAccess;

  // Section navigator: shows only the selected section
  const contentRef = useRef<HTMLDivElement | null>(null);
  const { sections, activeId, selectSection } = useSettingsSectionNav(contentRef, [isOwner]);

  const [passcodeReady, setPasscodeReady] = useState(() => hasConfiguredMasterPasscode());
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);

  useEffect(() => {
    return subscribeToSecuritySettings(() => {
      setPasscodeReady(hasConfiguredMasterPasscode());
    });
  }, []);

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
              Settings &amp; Security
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
          <ProfileSection
            passcodeReady={passcodeReady}
            onOpenDeleteAccount={() => setShowDeleteAccountModal(true)}
          />

          <DeleteAccountModal
            isOpen={showDeleteAccountModal}
            onClose={() => setShowDeleteAccountModal(false)}
          />

          {isOwner && (
            <SecuritySection
              passcodeReady={passcodeReady}
              onOpenChangePasscode={onOpenChangePasscode}
              onOpenWorkerManager={onOpenWorkerManager}
            />
          )}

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

          {isOwner && <BusinessSettingsSection />}

          <CloudSyncSection />

          <PreferencesSection />

          {isOwner && <ShopOnlineStoreSection />}

          <PosToolsHapticsSection isOwner={isOwner} />

          {isOwner && (
            <AboutUpdatesSection
              onOpenAppDownload={onOpenAppDownload}
              onCheckAppUpdate={onCheckAppUpdate}
              isCheckingAppUpdate={isCheckingAppUpdate}
            />
          )}

          {!isOwner && (
            <p className="text-center text-[11px] text-slate-400 dark:text-[#7E968C] px-2 pt-1">
              Shop branding, worker accounts, and Master Security PIN are managed by your Shop Owner ({activeStore.name}).
            </p>
          )}

          <PrivacyTermsSection />

          {isOwner && (
            <DataPhotosSection
              onOpenPhotoDatabase={onOpenPhotoDatabase}
              onOpenCategoryPhotos={onOpenCategoryPhotos}
              onOpenBrandLogos={onOpenBrandLogos}
              onOpenImageHealth={onOpenImageHealth}
            />
          )}
        </div>
      </div>
    </div>
  );
};
