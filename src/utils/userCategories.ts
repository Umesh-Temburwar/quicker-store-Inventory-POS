import { useMemo } from 'react';
import { getBusinessTypeByCode, PRODUCT_CATEGORIES } from '../config/businessCatalog';
import { useStore } from '../context/StoreContext';
import { useWorkspace } from '../context/WorkspaceContext';
import type { Product } from '../types';
import type { WorkspaceCategory } from '../types/workspace';

export interface ResolvedCategoryOption {
  id: string;
  label: string;
  isCustom?: boolean;
  source: 'workspace' | 'inventory' | 'business_type' | 'default';
}

export const LEGACY_DEFAULT_CATEGORIES: readonly string[] = [
  'Milk',
  'Paneer & Butter',
  'Curd & Chaas',
  'Ghee',
  'Sweets/Mithai',
  'Bakery & Extras',
];

/**
 * Resolves the exact product categories for a specific user/business workspace:
 *   1. Active (unarchived) categories saved in `business_categories` for THIS business.
 *   2. Any distinct category already present on `products` in THIS active shop
 *      (so existing products never disappear from filters or edit dropdowns).
 *   3. ONLY when both (1) and (2) are empty: suggested categories for the business type,
 *      falling back to legacy defaults only if the business has no configured categories.
 */
export function resolveUserCategories(input: {
  workspaceCategories?: WorkspaceCategory[] | null;
  products?: Array<Pick<Product, 'category'>> | null;
  businessTypeCode?: string | null;
}): ResolvedCategoryOption[] {
  const seen = new Set<string>();
  const resolved: ResolvedCategoryOption[] = [];

  const addUnique = (
    rawName: string | null | undefined,
    source: ResolvedCategoryOption['source'],
    isCustom?: boolean
  ) => {
    const clean = (rawName || '').trim();
    if (!clean) return;
    const norm = clean.toLowerCase();
    if (seen.has(norm)) return;
    seen.add(norm);
    resolved.push({ id: clean, label: clean, isCustom, source });
  };

  // 1. User/business configured categories (user-to-user & business-to-business scoped)
  for (const cat of input.workspaceCategories || []) {
    if (cat.is_archived) continue;
    addUnique(cat.name, 'workspace', cat.is_custom);
  }

  // 2. Categories already attached to this shop's existing inventory items
  for (const prod of input.products || []) {
    addUnique(prod.category, 'inventory');
  }

  // 3. Fallback ONLY when this user/business has 0 configured categories and 0 product categories
  if (resolved.length === 0) {
    const bizType = getBusinessTypeByCode(input.businessTypeCode);
    if (bizType && bizType.code !== 'dairy_shop' && bizType.suggestedCategories.length > 0) {
      for (const catKey of bizType.suggestedCategories) {
        const def = PRODUCT_CATEGORIES.find((c) => c.key === catKey);
        if (def) addUnique(def.name, 'business_type');
      }
    }
  }

  if (resolved.length === 0) {
    for (const defName of LEGACY_DEFAULT_CATEGORIES) {
      addUnique(defName, 'default');
    }
  }

  return resolved;
}

/**
 * Picks a safe default category when adding a new product.
 */
export function resolveDefaultCategory(
  categories: ResolvedCategoryOption[],
  preferred?: string | null
): string {
  const prefClean = (preferred || '').trim();
  if (prefClean) {
    const matched = categories.find((c) => c.id.toLowerCase() === prefClean.toLowerCase());
    if (matched) return matched.id;
  }
  return categories[0]?.id || LEGACY_DEFAULT_CATEGORIES[0];
}

/**
 * React hook returning the active workspace's user-configured categories.
 * Updates automatically across user switches, workspace switches, and Settings edits.
 */
export function useUserCategories() {
  const { activeWorkspace } = useWorkspace();
  const { products } = useStore();

  const categories = useMemo(
    () =>
      resolveUserCategories({
        workspaceCategories: activeWorkspace?.categories,
        products,
        businessTypeCode: activeWorkspace?.business_type_code,
      }),
    [activeWorkspace?.store_id, activeWorkspace?.categories, activeWorkspace?.business_type_code, products]
  );

  const defaultCategory = useMemo(() => resolveDefaultCategory(categories), [categories]);

  const ensureCategoryIncluded = (currentCategory?: string | null): ResolvedCategoryOption[] => {
    const clean = (currentCategory || '').trim();
    if (!clean) return categories;
    if (categories.some((c) => c.id.toLowerCase() === clean.toLowerCase())) {
      return categories;
    }
    return [{ id: clean, label: clean, source: 'inventory' }, ...categories];
  };

  return {
    categories,
    defaultCategory,
    ensureCategoryIncluded,
    hasConfiguredWorkspaceCategories: Boolean(
      activeWorkspace?.categories?.some((c) => !c.is_archived)
    ),
  };
}
