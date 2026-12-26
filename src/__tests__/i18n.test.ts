import { describe, it, expect } from 'vitest';
import { LOCALE_REGISTRY } from '../i18n/localeRegistry';
import { EN_DICTIONARY } from '../i18n/dictionaries/en';
import { HI_DICTIONARY } from '../i18n/dictionaries/hi';
import { MR_DICTIONARY } from '../i18n/dictionaries/mr';
import { REGIONAL_STARTER_DICTIONARIES } from '../i18n/dictionaries/regional';
import { computeCoverage, translateFromDictionary } from '../i18n/loader';

describe('Phase 8 — Multilingual i18n Integrity', () => {
  it('registers all 10 required languages with English active', () => {
    const codes = LOCALE_REGISTRY.map((l) => l.code);
    expect(codes).toEqual(['en', 'hi', 'mr', 'gu', 'ta', 'te', 'kn', 'bn', 'pa', 'ml']);
    expect(LOCALE_REGISTRY.find((l) => l.code === 'en')?.status).toBe('active');
  });

  it('has 100% English reference coverage with no empty strings', () => {
    const cov = computeCoverage(EN_DICTIONARY);
    expect(cov.percent).toBe(100);
    expect(cov.missingKeys).toEqual([]);
  });

  it('falls back cleanly to English and supports interpolation (never emits raw keys)', () => {
    expect(translateFromDictionary(HI_DICTIONARY, 'common.save')).toBe('सहेजें');
    expect(translateFromDictionary(MR_DICTIONARY, 'common.save')).toBe('जतन करा');
    expect(translateFromDictionary(HI_DICTIONARY, 'legal.dataDeletion')).toBe(
      EN_DICTIONARY['legal.dataDeletion']
    );
    expect(translateFromDictionary({}, 'nonexistent.key', undefined, 'Safe Fallback')).toBe(
      'Safe Fallback'
    );
    expect(translateFromDictionary({ greet: 'Hello {name}' }, 'greet', { name: 'Umesh' })).toBe(
      'Hello Umesh'
    );
  });

  it('reports honest partial coverage for Hindi, Marathi & regional starter packs', () => {
    expect(computeCoverage(HI_DICTIONARY).percent).toBeGreaterThan(50);
    expect(computeCoverage(HI_DICTIONARY).percent).toBeLessThan(100);
    expect(computeCoverage(MR_DICTIONARY).percent).toBeGreaterThan(50);
    expect(Object.keys(REGIONAL_STARTER_DICTIONARIES).sort()).toEqual([
      'bn', 'gu', 'kn', 'ml', 'pa', 'ta', 'te',
    ]);
  });
});
