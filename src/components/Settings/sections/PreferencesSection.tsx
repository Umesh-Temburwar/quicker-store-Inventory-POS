import React from 'react';
import { LifeBuoy } from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { useTheme, BRAND_THEMES } from '../../../context/ThemeContext';
import { SettingSection, SettingRow } from '../SettingsPrimitives';

export const PreferencesSection: React.FC = () => {
  const { setActiveView } = useStore();
  const { brandTheme, setBrandTheme, themeMeta } = useTheme();

  return (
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
  );
};
