/**
 * Centralized Quiker ERP Ecosystem Branding Configuration
 */
export const PLATFORM_BRANDING = {
  ecosystemName: 'Quiker ERP',
  tagline: 'Faster Billing. Smarter Inventory.',
  appName: 'Quiker ERP',
  appHandle: 'quikererp',
  appSubtitle: 'Inventory ERP & POS Billing',
  appDescription: 'Quiker ERP — Multi-Business Inventory, POS Billing & Quick-Commerce Store Management',
  apps: {
    customer: {
      name: 'Quiker ERP Customer',
      role: 'Customer Shopping App',
      repo: 'quicker-customer',
    },
    store: {
      name: 'Quiker ERP',
      handle: 'quikererp',
      role: 'Inventory ERP & POS Billing',
      subtitle: 'Inventory ERP & POS Billing',
      repo: 'quicker-store-Inventory-POS',
    },
    partner: {
      name: 'Quiker ERP Rider',
      role: 'Delivery Rider App',
      repo: 'quicker-partner',
    },
    control: {
      name: 'Quiker ERP Control',
      role: 'Super Admin Platform',
      repo: 'quicker-control',
    },
    backend: {
      name: 'Quiker ERP Backend',
      role: 'Shared Express API',
      repo: 'quicker-backend',
    },
  },
  activeStore: {
    id: 'QUICKER_MAIN',
    name: 'Quiker ERP',
    shortName: 'Quiker ERP',
    city: 'India',
    pincode: '',
    isSingleActiveStore: false,
  },
} as const;
