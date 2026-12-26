/**
 * Scalable Multilingual Locale Registry (Architecture Scaffold — Option C)
 *
 * Only English ('en') is currently active across the full ERP application.
 * Additional Indian regional languages are registered with status: 'planned'
 * so future i18n namespaces can plug in cleanly without changing Settings UI
 * contracts or misrepresenting unsupported languages as functional.
 */

export type SupportedLocaleCode =
  | 'en'
  | 'hi'
  | 'mr'
  | 'gu'
  | 'ta'
  | 'te'
  | 'kn'
  | 'bn'
  | 'pa'
  | 'ml';

export type LocaleStatus = 'active' | 'planned';

export interface LocaleDefinition {
  code: SupportedLocaleCode;
  englishName: string;
  nativeName: string;
  script: string;
  direction: 'ltr' | 'rtl';
  region: string;
  status: LocaleStatus;
  /** Translation coverage estimate (0–100) for future rollout gating. */
  completenessPercent: number;
}

export const ACTIVE_LOCALE_CODE: SupportedLocaleCode = 'en';

export const LOCALE_REGISTRY: readonly LocaleDefinition[] = [
  {
    code: 'en',
    englishName: 'English',
    nativeName: 'English',
    script: 'Latin',
    direction: 'ltr',
    region: 'India / Global',
    status: 'active',
    completenessPercent: 100,
  },
  {
    code: 'hi',
    englishName: 'Hindi',
    nativeName: 'हिन्दी',
    script: 'Devanagari',
    direction: 'ltr',
    region: 'India',
    status: 'planned',
    completenessPercent: 0,
  },
  {
    code: 'mr',
    englishName: 'Marathi',
    nativeName: 'मराठी',
    script: 'Devanagari',
    direction: 'ltr',
    region: 'Maharashtra',
    status: 'planned',
    completenessPercent: 0,
  },
  {
    code: 'gu',
    englishName: 'Gujarati',
    nativeName: 'ગુજરાતી',
    script: 'Gujarati',
    direction: 'ltr',
    region: 'Gujarat',
    status: 'planned',
    completenessPercent: 0,
  },
  {
    code: 'ta',
    englishName: 'Tamil',
    nativeName: 'தமிழ்',
    script: 'Tamil',
    direction: 'ltr',
    region: 'Tamil Nadu',
    status: 'planned',
    completenessPercent: 0,
  },
  {
    code: 'te',
    englishName: 'Telugu',
    nativeName: 'తెలుగు',
    script: 'Telugu',
    direction: 'ltr',
    region: 'Andhra Pradesh / Telangana',
    status: 'planned',
    completenessPercent: 0,
  },
  {
    code: 'kn',
    englishName: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    script: 'Kannada',
    direction: 'ltr',
    region: 'Karnataka',
    status: 'planned',
    completenessPercent: 0,
  },
  {
    code: 'bn',
    englishName: 'Bengali',
    nativeName: 'বাংলা',
    script: 'Bengali',
    direction: 'ltr',
    region: 'West Bengal',
    status: 'planned',
    completenessPercent: 0,
  },
  {
    code: 'pa',
    englishName: 'Punjabi',
    nativeName: 'ਪੰਜਾਬੀ',
    script: 'Gurmukhi',
    direction: 'ltr',
    region: 'Punjab',
    status: 'planned',
    completenessPercent: 0,
  },
  {
    code: 'ml',
    englishName: 'Malayalam',
    nativeName: 'മലയാളം',
    script: 'Malayalam',
    direction: 'ltr',
    region: 'Kerala',
    status: 'planned',
    completenessPercent: 0,
  },
] as const;

export const getActiveLocale = (): LocaleDefinition =>
  LOCALE_REGISTRY.find((l) => l.code === ACTIVE_LOCALE_CODE) || LOCALE_REGISTRY[0];

export const getActiveLocales = (): readonly LocaleDefinition[] =>
  LOCALE_REGISTRY.filter((l) => l.status === 'active');

export const getPlannedLocales = (): readonly LocaleDefinition[] =>
  LOCALE_REGISTRY.filter((l) => l.status === 'planned');

/** Future namespace loader contract for lazy-loaded regional bundles. */
export interface TranslationNamespaceLoader {
  namespace: string;
  locale: SupportedLocaleCode;
  load: () => Promise<Record<string, string>>;
}
