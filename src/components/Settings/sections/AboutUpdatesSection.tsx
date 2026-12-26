import React, { useState } from 'react';
import { RefreshCw, Download } from 'lucide-react';
import { CURRENT_APP_VERSION, CURRENT_BUILD_NUMBER } from '../../../config/appVersion';
import { PLATFORM_BRANDING } from '../../../config/branding';
import { useActiveStoreProfile } from '../../../services/storeProfileService';
import { QuickerStoreLogo } from '../../Common/QuickerStoreLogo';
import { SettingSection, SettingRow } from '../SettingsPrimitives';
import { SettingsScopeBadge } from '../components/SettingsScopeBadge';

interface AboutUpdatesSectionProps {
  onOpenAppDownload: () => void;
  onCheckAppUpdate?: () => Promise<any>;
  isCheckingAppUpdate?: boolean;
}

export const AboutUpdatesSection: React.FC<AboutUpdatesSectionProps> = ({
  onOpenAppDownload,
  onCheckAppUpdate,
  isCheckingAppUpdate = false,
}) => {
  const activeStore = useActiveStoreProfile();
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

  return (
    <SettingSection title="ABOUT, UPDATES & ACTIVE STORE" anchorId="settings-about" indexLabel="About & Updates">
      <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-white dark:bg-[#131F1B]">
        <span className="text-xs font-medium text-slate-500 dark:text-[#8FA69C]">
          App build updates (this device) &amp; active store summary
        </span>
        <SettingsScopeBadge scope="this_device" />
      </div>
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
  );
};
