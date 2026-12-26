/**
 * Complete English baseline dictionary (100% reference coverage).
 * Organized across all 22 ERP namespaces.
 */
export const EN_DICTIONARY: Record<string, string> = {
  // common
  'common.save': 'Save',
  'common.saveChanges': 'Save Changes',
  'common.discard': 'Discard',
  'common.cancel': 'Cancel',
  'common.delete': 'Delete',
  'common.edit': 'Edit',
  'common.add': 'Add',
  'common.search': 'Search',
  'common.back': 'Back',
  'common.close': 'Close',
  'common.loading': 'Loading...',
  'common.sync': 'Sync',
  'common.syncing': 'Syncing...',
  'common.online': 'Online',
  'common.offline': 'Offline',
  'common.confirm': 'Confirm',
  'common.enabled': 'Enabled',
  'common.disabled': 'Disabled',

  // auth
  'auth.signIn': 'Sign In',
  'auth.signOut': 'Logout',
  'auth.createAccount': 'Create Account',
  'auth.email': 'Email Address',
  'auth.password': 'Password',
  'auth.forgotPassword': 'Forgot Password?',

  // nav
  'nav.dashboard': 'Dashboard',
  'nav.pos': 'Counter Billing',
  'nav.inventory': 'Inventory',
  'nav.sales': 'Sales History',
  'nav.purchases': 'Purchases',
  'nav.damages': 'Damages',
  'nav.khata': 'Udhar Khata',
  'nav.expenses': 'Expenses',
  'nav.reports': 'Reports & Analytics',
  'nav.settings': 'Settings',
  'nav.support': 'Help & Support',
  'nav.billing': 'Billing & Subscription',

  // dashboard
  'dashboard.title': 'Dashboard',
  'dashboard.todaySales': "Today's Sales",
  'dashboard.lowStock': 'Low Stock',
  'dashboard.expiringSoon': 'Expiring Soon',

  // inventory
  'inventory.title': 'Inventory',
  'inventory.inStock': 'In Stock',
  'inventory.outOfStock': 'Out of Stock',
  'inventory.addProduct': 'Add Product',
  'inventory.searchPlaceholder': 'Search products or scan barcode...',

  // catalogue
  'catalogue.sharedTitle': 'State Shared Catalogue',
  'catalogue.adopt': 'Add to Store',

  // stock
  'stock.stockIn': 'Stock In',
  'stock.batchTracking': 'Batch & FEFO Tracking',

  // pos
  'pos.title': 'POS Billing Counter',
  'pos.checkout': 'Complete Bill',
  'pos.cartEmpty': 'Cart is empty',
  'pos.discount': 'Discount',
  'pos.netTotal': 'Net Payable',

  // billing
  'billing.invoice': 'Invoice',
  'billing.taxInvoice': 'Tax Invoice',
  'billing.cashMemo': 'Cash Memo',
  'billing.thermal58': 'Thermal 58mm',
  'billing.thermal80': 'Thermal 80mm',
  'billing.a4': 'A4 PDF',
  'billing.reprint': 'Reprint',

  // customers
  'customers.title': 'Customers',
  'customers.counterCustomer': 'Counter Customer',

  // khata
  'khata.title': 'Udhar Khata',
  'khata.balance': 'Outstanding Balance',

  // suppliers
  'suppliers.title': 'Suppliers',

  // expenses
  'expenses.title': 'Expenses',

  // reports
  'reports.title': 'Reports',
  'reports.profitLoss': 'Profit & Loss',

  // settings
  'settings.title': 'Settings & Security',
  'settings.group.account': 'Account & Profile',
  'settings.group.security': 'Security & Access',
  'settings.group.business': 'Business & Workspace',
  'settings.group.preferences': 'Preferences & Appearance',
  'settings.group.posTools': 'POS & Device Tools',
  'settings.group.dataSync': 'Data & Cloud Sync',
  'settings.group.helpLegal': 'Help, Legal & About',
  'settings.languageTitle': 'App Language',
  'settings.languageNote': 'Changes app UI immediately. Invoice language is configured separately in Tax & Invoice.',
  'settings.themeTitle': 'App & Website Theme (4 Themes)',
  'settings.unsavedTitle': 'Unsaved changes',
  'settings.stay': 'Stay on page',
  'settings.discardContinue': 'Discard & continue',
  'settings.saveContinue': 'Save & continue',
  'settings.devicesTitle': 'Registered Devices',

  // workspaces
  'workspaces.title': 'Workspaces & Businesses',
  'workspaces.switch': 'Switch Business',
  'workspaces.joinByToken': 'Join Workspace by Invite Token',

  // onboarding
  'onboarding.addBusiness': 'Add Business',

  // onlineStore
  'onlineStore.open': 'Online Store is OPEN',
  'onlineStore.closed': 'Online Store is CLOSED',

  // notifications
  'notifications.title': 'Notifications & Reminders',

  // errors
  'errors.generic': 'Something went wrong. Please try again.',
  'errors.unauthorized': 'You do not have permission to perform this action.',

  // validation
  'validation.required': 'This field is required.',
  'validation.invalidPhone': 'Enter a valid phone number.',
  'validation.invalidGstin': 'Enter a valid 15-character GSTIN.',

  // legal
  'legal.privacy': 'Privacy Policy',
  'legal.terms': 'Terms & Conditions',
  'legal.dataDeletion': 'Account & Data Deletion Policy',
};
