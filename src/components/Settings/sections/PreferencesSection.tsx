import React from 'react';
import { Globe, LifeBuoy } from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { useTheme, BRAND_THEMES } from '../../../context/ThemeContext';
import { getActiveLocale, getPlannedLocales } from '../../../i18n/localeRegistry';
import { SettingSection, SettingRow } from '../SettingsPrimitives';
import { SettingsScopeBadge } from '../components/SettingsScopeBadge';

export const PreferencesSection: React.FC = () => {
  const { setActiveView } = useStore();
  const { brandTheme, setBrandTheme, themeMeta } = useTheme();
  const activeLocale = getActiveLocale();
  const plannedLocales = getPlannedLocales();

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
          <div className="flex items-center gap-2 shrink-0">
            <SettingsScopeBadge scope="this_device" />
            <span
              className="w-4 h-4 rounded-full border border-black/15 dark:border-white/25 shrink-0"
              style={{ backgroundColor: themeMeta.primary }}
            />
          </div>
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

      {/* Multilingual Architecture Scaffold (Option C — honest status, no fake toggles) */}
      <div className="p-4 bg-white dark:bg-[#131F1B] space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl shrink-0 flex items-center justify-center bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-400"
              aria-hidden="true"
            >
              <Globe className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[15px] font-semibold text-slate-900 dark:text-[#E7F0EC]">
                  App Language
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/50">
                  {activeLocale.englishName} (Active)
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-[#8FA69C] mt-0.5 leading-relaxed">
                Full multilingual support is planned for a future update. Only English is active across the ERP right now.
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 pl-[52px]">
          {plannedLocales.slice(0, 6).map((locale) => (
            <span
              key={locale.code}
              className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium border border-slate-200 dark:border-[#24352F] text-slate-500 dark:text-[#8FA69C] bg-slate-50/70 dark:bg-[#0F1A17]"
              title={`${locale.englishName} (${locale.region}) — planned`}
            >
              {locale.nativeName}
            </span>
          ))}
          {plannedLocales.length > 6 && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium text-slate-400 dark:text-[#6B847A]">
              +{plannedLocales.length - 6} more planned
            </span>
          )}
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
