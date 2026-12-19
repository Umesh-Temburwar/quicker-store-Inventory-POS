/**
 * Centralized Quicker Quick-Commerce Ecosystem Branding Configuration
 */
export const PLATFORM_BRANDING = {
  ecosystemName: 'Quicker',
  tagline: 'Faster Shopping. Smarter Living.',
  appName: 'Quicker Store',
  appHandle: 'quickerstore',
  appSubtitle: 'Store Partner Platform',
  appDescription: 'Inventory, POS and Quick-Commerce Store Management',
  apps: {
    customer: {
      name: 'Quicker',
      role: 'Customer Shopping App',
      repo: 'quicker-customer',
    },
    store: {
      name: 'Quicker Store',
      handle: 'quickerstore',
      role: 'Inventory & POS',
      subtitle: 'Store Partner Platform',
      repo: 'quicker-store-Inventory-POS',
    },
    partner: {
      name: 'Quicker Partner',
      role: 'Delivery Rider App',
      repo: 'quicker-partner',
    },
    control: {
      name: 'Quicker Control',
      role: 'Super Admin Platform',
      repo: 'quicker-control',
    },
    backend: {
      name: 'Quicker Backend',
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
