import { useMemo } from 'react';
import {
  SETTINGS_GROUPS,
  SETTINGS_SEARCH_ITEMS,
  type SettingsGroupDefinition,
  type SettingsSearchItem,
} from '../settingsRegistry';
import type { SettingsAccess } from './useSettingsAccess';

export interface SettingsSearchResult {
  item: SettingsSearchItem;
  group: SettingsGroupDefinition;
  score: number;
}

const scoreItem = (item: SettingsSearchItem, query: string, tokens: string[]): number => {
  const title = item.title.toLowerCase();
  const desc = item.description.toLowerCase();
  const aliases = item.aliases.map((a) => a.toLowerCase());
  const keywords = item.keywords.map((k) => k.toLowerCase());
  const haystack = `${title} ${desc} ${aliases.join(' ')} ${keywords.join(' ')}`;

  // Every token must match somewhere in the item
  if (!tokens.every((tok) => haystack.includes(tok))) return 0;

  let score = 0;
  if (title === query) score += 120;
  else if (title.startsWith(query)) score += 90;
  else if (title.includes(query)) score += 65;

  if (aliases.some((a) => a === query)) score += 80;
  else if (aliases.some((a) => a.includes(query))) score += 50;

  if (keywords.some((k) => k === query)) score += 55;
  else if (keywords.some((k) => k.startsWith(query))) score += 35;

  for (const tok of tokens) {
    if (title.includes(tok)) score += 20;
    else if (aliases.some((a) => a.includes(tok))) score += 15;
    else if (keywords.some((k) => k.includes(tok))) score += 12;
    else if (desc.includes(tok)) score += 6;
  }

  return score;
};

/**
 * Role-filtered instant search across all Settings items, aliases & keywords.
 * Owner-only items never leak into worker search results.
 */
export const useSettingsSearch = (query: string, access: SettingsAccess) => {
  const groupMap = useMemo(() => {
    const map = new Map<string, SettingsGroupDefinition>();
    SETTINGS_GROUPS.forEach((g) => map.set(g.id, g));
    return map;
  }, []);

  const permittedItems = useMemo(() => {
    return SETTINGS_SEARCH_ITEMS.filter((item) => {
      if (item.ownerOnly && !access.isOwner) return false;
      if (item.strictOwnerRole && !access.isStrictOwnerRole) return false;
      return true;
    });
  }, [access.isOwner, access.isStrictOwnerRole]);

  const results = useMemo<SettingsSearchResult[]>(() => {
    const clean = query.trim().toLowerCase();
    if (!clean) return [];
    const tokens = clean.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];

    const ranked: SettingsSearchResult[] = [];
    for (const item of permittedItems) {
      const group = groupMap.get(item.groupId);
      if (!group) continue;
      const score = scoreItem(item, clean, tokens);
      if (score > 0) {
        ranked.push({ item, group, score });
      }
    }

    return ranked.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title));
  }, [query, permittedItems, groupMap]);

  return { results, totalSearchableCount: permittedItems.length };
};
