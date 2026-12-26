import React, { useState } from 'react';
import { ScanLine, Vibrate } from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { useLocalStorage } from '../../../hooks/useLocalStorage';
import { isMobileDevice, requestMotionPermission } from '../../../hooks/useShakeDetector';
import { getHapticSettings, saveHapticSettings, triggerHaptic, HapticMode } from '../../../services/hapticService';
import { SettingSection, SettingRow, ToggleSwitch } from '../SettingsPrimitives';
import { SettingsScopeBadge } from '../components/SettingsScopeBadge';

interface PosToolsHapticsSectionProps {
  isOwner: boolean;
}

export const PosToolsHapticsSection: React.FC<PosToolsHapticsSectionProps> = ({ isOwner }) => {
  const { triggerGlobalBillingScanner } = useStore();
  const [shakeToScanEnabled, setShakeToScanEnabled] = useLocalStorage<boolean>('ydo_shake_to_scan_enabled', true);
  const [hapticConfig, setHapticConfig] = useState(getHapticSettings);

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
    <SettingSection title="POS TOOLS & HAPTICS" anchorId="settings-pos-tools" indexLabel="POS Tools & Haptics">
      <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-white dark:bg-[#131F1B]">
        <span className="text-xs font-medium text-slate-500 dark:text-[#8FA69C]">
          Scanner motion &amp; vibration preferences for this device
        </span>
        <SettingsScopeBadge scope="this_device" />
      </div>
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
  );
};
