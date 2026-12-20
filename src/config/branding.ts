/**
 * Centralized Quicker Quick-Commerce Ecosystem Branding Configuration
 */
export const PLATFORM_BRANDING = {
  ecosystemName: 'Quiker',
  tagline: 'Faster Shopping. Smarter Living.',
  appName: 'Inventory ERP & POS Billing',
  appHandle: 'quikerstore',
  appSubtitle: 'Inventory ERP & POS Billing',
  appDescription: 'Inventory ERP & POS Billing and Quick-Commerce Store Management',
  apps: {
    customer: {
      name: 'Quiker Customer',
      role: 'Customer Shopping App',
      repo: 'quicker-customer',
    },
    store: {
      name: 'Inventory ERP & POS Billing',
      handle: 'quikerstore',
      role: 'Inventory ERP & POS Billing',
      subtitle: 'Inventory ERP & POS Billing',
      repo: 'quicker-store-Inventory-POS',
    },
    partner: {
      name: 'Quiker Rider',
      role: 'Delivery Rider App',
      repo: 'quicker-partner',
    },
    control: {
      name: 'Quiker Control',
      role: 'Super Admin Platform',
      repo: 'quicker-control',
    },
    backend: {
      name: 'Quiker Backend',
      role: 'Shared Express API',
      repo: 'quicker-backend',
    },
  },
  activeStore: {
    id: 'QUICKER_MAIN',
    name: 'Quicker Store',
    shortName: 'Quicker Store',
    city: 'India',
    pincode: '',
    isSingleActiveStore: false,
  },
} as const;
