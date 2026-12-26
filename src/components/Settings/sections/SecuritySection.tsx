import React, { useEffect, useState } from 'react';
import {
  Lock,
  Fingerprint,
  KeyRound,
  Users,
  Activity,
  Trash2,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useStore } from '../../../context/StoreContext';
import { isBiometricSupported } from '../../../lib/biometricAuth';
import { getCurrentDeviceLabel, type MasterUnlockMethod } from '../../../lib/security';
import {
  isAuditStreamEnabledSync,
  setAuditStreamEnabled,
  subscribeToAuditStreamSetting,
} from '../../../lib/auditStreamConfig';
import { SettingSection, SettingRow, ToggleSwitch } from '../SettingsPrimitives';

interface SecuritySectionProps {
  passcodeReady: boolean;
  onOpenChangePasscode: () => void;
  onOpenWorkerManager?: () => void;
}

export const SecuritySection: React.FC<SecuritySectionProps> = ({
  passcodeReady,
  onOpenChangePasscode,
  onOpenWorkerManager,
}) => {
  const {
    role,
    masterLockEnabled,
    setMasterLockEnabled,
    unlockMethod,
    setUnlockMethod,
  } = useAuth();
  const { adminActivities, clearAdminActivities } = useStore();

  const [biometricSupported, setBiometricSupported] = useState(false);
  const [confirmClearAudit, setConfirmClearAudit] = useState(false);
  const [isClearingAudit, setIsClearingAudit] = useState(false);
  const [auditClearFeedback, setAuditClearFeedback] = useState<string | null>(null);
  const [isAuditStreamEnabled, setIsAuditStreamEnabledState] = useState<boolean>(() =>
    isAuditStreamEnabledSync()
  );

  useEffect(() => {
    const unsubAudit = subscribeToAuditStreamSetting(setIsAuditStreamEnabledState);
    isBiometricSupported().then(setBiometricSupported).catch(() => setBiometricSupported(false));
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

  return (
    <SettingSection title="SECURITY" anchorId="settings-security" indexLabel="Security">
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
  );
};
