import type {
  ActivationConsentInput,
  BillingPreferencesInput,
  BusinessSupportLevel,
  OnboardingPayload,
  OperatingModel,
  OwnerInfoInput,
  OwnershipType,
  RegionalSettingsInput,
} from '../types/workspace';

export interface BusinessTypeDefinition {
  code: string;
  name: string;
  groupKey:
    | 'retail_grocery'
    | 'retail_fmcg'
    | 'retail_specialty'
    | 'retail_online'
    | 'other';
  groupLabel: string;
  supportLevel: BusinessSupportLevel;
  supportNote?: string;
  suggestedCategories: string[];
  suggestedInventoryModules?: string[];
  suggestedBusinessModules?: string[];
}

export interface ProductCategoryDefinition {
  key: string;
  name: string;
  group: string;
  subcategories?: string[];
  suggestedModules?: string[];
}

export interface ModuleDefinition {
  key: string;
  label: string;
  description: string;
  implemented: boolean;
  defaultEnabled?: boolean;
}

export const OWNERSHIP_TYPES: Array<{ value: OwnershipType; label: string }> = [
  { value: 'individual', label: 'Individual' },
  { value: 'sole_proprietorship', label: 'Sole Proprietorship' },
  { value: 'partnership', label: 'Partnership' },
  { value: 'llp', label: 'LLP' },
  { value: 'private_limited', label: 'Private Limited' },
  { value: 'other', label: 'Other' },
];

export const OPERATING_MODELS: Array<{ value: OperatingModel; label: string }> = [
  { value: 'retail', label: 'Retail' },
  { value: 'wholesale', label: 'Wholesale' },
  { value: 'retail_and_wholesale', label: 'Retail and Wholesale' },
  { value: 'service_business', label: 'Service Business' },
  { value: 'distribution', label: 'Distribution' },
  { value: 'manufacturing', label: 'Manufacturing' },
  { value: 'online_business', label: 'Online Business' },
  { value: 'offline_business', label: 'Offline Business' },
  { value: 'online_and_offline', label: 'Online and Offline' },
];

export const BUSINESS_TYPE_GROUPS: Array<{ key: BusinessTypeDefinition['groupKey']; label: string }> = [
  { key: 'retail_grocery', label: 'Grocery and Daily Needs' },
  { key: 'retail_fmcg', label: 'FMCG and Beverages' },
  { key: 'retail_specialty', label: 'Specialty Retail' },
  { key: 'retail_online', label: 'Online and Dark Store' },
  { key: 'other', label: 'Other Retail' },
];

// QUIKER RETAIL V1 — manufacturer-barcoded Grocery / Dairy / Supermarket /
// Packaged Food / FMCG retail presets only. Non-V1 industries (electronics,
// clothing, jewellery, pharmacy, restaurant, auto, etc.) are intentionally kept
// out of V1 and reserved for future modules.
export const BUSINESS_TYPES: BusinessTypeDefinition[] = [
  // GROCERY AND DAILY NEEDS
  { code: 'grocery_store', name: 'Grocery Store', groupKey: 'retail_grocery', groupLabel: 'Grocery and Daily Needs', supportLevel: 'full', suggestedCategories: ['grocery_staples', 'dairy', 'snacks_namkeen', 'packaged_food', 'beverages', 'personal_care', 'home_care'], suggestedInventoryModules: ['batch_tracking', 'expiry_tracking'] },
  { code: 'kirana_store', name: 'Kirana Store', groupKey: 'retail_grocery', groupLabel: 'Grocery and Daily Needs', supportLevel: 'full', suggestedCategories: ['grocery_staples', 'dairy', 'snacks_namkeen', 'packaged_food', 'beverages', 'home_care'], suggestedInventoryModules: ['batch_tracking', 'expiry_tracking', 'low_stock_alerts'] },
  { code: 'dairy_shop', name: 'Dairy Shop', groupKey: 'retail_grocery', groupLabel: 'Grocery and Daily Needs', supportLevel: 'full', suggestedCategories: ['dairy', 'frozen_food', 'beverages', 'snacks_namkeen', 'packaged_food'], suggestedInventoryModules: ['batch_tracking', 'expiry_tracking', 'fefo', 'volume_based_inventory'] },
  { code: 'supermarket', name: 'Supermarket', groupKey: 'retail_grocery', groupLabel: 'Grocery and Daily Needs', supportLevel: 'full', suggestedCategories: ['grocery_staples', 'dairy', 'snacks_namkeen', 'packaged_food', 'confectionery', 'beverages', 'frozen_food', 'personal_care', 'home_care', 'baby_care', 'retail_essentials'], suggestedInventoryModules: ['barcode_scanner', 'batch_tracking', 'expiry_tracking'] },
  { code: 'hypermarket', name: 'Hypermarket', groupKey: 'retail_grocery', groupLabel: 'Grocery and Daily Needs', supportLevel: 'full', suggestedCategories: ['grocery_staples', 'dairy', 'snacks_namkeen', 'packaged_food', 'confectionery', 'beverages', 'frozen_food', 'personal_care', 'home_care', 'baby_care', 'retail_essentials'], suggestedInventoryModules: ['barcode_scanner', 'batch_tracking', 'expiry_tracking'] },
  { code: 'general_store', name: 'General Store', groupKey: 'retail_grocery', groupLabel: 'Grocery and Daily Needs', supportLevel: 'full', suggestedCategories: ['grocery_staples', 'packaged_food', 'snacks_namkeen', 'personal_care', 'home_care', 'retail_essentials'], suggestedInventoryModules: ['batch_tracking', 'expiry_tracking'] },
  { code: 'convenience_store', name: 'Convenience Store', groupKey: 'retail_grocery', groupLabel: 'Grocery and Daily Needs', supportLevel: 'full', suggestedCategories: ['packaged_food', 'snacks_namkeen', 'beverages', 'dairy', 'personal_care'], suggestedInventoryModules: ['barcode_scanner', 'batch_tracking', 'expiry_tracking'] },
  { code: 'packaged_food_store', name: 'Packaged Food Store', groupKey: 'retail_grocery', groupLabel: 'Grocery and Daily Needs', supportLevel: 'full', suggestedCategories: ['packaged_food', 'grocery_staples', 'snacks_namkeen'], suggestedInventoryModules: ['batch_tracking', 'expiry_tracking', 'fefo'] },
  { code: 'provision_store', name: 'Provision Store', groupKey: 'retail_grocery', groupLabel: 'Grocery and Daily Needs', supportLevel: 'full', suggestedCategories: ['grocery_staples', 'packaged_food', 'beverages', 'home_care'], suggestedInventoryModules: ['batch_tracking', 'expiry_tracking'] },
  // FMCG AND BEVERAGES
  { code: 'fmcg_store', name: 'FMCG Store', groupKey: 'retail_fmcg', groupLabel: 'FMCG and Beverages', supportLevel: 'full', suggestedCategories: ['grocery_staples', 'packaged_food', 'snacks_namkeen', 'beverages', 'personal_care', 'home_care'], suggestedInventoryModules: ['barcode_scanner', 'batch_tracking', 'expiry_tracking'] },
  { code: 'packaged_snacks_store', name: 'Packaged Snacks Store', groupKey: 'retail_fmcg', groupLabel: 'FMCG and Beverages', supportLevel: 'full', suggestedCategories: ['snacks_namkeen', 'confectionery', 'packaged_food'], suggestedInventoryModules: ['batch_tracking', 'expiry_tracking', 'fefo'] },
  { code: 'confectionery_store', name: 'Chocolate and Confectionery Store', groupKey: 'retail_fmcg', groupLabel: 'FMCG and Beverages', supportLevel: 'full', suggestedCategories: ['confectionery', 'snacks_namkeen', 'packaged_food'], suggestedInventoryModules: ['batch_tracking', 'expiry_tracking'] },
  { code: 'beverages_store', name: 'Beverages Store', groupKey: 'retail_fmcg', groupLabel: 'FMCG and Beverages', supportLevel: 'full', suggestedCategories: ['beverages', 'packaged_food', 'frozen_food'], suggestedInventoryModules: ['batch_tracking', 'expiry_tracking'] },
  { code: 'fmcg_wholesale_store', name: 'FMCG Wholesale Store', groupKey: 'retail_fmcg', groupLabel: 'FMCG and Beverages', supportLevel: 'full', suggestedCategories: ['grocery_staples', 'packaged_food', 'snacks_namkeen', 'beverages', 'home_care', 'personal_care'], suggestedInventoryModules: ['barcode_scanner', 'batch_tracking', 'expiry_tracking'] },
  { code: 'fmcg_distributor', name: 'FMCG Distributor', groupKey: 'retail_fmcg', groupLabel: 'FMCG and Beverages', supportLevel: 'full', suggestedCategories: ['grocery_staples', 'packaged_food', 'snacks_namkeen', 'beverages', 'home_care', 'personal_care', 'retail_essentials'], suggestedInventoryModules: ['barcode_scanner', 'batch_tracking', 'expiry_tracking', 'stock_transfers'], suggestedBusinessModules: ['wholesale_pricing', 'branch_management'] },
  // SPECIALTY RETAIL
  { code: 'frozen_food_store', name: 'Frozen Food Store', groupKey: 'retail_specialty', groupLabel: 'Specialty Retail', supportLevel: 'full', suggestedCategories: ['frozen_food', 'packaged_food', 'dairy'], suggestedInventoryModules: ['batch_tracking', 'expiry_tracking', 'fefo'] },
  { code: 'ice_cream_store', name: 'Ice Cream Store', groupKey: 'retail_specialty', groupLabel: 'Specialty Retail', supportLevel: 'full', suggestedCategories: ['frozen_food', 'dairy', 'confectionery'], suggestedInventoryModules: ['batch_tracking', 'expiry_tracking', 'fefo'] },
  { code: 'personal_care_store', name: 'Personal Care Store', groupKey: 'retail_specialty', groupLabel: 'Specialty Retail', supportLevel: 'full', suggestedCategories: ['personal_care', 'baby_care', 'retail_essentials'], suggestedInventoryModules: ['batch_tracking', 'expiry_tracking'] },
  { code: 'home_care_store', name: 'Home Care Store', groupKey: 'retail_specialty', groupLabel: 'Specialty Retail', supportLevel: 'full', suggestedCategories: ['home_care', 'retail_essentials', 'personal_care'], suggestedInventoryModules: ['barcode_scanner'] },
  { code: 'baby_care_store', name: 'Baby Care Store', groupKey: 'retail_specialty', groupLabel: 'Specialty Retail', supportLevel: 'full', suggestedCategories: ['baby_care', 'personal_care', 'packaged_food'], suggestedInventoryModules: ['batch_tracking', 'expiry_tracking'] },
  { code: 'organic_food_store', name: 'Packaged Organic Food Store', groupKey: 'retail_specialty', groupLabel: 'Specialty Retail', supportLevel: 'full', suggestedCategories: ['grocery_staples', 'packaged_food', 'snacks_namkeen', 'beverages'], suggestedInventoryModules: ['batch_tracking', 'expiry_tracking'] },
  // ONLINE AND DARK STORE
  { code: 'grocery_dark_store', name: 'Grocery Dark Store', groupKey: 'retail_online', groupLabel: 'Online and Dark Store', supportLevel: 'full', suggestedCategories: ['grocery_staples', 'dairy', 'snacks_namkeen', 'packaged_food', 'beverages', 'frozen_food'], suggestedInventoryModules: ['barcode_scanner', 'batch_tracking', 'expiry_tracking', 'stock_transfers'], suggestedBusinessModules: ['online_orders', 'branch_management'] },
  { code: 'online_grocery_store', name: 'Online Grocery Store', groupKey: 'retail_online', groupLabel: 'Online and Dark Store', supportLevel: 'full', suggestedCategories: ['grocery_staples', 'dairy', 'snacks_namkeen', 'packaged_food', 'beverages', 'personal_care', 'home_care'], suggestedInventoryModules: ['barcode_scanner', 'batch_tracking', 'expiry_tracking'], suggestedBusinessModules: ['online_orders'] },
  // OTHER RETAIL
  { code: 'mixed_retail', name: 'Mixed Retail Store', groupKey: 'other', groupLabel: 'Other Retail', supportLevel: 'full', suggestedCategories: ['grocery_staples', 'dairy', 'snacks_namkeen', 'packaged_food', 'confectionery', 'beverages', 'frozen_food', 'personal_care', 'home_care', 'baby_care', 'retail_essentials'], suggestedInventoryModules: ['barcode_scanner', 'batch_tracking', 'expiry_tracking'] },
  { code: 'custom', name: 'Other / Custom Retail Store', groupKey: 'other', groupLabel: 'Other Retail', supportLevel: 'full', suggestedCategories: ['custom_category'] },
];

// QUIKER RETAIL V1 — canonical category registry (11 primary categories +
// subcategories). Keys mirror public.catalogue_categories in
// 99_phase99_retail_v1_scope_catalogue_and_routing.sql so the onboarding
// wizard and the database stay in sync. Synonyms collapse to one canonical
// key (e.g. Curd/Dahi -> dairy_curd).
export const PRODUCT_CATEGORIES: ProductCategoryDefinition[] = [
  {
    key: 'grocery_staples',
    name: 'Grocery and Staples',
    group: 'Grocery and Staples',
    suggestedModules: ['batch_tracking', 'expiry_tracking', 'weight_based_inventory'],
    subcategories: [
      'Packaged Rice', 'Packaged Wheat Flour', 'Atta', 'Maida', 'Besan', 'Suji',
      'Packaged Dal', 'Packaged Pulses', 'Poha', 'Sabudana', 'Packaged Sugar',
      'Packaged Salt', 'Edible Oil', 'Ghee', 'Packaged Spices', 'Masala Powder',
      'Dry Fruits', 'Packaged Nuts', 'Packaged Seeds', 'Organic Staples',
      'Instant Flour Mixes',
    ],
  },
  {
    key: 'dairy',
    name: 'Dairy Products',
    group: 'Dairy',
    suggestedModules: ['batch_tracking', 'expiry_tracking', 'fefo', 'volume_based_inventory'],
    subcategories: [
      'Packaged Milk', 'Flavoured Milk', 'Curd', 'Yogurt', 'Buttermilk', 'Lassi',
      'Paneer', 'Butter', 'Cheese', 'Cream', 'Milk Powder', 'Condensed Milk',
      'Shrikhand', 'Dairy Desserts', 'Dairy Beverages', 'Packaged Ghee',
    ],
  },
  {
    key: 'snacks_namkeen',
    name: 'Snacks and Namkeen',
    group: 'Snacks',
    suggestedModules: ['batch_tracking', 'expiry_tracking'],
    subcategories: [
      'Potato Chips', 'Namkeen', 'Bhujia', 'Extruded Snacks', 'Popcorn',
      'Biscuits', 'Cookies', 'Crackers', 'Packaged Khakhra', 'Packaged Papad',
      'Roasted Snacks', 'Packaged Chivda', 'Packaged Traditional Snacks',
    ],
  },
  {
    key: 'packaged_food',
    name: 'Packaged and Ready-to-Eat Food',
    group: 'Packaged Food',
    suggestedModules: ['batch_tracking', 'expiry_tracking', 'fefo'],
    subcategories: [
      'Instant Noodles', 'Pasta', 'Macaroni', 'Instant Soup', 'Ready-to-Eat Meals',
      'Ready-to-Cook Mixes', 'Breakfast Cereals', 'Oats', 'Muesli', 'Cornflakes',
      'Packaged Bread', 'Packaged Cakes', 'Packaged Rusk', 'Jam', 'Honey',
      'Peanut Butter', 'Pickles', 'Ketchup', 'Sauces', 'Mayonnaise', 'Vinegar',
      'Canned Foods', 'Instant Breakfast Products', 'Packaged Bakery Products',
      'Cooking Ingredients', 'Baking Ingredients',
    ],
  },
  {
    key: 'confectionery',
    name: 'Chocolates and Confectionery',
    group: 'Confectionery',
    suggestedModules: ['batch_tracking', 'expiry_tracking'],
    subcategories: [
      'Chocolates', 'Chocolate Bars', 'Candies', 'Toffees', 'Chewing Gum',
      'Mints', 'Chocolate Spreads', 'Packaged Sweets', 'Packaged Energy Bars',
      'Wafer Chocolates',
    ],
  },
  {
    key: 'beverages',
    name: 'Beverages',
    group: 'Beverages',
    suggestedModules: ['batch_tracking', 'expiry_tracking'],
    subcategories: [
      'Soft Drinks', 'Packaged Fruit Juices', 'Packaged Drinking Water', 'Soda',
      'Energy Drinks', 'Sports Drinks', 'Packaged Tea', 'Instant Tea',
      'Coffee Powder', 'Instant Coffee', 'Flavoured Drink Powder',
      'Health Drink Powder', 'Packaged Coconut Water', 'Fruit Syrups',
      'Fruit Concentrates',
    ],
  },
  {
    key: 'frozen_food',
    name: 'Frozen Food and Ice Cream',
    group: 'Frozen Food',
    suggestedModules: ['batch_tracking', 'expiry_tracking', 'fefo'],
    subcategories: [
      'Packaged Ice Cream', 'Ice Cream Tubs', 'Frozen Peas', 'Frozen Corn',
      'Frozen Vegetables', 'Frozen French Fries', 'Frozen Nuggets',
      'Frozen Paratha', 'Frozen Samosa', 'Frozen Momos',
      'Other Packaged Frozen Foods',
    ],
  },
  {
    key: 'personal_care',
    name: 'Personal Care',
    group: 'Personal Care',
    suggestedModules: ['batch_tracking', 'expiry_tracking'],
    subcategories: [
      'Bath Soap', 'Handwash', 'Shampoo', 'Conditioner', 'Hair Oil', 'Toothpaste',
      'Toothbrush', 'Mouthwash', 'Face Wash', 'Face Cream', 'Body Lotion',
      'Talcum Powder', 'Deodorants', 'Shaving Cream', 'Razors', 'Sanitary Pads',
      'Hair Colour', 'Personal Hygiene Products', 'Basic Cosmetics',
    ],
  },
  {
    key: 'home_care',
    name: 'Home Care and Cleaning',
    group: 'Home Care',
    suggestedModules: ['barcode_scanner'],
    subcategories: [
      'Washing Powder', 'Detergent Liquid', 'Washing Soap', 'Fabric Conditioner',
      'Dishwash Bars', 'Dishwash Liquid', 'Floor Cleaner', 'Toilet Cleaner',
      'Glass Cleaner', 'Cleaning Brushes', 'Scrub Pads', 'Tissue Paper',
      'Paper Napkins', 'Garbage Bags', 'Air Fresheners', 'Mosquito Repellents',
      'Incense Sticks', 'Packaged Candles', 'Packaged Matchboxes',
      'Household Cleaning Accessories',
    ],
  },
  {
    key: 'baby_care',
    name: 'Baby Care',
    group: 'Baby Care',
    suggestedModules: ['batch_tracking', 'expiry_tracking'],
    subcategories: [
      'Baby Diapers', 'Baby Wipes', 'Baby Soap', 'Baby Shampoo', 'Baby Oil',
      'Packaged Baby Food', 'Baby Cereals', 'Infant Formula', 'Baby Lotion',
      'Baby Hygiene Products',
    ],
  },
  {
    key: 'retail_essentials',
    name: 'Other Retail Essentials',
    group: 'Retail Essentials',
    suggestedModules: ['barcode_scanner'],
    subcategories: [
      'Packaged Pet Food', 'Packaged Pet Treats', 'Aluminium Foil', 'Cling Film',
      'Disposable Cups', 'Disposable Plates', 'Food Storage Bags',
      'Packaged Kitchen Accessories', 'Branded Water Bottles',
      'Branded Stationery', 'Packaged Batteries',
      'Other Packaged Daily Essentials',
    ],
  },
  { key: 'custom_category', name: 'Custom Category', group: 'Other', subcategories: [] },
];

export const INVENTORY_MODULES: ModuleDefinition[] = [
  { key: 'product_catalogue', label: 'Product Catalogue', description: 'State & store-specific product listing', implemented: true, defaultEnabled: true },
  { key: 'barcode_scanner', label: 'Barcode Scanner', description: 'Camera and USB barcode lookup', implemented: true, defaultEnabled: true },
  { key: 'custom_sku', label: 'Custom SKU', description: 'Store-defined item codes', implemented: true, defaultEnabled: true },
  { key: 'stock_in', label: 'Stock In', description: 'Inward stock & purchase entry', implemented: true, defaultEnabled: true },
  { key: 'stock_out', label: 'Stock Out', description: 'POS sales, damages & write-offs', implemented: true, defaultEnabled: true },
  { key: 'batch_tracking', label: 'Batch Tracking', description: 'Lot numbers & per-lot cost', implemented: true, defaultEnabled: true },
  { key: 'expiry_tracking', label: 'Expiry Tracking', description: 'Expiring-soon alerts & safety blocks', implemented: true, defaultEnabled: true },
  { key: 'fefo', label: 'FEFO', description: 'First-Expired-First-Out deduction', implemented: true, defaultEnabled: true },
  { key: 'fifo', label: 'FIFO', description: 'First-In-First-Out preference', implemented: true, defaultEnabled: false },
  { key: 'serial_number_tracking', label: 'Serial Number Tracking', description: 'Planned electronics serial ledger', implemented: false, defaultEnabled: false },
  { key: 'imei_tracking', label: 'IMEI Tracking', description: 'Planned phone IMEI register', implemented: false, defaultEnabled: false },
  { key: 'oem_part_number', label: 'OEM Part Number', description: 'Planned auto OEM cross-ref', implemented: false, defaultEnabled: false },
  { key: 'manufacturer_part_number', label: 'Manufacturer Part Number', description: 'Planned MPN reference field', implemented: false, defaultEnabled: false },
  { key: 'vehicle_compatibility', label: 'Vehicle Compatibility', description: 'Planned fitment matrix', implemented: false, defaultEnabled: false },
  { key: 'size_variants', label: 'Size Variants', description: 'Planned apparel size grid', implemented: false, defaultEnabled: false },
  { key: 'colour_variants', label: 'Colour Variants', description: 'Planned colour swatch grid', implemented: false, defaultEnabled: false },
  { key: 'model_variants', label: 'Model Variants', description: 'Planned model compatibility variants', implemented: false, defaultEnabled: false },
  { key: 'quantity_based_inventory', label: 'Quantity-based Inventory', description: 'Pieces, packets, boxes', implemented: true, defaultEnabled: true },
  { key: 'weight_based_inventory', label: 'Weight-based Inventory', description: 'Kg / gram loose calculator', implemented: true, defaultEnabled: true },
  { key: 'length_based_inventory', label: 'Length-based Inventory', description: 'Planned meter / feet conversion', implemented: false, defaultEnabled: false },
  { key: 'volume_based_inventory', label: 'Volume-based Inventory', description: 'Litre / ml measurements', implemented: true, defaultEnabled: true },
  { key: 'warranty_tracking', label: 'Warranty Tracking', description: 'Planned warranty expiry register', implemented: false, defaultEnabled: false },
  { key: 'supplier_management', label: 'Supplier Management', description: 'Supplier list & returns', implemented: true, defaultEnabled: true },
  { key: 'purchase_orders', label: 'Purchase Orders', description: 'Inward purchase logs & PDF OCR', implemented: true, defaultEnabled: true },
  { key: 'returns', label: 'Returns', description: 'Customer & supplier returns', implemented: true, defaultEnabled: true },
  { key: 'stock_transfers', label: 'Stock Transfers', description: 'Planned inter-branch transfers', implemented: false, defaultEnabled: false },
  { key: 'low_stock_alerts', label: 'Low Stock Alerts', description: 'Reorder shortage notifications', implemented: true, defaultEnabled: true },
];

export const BUSINESS_MODULES: ModuleDefinition[] = [
  { key: 'pos_billing', label: 'POS Billing', description: 'Fast multi-category counter billing', implemented: true, defaultEnabled: true },
  { key: 'sales', label: 'Sales', description: 'Daily sales ledger & invoices', implemented: true, defaultEnabled: true },
  { key: 'purchases', label: 'Purchases', description: 'Supplier bill tracking', implemented: true, defaultEnabled: true },
  { key: 'customers', label: 'Customers', description: 'Customer profiles & history', implemented: true, defaultEnabled: true },
  { key: 'suppliers', label: 'Suppliers', description: 'Supplier payables & returns', implemented: true, defaultEnabled: true },
  { key: 'udhar_khata', label: 'Udhar Khata', description: 'Credit ledger & WhatsApp reminders', implemented: true, defaultEnabled: true },
  { key: 'expenses', label: 'Expenses', description: 'Shop rent, bills & capital assets', implemented: true, defaultEnabled: true },
  { key: 'reports', label: 'Reports', description: 'PDF, Excel & Tally XML exports', implemented: true, defaultEnabled: true },
  { key: 'profit_and_loss', label: 'Profit and Loss', description: 'Net margin & best sellers', implemented: true, defaultEnabled: true },
  { key: 'staff_management', label: 'Staff Management', description: 'Worker IDs & RBAC permissions', implemented: true, defaultEnabled: true },
  { key: 'branch_management', label: 'Branch Management', description: 'Multiple branches & warehouses', implemented: true, defaultEnabled: false },
  { key: 'counter_management', label: 'Counter Management', description: 'Multiple billing counters', implemented: true, defaultEnabled: false },
  { key: 'wholesale_pricing', label: 'Wholesale Pricing', description: 'Planned tiered wholesale rates', implemented: false, defaultEnabled: false },
  { key: 'online_orders', label: 'Online Orders', description: 'Live dispatch & rider assignment', implemented: true, defaultEnabled: true },
];

export const COUNTRIES = [
  'India',
  'United Arab Emirates',
  'United States',
  'United Kingdom',
  'Singapore',
  'Nepal',
  'Bangladesh',
  'Other',
];

// 28 states + 8 Union Territories (mirrors public.indian_states in
// 99_phase99_retail_v1_scope_catalogue_and_routing.sql).
export const INDIAN_STATES = [
  // States (28)
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka',
  'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
  'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  // Union Territories (8)
  'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir',
  'Ladakh', 'Lakshadweep', 'Puducherry',
];

export const COUNTRY_CODES = [
  { code: '+91', label: 'IN +91' },
  { code: '+971', label: 'AE +971' },
  { code: '+1', label: 'US +1' },
  { code: '+44', label: 'UK +44' },
  { code: '+65', label: 'SG +65' },
  { code: '+977', label: 'NP +977' },
  { code: '+880', label: 'BD +880' },
];

/** ISO 3166-1 alpha-2 country code per country name (mirrors COUNTRIES list). */
export const COUNTRY_CODE_BY_NAME: Record<string, string> = {
  India: 'IN',
  'United Arab Emirates': 'AE',
  'United States': 'US',
  'United Kingdom': 'GB',
  Singapore: 'SG',
  Nepal: 'NP',
  Bangladesh: 'BD',
  Other: '',
};

export const getCountryCodeByName = (country: string): string =>
  COUNTRY_CODE_BY_NAME[country] ?? '';

/**
 * Phase 108 — lightweight, factual PIN-code region suggestions for India.
 * The first digit of an Indian PIN identifies the postal region; this is used
 * only to *suggest* a state. Users can always override with manual entry.
 */
export const PIN_REGION_SUGGESTIONS: Record<string, string[]> = {
  '1': [
    'Delhi', 'Haryana', 'Punjab', 'Himachal Pradesh', 'Jammu and Kashmir',
    'Ladakh', 'Chandigarh',
  ],
  '2': ['Uttar Pradesh', 'Uttarakhand'],
  '3': ['Rajasthan', 'Gujarat', 'Dadra and Nagar Haveli and Daman and Diu'],
  '4': ['Maharashtra', 'Goa', 'Madhya Pradesh', 'Chhattisgarh'],
  '5': ['Telangana', 'Andhra Pradesh', 'Karnataka'],
  '6': ['Tamil Nadu', 'Kerala', 'Puducherry', 'Lakshadweep'],
  '7': [
    'West Bengal', 'Odisha', 'Assam', 'Sikkim', 'Arunachal Pradesh',
    'Nagaland', 'Manipur', 'Mizoram', 'Tripura', 'Meghalaya',
    'Andaman and Nicobar Islands',
  ],
  '8': ['Bihar', 'Jharkhand'],
};

/**
 * Suggest a state from an Indian PIN code's first digit. Returns the primary
 * (first) state suggestion and the full candidate list, or null when the PIN is
 * not a valid Indian 6-digit PIN.
 */
export const suggestStateFromPincode = (
  pincode: string
): { primaryState: string; candidateStates: string[] } | null => {
  const clean = pincode.trim();
  if (!/^[1-9]\d{5}$/.test(clean)) return null;
  const candidates = PIN_REGION_SUGGESTIONS[clean[0]];
  if (!candidates || candidates.length === 0) return null;
  return { primaryState: candidates[0], candidateStates: candidates };
};

export const generateBusinessCode = (name: string): string => {
  const prefix =
    name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '')
      .slice(0, 4) || 'BIZ';
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `QKR-${prefix}-${rand}`;
};

export const getBusinessTypeByCode = (code?: string | null): BusinessTypeDefinition | undefined =>
  BUSINESS_TYPES.find((t) => t.code === code);

export const getCategoryByKey = (key?: string | null): ProductCategoryDefinition | undefined =>
  PRODUCT_CATEGORIES.find((c) => c.key === key);

export const buildDefaultModules = (
  businessTypeCode: string,
  categoryKeys: string[]
): { inventoryModules: Record<string, boolean>; businessModules: Record<string, boolean> } => {
  const inventoryModules: Record<string, boolean> = {};
  const businessModules: Record<string, boolean> = {};

  INVENTORY_MODULES.forEach((m) => {
    inventoryModules[m.key] = Boolean(m.defaultEnabled);
  });
  BUSINESS_MODULES.forEach((m) => {
    businessModules[m.key] = Boolean(m.defaultEnabled);
  });

  const bt = getBusinessTypeByCode(businessTypeCode);
  bt?.suggestedInventoryModules?.forEach((k) => {
    if (k in inventoryModules) inventoryModules[k] = true;
  });
  bt?.suggestedBusinessModules?.forEach((k) => {
    if (k in businessModules) businessModules[k] = true;
  });

  categoryKeys.forEach((key) => {
    const cat = getCategoryByKey(key);
    cat?.suggestedModules?.forEach((k) => {
      if (k in inventoryModules) inventoryModules[k] = true;
      if (k in businessModules) businessModules[k] = true;
    });
  });

  return { inventoryModules, businessModules };
};

export const DEFAULT_BILLING_PREFERENCES: BillingPreferencesInput = {
  invoiceType: 'non_gst',
  paperSize: 'thermal_80mm',
  invoicePrefix: 'INV',
  invoiceLanguage: 'en',
  upiId: '',
  showLogoOnReceipt: true,
  paymentModes: ['cash', 'upi', 'card', 'credit'],
  pricingModes: ['retail'],
};

export const DEFAULT_REGIONAL_SETTINGS: RegionalSettingsInput = {
  language: 'en',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  dateFormat: 'DD/MM/YYYY',
  financialYear: 'april_march',
  measurementUnits: ['kg', 'g', 'l', 'ml', 'piece', 'packet'],
};

export const DEFAULT_ACTIVATION_CONSENT: ActivationConsentInput = {
  catalogueEnabled: true,
  productContributionConsent: false,
  regionalContributionConsent: false,
  termsAccepted: false,
  privacyAccepted: false,
};

export const createEmptyOwnerInfo = (
  fullName = '',
  mobile = '',
  email = '',
  mobileCountryCode = '+91'
): OwnerInfoInput => ({
  fullName,
  mobile,
  mobileCountryCode,
  email,
  preferredLanguage: 'en',
});

export const createEmptyOnboardingPayload = (
  ownerPhone = '',
  ownerEmail = '',
  ownerFullName = '',
  mobileCountryCode = '+91'
): OnboardingPayload => {
  const { inventoryModules, businessModules } = buildDefaultModules('kirana_store', [
    'grocery_staples',
    'dairy',
  ]);
  return {
    owner: createEmptyOwnerInfo(ownerFullName, ownerPhone, ownerEmail, mobileCountryCode),
    businessName: '',
    legalBusinessName: '',
    businessCode: generateBusinessCode(''),
    businessPhone: ownerPhone,
    businessEmail: ownerEmail,
    logoUrl: '',
    ownershipType: 'individual',
    operatingModel: 'retail',
    primaryBusinessType: 'kirana_store',
    primaryBusinessTypeLabel: 'Kirana Store',
    customBusinessType: '',
    selectedCategories: [
      { key: 'grocery_staples', name: 'Grocery and Staples' },
      { key: 'dairy', name: 'Dairy Products' },
    ],
    location: {
      country: 'India',
      countryCode: 'IN',
      state: 'Maharashtra',
      district: '',
      taluka: '',
      city: '',
      pincode: '',
      address: '',
      addressLine2: '',
      landmark: '',
      latitude: '',
      longitude: '',
    },
    tax: {
      gstRegistered: false,
      gstin: '',
      registeredBusinessName: '',
      pricingMode: 'inclusive',
    },
    inventoryModules,
    businessModules,
    billingPreferences: { ...DEFAULT_BILLING_PREFERENCES },
    regionalSettings: { ...DEFAULT_REGIONAL_SETTINGS },
    structureType: 'single_shop',
    defaultBranchName: '',
    counters: ['Counter 1'],
    staffInvites: [],
    planId: 'free',
    activation: { ...DEFAULT_ACTIVATION_CONSENT },
  };
};
