import { describe, expect, it } from 'vitest';
import {
  LEGACY_DEFAULT_CATEGORIES,
  resolveDefaultCategory,
  resolveUserCategories,
} from '../utils/userCategories';
import { ProductSchema } from '../lib/validations';

describe('Per-User / Per-Workspace Dynamic Categories', () => {
  it('shows strictly the categories configured by User A instead of hardcoded dairy defaults', () => {
    const userACategories = resolveUserCategories({
      workspaceCategories: [
        { id: 'c1', category_key: 'grocery_staples', name: 'Grocery and Staples', is_custom: false, is_archived: false },
        { id: 'c2', category_key: 'beverages', name: 'Beverages', is_custom: false, is_archived: false },
        { id: 'c3', category_key: 'custom_cold', name: 'Cold Drinks', is_custom: true, is_archived: false },
      ],
      products: [],
      businessTypeCode: 'grocery_store',
    });

    expect(userACategories.map((c) => c.label)).toEqual([
      'Grocery and Staples',
      'Beverages',
      'Cold Drinks',
    ]);
    // Hardcoded dairy categories MUST NOT sneak in when user configured their own!
    expect(userACategories.some((c) => c.id === 'Paneer & Butter')).toBe(false);
    expect(userACategories.some((c) => c.id === 'Curd & Chaas')).toBe(false);
  });

  it('isolates User A vs User B categories completely', () => {
    const userA = resolveUserCategories({
      workspaceCategories: [
        { id: 'a1', category_key: 'dairy', name: 'Milk & Paneer', is_custom: true, is_archived: false },
      ],
      products: [],
    });
    const userB = resolveUserCategories({
      workspaceCategories: [
        { id: 'b1', category_key: 'snacks_namkeen', name: 'Snacks and Namkeen', is_custom: false, is_archived: false },
        { id: 'b2', category_key: 'frozen_food', name: 'Ice Cream & Frozen', is_custom: true, is_archived: false },
      ],
      products: [],
    });

    expect(userA.map((c) => c.id)).toEqual(['Milk & Paneer']);
    expect(userB.map((c) => c.id)).toEqual(['Snacks and Namkeen', 'Ice Cream & Frozen']);
  });

  it('excludes archived categories while preserving categories used by existing shop products', () => {
    const cats = resolveUserCategories({
      workspaceCategories: [
        { id: '1', category_key: 'beverages', name: 'Beverages', is_custom: false, is_archived: false },
        { id: '2', category_key: 'old_cat', name: 'Old Seasonal', is_custom: true, is_archived: true },
      ],
      products: [{ category: 'Packaged Food' }, { category: 'Beverages' }],
    });

    expect(cats.map((c) => c.id)).toEqual(['Beverages', 'Packaged Food']);
    expect(cats.some((c) => c.id === 'Old Seasonal')).toBe(false);
  });

  it('falls back to business_type_code suggested categories before legacy dairy defaults', () => {
    const bevCats = resolveUserCategories({
      workspaceCategories: [],
      products: [],
      businessTypeCode: 'beverages_store',
    });
    expect(bevCats.map((c) => c.id)).toEqual([
      'Beverages',
      'Packaged and Ready-to-Eat Food',
      'Frozen Food and Ice Cream',
    ]);

    const legacyDefault = resolveUserCategories({
      workspaceCategories: [],
      products: [],
      businessTypeCode: null,
    });
    expect(legacyDefault.map((c) => c.id)).toEqual([...LEGACY_DEFAULT_CATEGORIES]);
  });

  it('picks first user category as default and validates custom category names in ProductSchema', () => {
    const cats = resolveUserCategories({
      workspaceCategories: [
        { id: 'c1', category_key: 'cold_drinks', name: 'Cold Drinks', is_custom: true, is_archived: false },
      ],
    });
    expect(resolveDefaultCategory(cats)).toBe('Cold Drinks');

    const parsed = ProductSchema.safeParse({
      name: 'Coca Cola 750ml',
      category: 'Cold Drinks',
      unit: 'Piece',
      purchase_price: 32,
      selling_price: 40,
      stock_quantity: 24,
      min_stock_alert: 5,
    });
    expect(parsed.success).toBe(true);
  });
});
