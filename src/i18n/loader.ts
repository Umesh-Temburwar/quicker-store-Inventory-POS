/**
 * Lazy-loading i18n dictionary loader with English fallback, interpolation,
 * and honest real coverage calculation (never displays raw translation keys).
 */
import type { SupportedLocaleCode } from './localeRegistry';
import { EN_DICTIONARY } from './dictionaries/en';

const CACHE = new Map<SupportedLocaleCode, Record<string, string>>([['en', EN_DICTIONARY]]);

export const loadLocaleDictionary = async (
  code: SupportedLocaleCode
): Promise<Record<string, string>> => {
  const cached = CACHE.get(code);
  if (cached) return cached;

  let dict: Record<string, string> = {};
  if (code === 'hi') {
    const mod = await import('./dictionaries/hi');
    dict = mod.HI_DICTIONARY;
  } else if (code === 'mr') {
    const mod = await import('./dictionaries/mr');
    dict = mod.MR_DICTIONARY;
  } else {
    const mod = await import('./dictionaries/regional');
    dict = mod.REGIONAL_STARTER_DICTIONARIES[code] || {};
  }

  CACHE.set(code, dict);
  return dict;
};

export const translateFromDictionary = (
  dict: Record<string, string>,
  key: string,
  vars?: Record<string, string | number>,
  fallback?: string
): string => {
  const raw = dict[key] ?? EN_DICTIONARY[key] ?? fallback ?? '';
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_m, k) => (k in vars ? String(vars[k]) : `{${k}}`));
};

export const computeCoverage = (
  dict: Record<string, string>
): { translated: number; total: number; percent: number; missingKeys: string[] } => {
  const enKeys = Object.keys(EN_DICTIONARY);
  const missingKeys = enKeys.filter((k) => !dict[k] || !dict[k].trim());
  const translated = enKeys.length - missingKeys.length;
  const percent = enKeys.length === 0 ? 100 : Math.round((translated / enKeys.length) * 100);
  return { translated, total: enKeys.length, percent, missingKeys };
};
