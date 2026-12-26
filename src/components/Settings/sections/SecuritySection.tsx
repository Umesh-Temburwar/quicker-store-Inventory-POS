import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Loader2,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useStore } from '../../../context/StoreContext';
import {
  isAuditStreamEnabledSync,
  setAuditStreamEnabled,
  subscribeToAuditStreamSetting,
} from '../../../lib/auditStreamConfig';
import { SettingSection, SettingRow, ToggleSwitch } from '../SettingsPrimitives';
import { SettingsScopeBadge } from '../components/SettingsScopeBadge';

interface SecuritySectionProps {
  onOpenWorkerManager?: () => void;
}

export const SecuritySection: React.FC<SecuritySectionProps> = ({
  onOpenWorkerManager,
}) => {
  const { role } = useAuth();
  const { adminActivities, clearAdminActivities } = useStore();

  const [confirmClearAudit, setConfirmClearAudit] = useState(false);
  const [isClearingAudit, setIsClearingAudit] = useState(false);
  const [auditClearFeedback, setAuditClearFeedback] = useState<string | null>(null);
  const [isAuditStreamEnabled, setIsAuditStreamEnabledState] = useState<boolean>(() =>
    isAuditStreamEnabledSync()
  );

  useEffect(() => {
    const unsubAudit = subscribeToAuditStreamSetting(setIsAuditStreamEnabledState);
    return () => {
      unsubAudit();
    };
  }, []);

  const handleToggleAuditStream = () => {
    if (role !== 'Owner') return;
    const nextVal = !isAuditStreamEnabled;
    setAuditStreamEnabled(nextVal);
    setIsAuditStreamEnabledState(nextVal);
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

  const jumpToDeviceLock = () => {
    try {
      window.history.pushState(null, '', '#settings-device-lock');
    } catch {
      // ignore
    }
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };

  return (
    <SettingSection title="TEAM & SECURITY" anchorId="settings-security" indexLabel="Security">
      {/* Pointer to relocated Device Lock & Master Passcode (no duplicate toggle here) */}
      <SettingRow
        icon={<ShieldCheck className="w-5 h-5" />}
        tone="teal"
        title="Device Lock & Master Passcode"
        subtitle="Managed in Account & Profile (per-device lock & PIN)"
        rightContent={
          <span className="inline-flex items-center gap-1 text-xs font-bold" style={{ color: 'var(--brand-primary)' }}>
            Open <ArrowRight className="w-3.5 h-3.5" />
          </span>
        }
        onClick={jumpToDeviceLock}
      />

      {onOpenWorkerManager && role === 'Owner' && (
        <SettingRow
          icon={<Users className="w-5 h-5" />}
          tone="emerald"
          title="Workers, IDs & Passwords"
          subtitle="Create Worker IDs, customize usernames, passwords & store permissions"
          rightContent={<SettingsScopeBadge scope="whole_store" />}
          onClick={onOpenWorkerManager}
          showChevron
        />
      )}

      <SettingRow
        icon={<Activity className="w-5 h-5" />}
        tone="amber"
        title="Live Audit Stream"
        subtitle={isAuditStreamEnabled ? 'Active (ON) — browser preference only' : 'Paused (OFF) — browser preference only'}
        onClick={role === 'Owner' ? handleToggleAuditStream : undefined}
        disabled={role !== 'Owner'}
        rightContent={
          <div className="flex items-center gap-2">
            <SettingsScopeBadge scope="this_device" className="hidden sm:inline-flex" />
            <ToggleSwitch
              checked={isAuditStreamEnabled}
              onChange={handleToggleAuditStream}
              disabled={role !== 'Owner'}
              ariaLabel="Live Audit Stream"
            />
          </div>
        }
      />

      {role === 'Owner' && (
        <div className="px-4 py-3.5 bg-white dark:bg-[#131F1B] space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-red-50 dark:bg-rose-950/50 text-red-600 dark:text-rose-400">
                <Trash2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="text-[14px] font-semibold text-slate-900 dark:text-[#E7F0EC] leading-snug">
                    Delete Live Audit Stream Data
                  </div>
                  <SettingsScopeBadge scope="whole_store" />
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
  );
};
