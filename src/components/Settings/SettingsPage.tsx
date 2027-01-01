import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { hasConfiguredMasterPasscode, subscribeToSecuritySettings } from '../../lib/security';
import { useActiveStoreProfile } from '../../services/storeProfileService';
import { NotificationPreferencesSection } from './NotificationPreferencesSection';
import { BusinessSettingsSection } from './BusinessSettingsSection';
import { SettingsShell } from './components/SettingsShell';
import { useSettingsAccess } from './hooks/useSettingsAccess';
import { useSettingsSearch, type SettingsSearchResult } from './hooks/useSettingsSearch';
import { useUnsavedChangesContext } from './hooks/useUnsavedChanges';
import {
  findGroupBySectionAnchor,
  getVisibleGroups,
  type SettingsGroupId,
  type SettingsSectionRef,
} from './settingsRegistry';
import { ProfileSection } from './sections/ProfileSection';
import { SecuritySection } from './sections/SecuritySection';
import { CloudSyncSection } from './sections/CloudSyncSection';
import { PreferencesSection } from './sections/PreferencesSection';
import { ShopOnlineStoreSection } from './sections/ShopOnlineStoreSection';
import { TaxInvoiceSection } from './parts/TaxInvoiceSection';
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
  onOpenBarcodeIntegrations?: () => void;
  onOpenAppDownload: () => void;
  onCheckAppUpdate?: () => Promise<any>;
  isCheckingAppUpdate?: boolean;
}

const scrollToAnchorSmooth = (anchorId: string) => {
  const target = document.getElementById(anchorId);
  if (!target) return;
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const top = target.getBoundingClientRect().top + window.scrollY - 136;
  window.scrollTo({
    top: Math.max(0, top),
    behavior: prefersReduced ? 'auto' : 'smooth',
  });
};

const SettingsPageInner: React.FC<SettingsPageProps> = ({
  onOpenChangePasscode,
  onOpenPhotoDatabase,
  onOpenCategoryPhotos,
  onOpenBrandLogos,
  onOpenWorkerManager,
  onOpenImageHealth,
  onOpenBarcodeIntegrations,
  onOpenAppDownload,
  onCheckAppUpdate,
  isCheckingAppUpdate = false,
}) => {
  const { refreshData, isSyncing } = useStore();
  const activeStore = useActiveStoreProfile();
  const { refreshProfileAvatars } = useAuth();
  const access = useSettingsAccess();
  const { isOwner } = access;
  const { guardNavigation } = useUnsavedChangesContext();

  const visibleGroups = useMemo(() => getVisibleGroups(access), [access]);

  const [activeGroupId, setActiveGroupId] = useState<SettingsGroupId>(() => {
    if (typeof window !== 'undefined' && window.location.hash) {
      const matched = findGroupBySectionAnchor(visibleGroups, window.location.hash);
      if (matched) return matched.group.id;
    }
    return visibleGroups[0]?.id ?? 'account';
  });
  const [activeSectionId, setActiveSectionId] = useState<string | null>(() => {
    if (typeof window !== 'undefined' && window.location.hash) {
      const matched = findGroupBySectionAnchor(visibleGroups, window.location.hash);
      if (matched?.section) return matched.section.sectionId;
    }
    return visibleGroups[0]?.sections[0]?.sectionId ?? null;
  });
  const [mobileView, setMobileView] = useState<'list' | 'detail'>(() => {
    if (typeof window !== 'undefined' && window.location.hash) {
      const matched = findGroupBySectionAnchor(visibleGroups, window.location.hash);
      if (matched) return 'detail';
    }
    return 'list';
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedAnchorId, setHighlightedAnchorId] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const [passcodeReady, setPasscodeReady] = useState(() => hasConfiguredMasterPasscode());
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);

  const { results: searchResults, totalSearchableCount } = useSettingsSearch(searchQuery, access);

  useEffect(() => {
    return subscribeToSecuritySettings(() => {
      setPasscodeReady(hasConfiguredMasterPasscode());
    });
  }, []);

  useEffect(() => {
    if (!visibleGroups.some((g) => g.id === activeGroupId)) {
      const fallback = visibleGroups[0];
      if (fallback) {
        setActiveGroupId(fallback.id);
        setActiveSectionId(fallback.sections[0]?.sectionId ?? null);
        setMobileView('list');
      }
    }
  }, [visibleGroups, activeGroupId]);

  const pulseHighlight = useCallback((anchorId: string) => {
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current);
    }
    setHighlightedAnchorId(anchorId);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedAnchorId(null);
      highlightTimerRef.current = null;
    }, 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const jumpToAnchor = useCallback(
    (groupId: SettingsGroupId, anchorId: string, sectionId: string) => {
      setActiveGroupId(groupId);
      setActiveSectionId(sectionId);
      setMobileView('detail');
      if (typeof window !== 'undefined') {
        try {
          const nextHash = `#${anchorId}`;
          if (window.location.hash !== nextHash) {
            window.history.pushState(null, '', nextHash);
          }
        } catch {
          // ignore history errors in restricted webviews
        }
      }
      window.setTimeout(() => {
        scrollToAnchorSmooth(anchorId);
        pulseHighlight(anchorId);
      }, 60);
    },
    [pulseHighlight]
  );

  // Sync with URL hash deep links (including #settings-device-lock alias & browser Back/Forward)
  useEffect(() => {
    const applyHash = () => {
      if (typeof window === 'undefined' || !window.location.hash) return;
      const matched = findGroupBySectionAnchor(visibleGroups, window.location.hash);
      if (!matched) return;
      const targetSec = matched.section ?? matched.group.sections[0];
      const targetAnchor = matched.highlightAnchor ?? targetSec?.anchorId;
      if (targetSec && targetAnchor) {
        setActiveGroupId(matched.group.id);
        setActiveSectionId(targetSec.sectionId);
        setMobileView('detail');
        window.setTimeout(() => {
          scrollToAnchorSmooth(targetAnchor);
          pulseHighlight(targetAnchor);
        }, 60);
      }
    };

    if (typeof window !== 'undefined' && window.location.hash) {
      applyHash();
    }
    window.addEventListener('hashchange', applyHash);
    window.addEventListener('popstate', applyHash);
    return () => {
      window.removeEventListener('hashchange', applyHash);
      window.removeEventListener('popstate', applyHash);
    };
  }, [visibleGroups, pulseHighlight]);

  // Scroll-spy for multi-section groups
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const activeGroup = visibleGroups.find((g) => g.id === activeGroupId);
    if (!activeGroup || activeGroup.sections.length <= 1) return;

    const elements = activeGroup.sections
      .map((s) => document.getElementById(s.anchorId))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) {
          const id = visible[0].target.getAttribute('data-settings-section');
          if (id) setActiveSectionId(id);
        }
      },
      { rootMargin: '-140px 0px -55% 0px', threshold: 0.05 }
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [activeGroupId, visibleGroups]);

  const handleSelectGroup = useCallback(
    (groupId: SettingsGroupId, openMobileDetail = false) => {
      if (groupId === activeGroupId) {
        if (openMobileDetail) setMobileView('detail');
        return;
      }
      const target = visibleGroups.find((g) => g.id === groupId);
      if (!target) return;
      guardNavigation(() => {
        setActiveGroupId(target.id);
        setActiveSectionId(target.sections[0]?.sectionId ?? null);
        if (openMobileDetail) {
          setMobileView('detail');
        }
        if (typeof window !== 'undefined') {
          try {
            const nextHash = `#group-${target.id}`;
            if (window.location.hash !== nextHash) {
              window.history.pushState(null, '', nextHash);
            }
          } catch {
            // ignore
          }
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
      });
    },
    [activeGroupId, visibleGroups, guardNavigation]
  );

  const handleSelectSection = useCallback(
    (groupId: SettingsGroupId, section: SettingsSectionRef) => {
      if (groupId === activeGroupId) {
        jumpToAnchor(groupId, section.anchorId, section.sectionId);
        return;
      }
      guardNavigation(() => {
        jumpToAnchor(groupId, section.anchorId, section.sectionId);
      });
    },
    [activeGroupId, guardNavigation, jumpToAnchor]
  );

  const handleSelectSearchResult = useCallback(
    (result: SettingsSearchResult) => {
      setSearchQuery('');
      if (result.group.id === activeGroupId) {
        jumpToAnchor(result.group.id, result.item.anchorId, result.item.sectionId);
        return;
      }
      guardNavigation(() => {
        jumpToAnchor(result.group.id, result.item.anchorId, result.item.sectionId);
      });
    },
    [activeGroupId, guardNavigation, jumpToAnchor]
  );

  const handleMobileBack = useCallback(() => {
    guardNavigation(() => setMobileView('list'));
  }, [guardNavigation]);

  const handleSync = useCallback(() => {
    refreshData();
    void refreshProfileAvatars();
  }, [refreshData, refreshProfileAvatars]);

  return (
    <>
      <SettingsShell
        groups={visibleGroups}
        activeGroupId={activeGroupId}
        activeSectionId={activeSectionId}
        highlightedAnchorId={highlightedAnchorId}
        mobileView={mobileView}
        onSelectGroup={handleSelectGroup}
        onSelectSection={handleSelectSection}
        onMobileBack={handleMobileBack}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        searchResults={searchResults}
        onSelectSearchResult={handleSelectSearchResult}
        totalSearchableCount={totalSearchableCount}
        isSyncing={isSyncing}
        onSync={handleSync}
        roleBadgeLabel={isOwner ? 'Owner' : 'Worker'}
      >
        {/* Group 1: Account & Profile (All users; owner sees Device Lock & Passcode) */}
        {activeGroupId === 'account' && (
          <ProfileSection
            passcodeReady={passcodeReady}
            onOpenChangePasscode={onOpenChangePasscode}
            onOpenDeleteAccount={() => setShowDeleteAccountModal(true)}
          />
        )}

        {/* Group 2: Security & Access (Owner only) */}
        {activeGroupId === 'security' && isOwner && (
          <SecuritySection onOpenWorkerManager={onOpenWorkerManager} />
        )}

        {/* Group 3: Business & Workspace (Owner only) */}
        {activeGroupId === 'business' && isOwner && (
          <>
            <BusinessSettingsSection />
            <ShopOnlineStoreSection />
            <TaxInvoiceSection />
            <div
              id="settings-notifications"
              data-settings-section="notifications"
              data-settings-label="Notifications"
              className="scroll-mt-36"
            >
              <NotificationPreferencesSection />
            </div>
          </>
        )}

        {/* Group 4: Preferences & Appearance (All users) */}
        {activeGroupId === 'preferences' && <PreferencesSection />}

        {/* Group 5: POS & Device Tools (All users; owner sees extra rows) */}
        {activeGroupId === 'pos-tools' && <PosToolsHapticsSection isOwner={isOwner} />}

        {/* Group 6: Data & Cloud Sync (Cloud Sync: All; Data & Photos: Owner) */}
        {activeGroupId === 'data-sync' && (
          <>
            <CloudSyncSection />
            {isOwner && (
              <DataPhotosSection
                onOpenPhotoDatabase={onOpenPhotoDatabase}
                onOpenCategoryPhotos={onOpenCategoryPhotos}
                onOpenBrandLogos={onOpenBrandLogos}
                onOpenImageHealth={onOpenImageHealth}
                onOpenBarcodeIntegrations={onOpenBarcodeIntegrations}
              />
            )}
          </>
        )}

        {/* Group 7: Help, Legal & About (About & Updates: Owner; Privacy & Terms: All) */}
        {activeGroupId === 'help-legal' && (
          <>
            {isOwner && (
              <AboutUpdatesSection
                onOpenAppDownload={onOpenAppDownload}
                onCheckAppUpdate={onCheckAppUpdate}
                isCheckingAppUpdate={isCheckingAppUpdate}
              />
            )}
            <PrivacyTermsSection />
            {!isOwner && (
              <p className="text-center text-[11px] text-slate-400 dark:text-[#7E968C] px-2 pt-1">
                Shop branding, worker accounts, and Master Security PIN are managed by your Shop Owner ({activeStore.name}).
              </p>
            )}
          </>
        )}
      </SettingsShell>

      <DeleteAccountModal
        isOpen={showDeleteAccountModal}
        onClose={() => setShowDeleteAccountModal(false)}
      />
    </>
  );
};

export const SettingsPage: React.FC<SettingsPageProps> = (props) => (
  <SettingsPageInner {...props} />
);
