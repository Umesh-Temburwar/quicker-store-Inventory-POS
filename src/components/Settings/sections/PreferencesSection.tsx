import React from 'react';
import { Globe, LifeBuoy, Loader2 } from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { useTheme, BRAND_THEMES } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { LOCALE_REGISTRY, type SupportedLocaleCode } from '../../../i18n/localeRegistry';
import { SettingSection, SettingRow } from '../SettingsPrimitives';
import { SettingsScopeBadge } from '../components/SettingsScopeBadge';

export const PreferencesSection: React.FC = () => {
  const { setActiveView } = useStore();
  const { brandTheme, setBrandTheme, themeMeta } = useTheme();
  const { locale, setLocale, isLoadingLocale, ti } = useLanguage();

  const handleSelectLocale = (code: SupportedLocaleCode) => {
    void setLocale(code);
  };

  return (
    <SettingSection title="PREFERENCES" anchorId="settings-preferences" indexLabel="Preferences">
      <div className="p-4 bg-white dark:bg-[#131F1B] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-[#E7F0EC]">
              {ti('settings.themeTitle')}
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

      {/* Phase 8 Multilingual Selector (Instant Switch, Lazy Dictionaries, Honest Beta Labels) */}
      <div className="p-4 bg-white dark:bg-[#131F1B] space-y-3">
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
                  {ti('settings.languageTitle')}
                </span>
                {isLoadingLocale && <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />}
              </div>
              <p className="text-xs text-slate-500 dark:text-[#8FA69C] mt-0.5 leading-relaxed">
                {ti('settings.languageNote')} Regional packs are marked Beta (untranslated keys automatically fall back to English; awaiting native-speaker review).
              </p>
            </div>
          </div>
          <SettingsScopeBadge scope="account" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {LOCALE_REGISTRY.map((item) => {
            const isSelected = locale === item.code;
            const isBeta = item.code !== 'en';
            return (
              <button
                key={item.code}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleSelectLocale(item.code)}
                className={`min-h-[52px] px-2.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                  isSelected
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/50 text-slate-900 dark:text-white'
                    : 'border-slate-200 dark:border-[#24352F] bg-slate-50/60 dark:bg-[#0F1A17] text-slate-700 dark:text-[#B3C8BF] hover:border-emerald-400/60'
                }`}
              >
                <div className="text-xs font-bold truncate">{item.nativeName}</div>
                <div className="flex items-center justify-between gap-1 mt-0.5">
                  <span className="text-[10px] opacity-75 truncate">{item.englishName}</span>
                  <span
                    className={`text-[9px] font-bold px-1 rounded ${
                      isBeta
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    }`}
                  >
                    {isBeta ? 'Beta' : 'Full'}
                  </span>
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
