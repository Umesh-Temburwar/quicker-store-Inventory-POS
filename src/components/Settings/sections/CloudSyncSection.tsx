import React from 'react';
import { Wifi, WifiOff, Loader2, CloudUpload } from 'lucide-react';
import { useNetworkSync } from '../../../hooks/useNetworkSync';
import { SettingSection } from '../SettingsPrimitives';
import { SettingsScopeBadge } from '../components/SettingsScopeBadge';

export const CloudSyncSection: React.FC = () => {
  const { isOnline, pendingCount, isSyncing: isOfflineSyncing, syncNow: syncOfflineNow } = useNetworkSync();

  return (
    <SettingSection title="OFFLINE & CLOUD SYNC" anchorId="settings-sync" indexLabel="Cloud Sync">
      <div className="p-4 bg-white dark:bg-[#131F1B] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-500 dark:text-[#8FA69C]">
            Offline action queue &amp; connectivity for this browser
          </span>
          <SettingsScopeBadge scope="this_device" />
        </div>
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
  );
};
