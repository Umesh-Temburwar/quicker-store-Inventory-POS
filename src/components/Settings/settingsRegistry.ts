import type { ComponentType } from 'react';
import {
  UserCircle2,
  ShieldCheck,
  Building2,
  Palette,
  Smartphone,
  Database,
  HelpCircle,
} from 'lucide-react';
import type { SettingsAccess } from './hooks/useSettingsAccess';

export type SettingsGroupId =
  | 'account'
  | 'security'
  | 'business'
  | 'preferences'
  | 'pos-tools'
  | 'data-sync'
  | 'help-legal';

export interface SettingsSectionRef {
  /** Matches `data-settings-section` attribute exactly. */
  sectionId: string;
  /** Matches DOM element `id` attribute for hash deep links & smooth scrolling. */
  anchorId: string;
  label: string;
  ownerOnly: boolean;
}

export interface SettingsGroupDefinition {
  id: SettingsGroupId;
  title: string;
  shortTitle: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  ownerOnly: boolean;
  sections: SettingsSectionRef[];
}

export interface SettingsSearchItem {
  id: string;
  groupId: SettingsGroupId;
  sectionId: string;
  anchorId: string;
  title: string;
  description: string;
  keywords: string[];
  aliases: string[];
  ownerOnly: boolean;
  /** Mirrors existing strict `role === 'Owner'` visibility on specific action rows. */
  strictOwnerRole?: boolean;
}

/**
 * 7-group Settings Information Architecture preserving ALL existing section IDs,
 * `data-settings-section` attributes, callbacks, and owner/worker visibility rules.
 */
export const SETTINGS_GROUPS: readonly SettingsGroupDefinition[] = [
  {
    id: 'account',
    title: 'Account & Profile',
    shortTitle: 'Account',
    description: 'Photo, identity, session & account deletion',
    icon: UserCircle2,
    ownerOnly: false,
    sections: [
      {
        sectionId: 'profile',
        anchorId: 'settings-profile',
        label: 'Profile',
        ownerOnly: false,
      },
    ],
  },
  {
    id: 'security',
    title: 'Security & Access',
    shortTitle: 'Security',
    description: 'Workers, team access & audit stream',
    icon: ShieldCheck,
    ownerOnly: true,
    sections: [
      {
        sectionId: 'settings-security',
        anchorId: 'settings-security',
        label: 'Team & Security',
        ownerOnly: true,
      },
    ],
  },
  {
    id: 'business',
    title: 'Business & Workspace',
    shortTitle: 'Business',
    description: 'Workspaces, shop branding, tax, invoice & alerts',
    icon: Building2,
    ownerOnly: true,
    sections: [
      {
        sectionId: 'settings-business-workspace',
        anchorId: 'settings-business-workspace',
        label: 'Business & Workspace',
        ownerOnly: true,
      },
      {
        sectionId: 'settings-shop-profile',
        anchorId: 'settings-shop-profile',
        label: 'Shop & Online Store',
        ownerOnly: true,
      },
      {
        sectionId: 'settings-tax-invoice',
        anchorId: 'settings-tax-invoice',
        label: 'Tax & Invoice',
        ownerOnly: true,
      },
      {
        sectionId: 'notifications',
        anchorId: 'settings-notifications',
        label: 'Notifications',
        ownerOnly: true,
      },
    ],
  },
  {
    id: 'preferences',
    title: 'Preferences & Appearance',
    shortTitle: 'Preferences',
    description: 'Themes, language roadmap & support link',
    icon: Palette,
    ownerOnly: false,
    sections: [
      {
        sectionId: 'settings-preferences',
        anchorId: 'settings-preferences',
        label: 'Preferences',
        ownerOnly: false,
      },
    ],
  },
  {
    id: 'pos-tools',
    title: 'POS & Device Tools',
    shortTitle: 'POS Tools',
    description: 'Shake scanner & vibration feedback',
    icon: Smartphone,
    ownerOnly: false,
    sections: [
      {
        sectionId: 'settings-pos-tools',
        anchorId: 'settings-pos-tools',
        label: 'POS Tools & Haptics',
        ownerOnly: false,
      },
    ],
  },
  {
    id: 'data-sync',
    title: 'Data & Cloud Sync',
    shortTitle: 'Data & Sync',
    description: 'Offline sync, photos & JSON backup',
    icon: Database,
    ownerOnly: false,
    sections: [
      {
        sectionId: 'settings-sync',
        anchorId: 'settings-sync',
        label: 'Cloud Sync',
        ownerOnly: false,
      },
      {
        sectionId: 'settings-data',
        anchorId: 'settings-data',
        label: 'Data & Photos',
        ownerOnly: true,
      },
    ],
  },
  {
    id: 'help-legal',
    title: 'Help, Legal & About',
    shortTitle: 'Legal & About',
    description: 'Updates, APK, permissions & policies',
    icon: HelpCircle,
    ownerOnly: false,
    sections: [
      {
        sectionId: 'settings-about',
        anchorId: 'settings-about',
        label: 'About & Updates',
        ownerOnly: true,
      },
      {
        sectionId: 'settings-privacy',
        anchorId: 'settings-privacy',
        label: 'Privacy & Terms',
        ownerOnly: false,
      },
    ],
  },
] as const;

/** Searchable catalog of existing settings controls with keywords & aliases. */
export const SETTINGS_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  // 1. Account & Profile (All)
  {
    id: 'profile-avatar',
    groupId: 'account',
    sectionId: 'profile',
    anchorId: 'settings-profile',
    title: 'Profile Photo (Upload / Change / Reset)',
    description: 'Update your account avatar — auto-compressed to ≤20 KB',
    keywords: ['avatar', 'photo', 'picture', 'image', 'upload', 'reset', 'dp'],
    aliases: ['profile pic', 'selfie', 'change photo'],
    ownerOnly: false,
  },
  {
    id: 'profile-edit',
    groupId: 'account',
    sectionId: 'profile',
    anchorId: 'settings-profile',
    title: 'Edit Profile (Full Name)',
    description: 'Update your display name saved via your Quiker ERP account profile',
    keywords: ['edit', 'profile', 'full name', 'name', 'display name', 'account'],
    aliases: ['naam', 'update profile', 'my name', 'rename account', 'नाम', 'नाव'],
    ownerOnly: false,
  },
  {
    id: 'profile-mobile',
    groupId: 'account',
    sectionId: 'profile',
    anchorId: 'settings-profile',
    title: 'Mobile Number & Country Code',
    description: 'Edit your profile contact number (+91 India & international codes)',
    keywords: ['mobile', 'phone', 'number', 'country code', 'contact', '+91', 'whatsapp'],
    aliases: ['mob', 'phone number', 'mobile number', 'मोबाइल', 'फोन', 'नंबर'],
    ownerOnly: false,
  },
  {
    id: 'profile-identity',
    groupId: 'account',
    sectionId: 'profile',
    anchorId: 'settings-profile',
    title: 'Account Identity & Role',
    description: 'View your email, verification status, creation date, worker ID & active workspace',
    keywords: ['name', 'email', 'role', 'worker', 'code', 'id', 'username', 'account', 'verified'],
    aliases: ['whoami', 'my profile', 'login id'],
    ownerOnly: false,
  },
  {
    id: 'profile-device-lock',
    groupId: 'account',
    sectionId: 'profile',
    anchorId: 'settings-device-lock',
    title: 'Device Lock / Master Password Lock',
    description: 'Turn lock ON/OFF for this device (synced per device without affecting others)',
    keywords: ['master', 'password', 'lock', 'device', 'security', 'pin'],
    aliases: ['screen lock', 'app lock', 'device lock', 'taala', 'ताला', 'कुलूप'],
    ownerOnly: true,
  },
  {
    id: 'profile-unlock-method',
    groupId: 'account',
    sectionId: 'profile',
    anchorId: 'settings-device-lock',
    title: 'Unlock Method (Password / Fingerprint / Both)',
    description: 'Choose biometric fingerprint or master password unlock per device',
    keywords: ['fingerprint', 'biometric', 'unlock', 'face', 'password', 'both'],
    aliases: ['touch id', 'sensor'],
    ownerOnly: true,
  },
  {
    id: 'profile-change-passcode',
    groupId: 'account',
    sectionId: 'profile',
    anchorId: 'settings-device-lock',
    title: 'Change Master Passcode',
    description: 'Update your numeric master passcode (account-wide PIN hash)',
    keywords: ['passcode', 'pin', 'change', 'password', 'reset', 'digits'],
    aliases: ['master pin', 'change pin', 'change password', 'पासकोड', 'पिन'],
    ownerOnly: true,
  },
  {
    id: 'profile-devices',
    groupId: 'account',
    sectionId: 'profile',
    anchorId: 'settings-device-lock',
    title: 'Registered Devices',
    description: 'View or remove synced per-device security entries linked to your account',
    keywords: ['device', 'devices', 'registered', 'revoke', 'remove', 'synced', 'session'],
    aliases: ['my devices', 'active devices', 'logged in devices'],
    ownerOnly: true,
  },
  {
    id: 'profile-lock-counter',
    groupId: 'account',
    sectionId: 'profile',
    anchorId: 'settings-profile',
    title: 'Lock Counter',
    description: 'Lock the current POS screen using your master passcode',
    keywords: ['lock', 'counter', 'screen', 'session'],
    aliases: ['lock app', 'freeze counter'],
    ownerOnly: false,
  },
  {
    id: 'profile-logout',
    groupId: 'account',
    sectionId: 'profile',
    anchorId: 'settings-profile',
    title: 'Logout',
    description: 'Sign out from this device only',
    keywords: ['logout', 'sign out', 'signout', 'exit'],
    aliases: ['log off', 'switch account'],
    ownerOnly: false,
  },
  {
    id: 'profile-delete-account',
    groupId: 'account',
    sectionId: 'profile',
    anchorId: 'settings-profile',
    title: 'Delete Quiker ERP Account',
    description: 'Permanently delete your login, profile & solo-owned workspaces',
    keywords: ['delete', 'account', 'permanent', 'remove', 'close', 'danger'],
    aliases: ['delete profile', 'erase account', 'remove login'],
    ownerOnly: false,
  },

  // 2. Security & Access (Owner — Device Lock & Passcode moved to Account & Profile)
  {
    id: 'security-workers',
    groupId: 'security',
    sectionId: 'settings-security',
    anchorId: 'settings-security',
    title: 'Workers, IDs & Passwords',
    description: 'Create worker IDs, usernames, passwords & store permissions',
    keywords: ['worker', 'staff', 'employee', 'id', 'username', 'password', 'permission', 'role'],
    aliases: ['cashier', 'manager', 'team', 'add staff', 'manage workers'],
    ownerOnly: true,
    strictOwnerRole: true,
  },
  {
    id: 'security-audit-stream',
    groupId: 'security',
    sectionId: 'settings-security',
    anchorId: 'settings-security',
    title: 'Live Audit Stream (ON/OFF)',
    description: 'Pause or resume the activity audit stream on this device',
    keywords: ['audit', 'stream', 'activity', 'log', 'history', 'tracking'],
    aliases: ['audit trail', 'activity log'],
    ownerOnly: true,
  },
  {
    id: 'security-clear-audit',
    groupId: 'security',
    sectionId: 'settings-security',
    anchorId: 'settings-security',
    title: 'Delete Live Audit Stream Data',
    description: 'Permanently clear stored live audit logs',
    keywords: ['clear', 'delete', 'audit', 'logs', 'history'],
    aliases: ['wipe logs', 'reset audit'],
    ownerOnly: true,
    strictOwnerRole: true,
  },

  // 3. Business & Workspace (Owner)
  {
    id: 'biz-manage-shortcuts',
    groupId: 'business',
    sectionId: 'settings-business-workspace',
    anchorId: 'settings-business-workspace',
    title: 'Manage Business, Branches & Workspace',
    description: 'Open Business overview, full Branch CRUD, Export Config, Archive & Delete pages',
    keywords: ['manage', 'business', 'branch', 'workspace', 'archive', 'delete', 'export', 'config', 'json'],
    aliases: ['manage branches', 'manage workspace', 'delete workspace', 'multi business', 'export config'],
    ownerOnly: true,
  },
  {
    id: 'biz-switch-add',
    groupId: 'business',
    sectionId: 'settings-business-workspace',
    anchorId: 'settings-business-workspace',
    title: 'Your Businesses & Add Business',
    description: 'Switch between businesses or launch the onboarding wizard to add a new business',
    keywords: ['business', 'add', 'create', 'new', 'switch'],
    aliases: ['all businesses', 'new shop', 'second store'],
    ownerOnly: true,
  },
  {
    id: 'biz-name',
    groupId: 'business',
    sectionId: 'settings-shop-profile',
    anchorId: 'settings-shop-profile',
    title: 'Business & Shop Name',
    description: 'Canonical business name editor (updates store branding, bills & receipts)',
    keywords: ['business', 'name', 'rename', 'workspace', 'shop'],
    aliases: ['dukaan name', 'store name', 'shop name', 'business name'],
    ownerOnly: true,
  },
  {
    id: 'biz-type',
    groupId: 'business',
    sectionId: 'settings-business-workspace',
    anchorId: 'settings-business-workspace',
    title: 'Change Primary Business Type',
    description: 'Preview impact and switch business type without losing data',
    keywords: ['business', 'type', 'category', 'dairy', 'kirana', 'retail', 'custom'],
    aliases: ['shop type', 'change type'],
    ownerOnly: true,
  },
  {
    id: 'biz-categories',
    groupId: 'business',
    sectionId: 'settings-business-workspace',
    anchorId: 'settings-business-workspace',
    title: 'Product Categories',
    description: 'Add custom categories or archive unused ones',
    keywords: ['categories', 'category', 'add', 'archive', 'custom'],
    aliases: ['product groups', 'item category'],
    ownerOnly: true,
  },
  {
    id: 'biz-modules',
    groupId: 'business',
    sectionId: 'settings-business-workspace',
    anchorId: 'settings-business-workspace',
    title: 'Inventory & Business Modules',
    description: 'Enable or disable inventory and business modules',
    keywords: ['modules', 'features', 'inventory', 'enable', 'disable', 'toggle'],
    aliases: ['feature flags', 'turn off module'],
    ownerOnly: true,
  },
  {
    id: 'biz-branches',
    groupId: 'business',
    sectionId: 'settings-business-workspace',
    anchorId: 'settings-business-workspace',
    title: 'Branches',
    description: 'View branches and open Manage Branches for Add, Edit, Set Default & Archive',
    keywords: ['branch', 'branches', 'warehouse', 'dark store', 'outlet', 'location'],
    aliases: ['add branch', 'new branch', 'godown', 'edit branch'],
    ownerOnly: true,
  },
  {
    id: 'biz-member-invite',
    groupId: 'business',
    sectionId: 'settings-business-workspace',
    anchorId: 'settings-business-workspace',
    title: 'Generate Member Invitation Token',
    description: 'Invite a manager, cashier or inventory worker via one-time token',
    keywords: ['invite', 'invitation', 'token', 'member', 'staff', 'email', 'join'],
    aliases: ['share invite', 'invite code'],
    ownerOnly: true,
  },
  {
    id: 'biz-join-workspace',
    groupId: 'business',
    sectionId: 'settings-business-workspace',
    anchorId: 'settings-join-workspace',
    title: 'Join Workspace by Invite Token',
    description: 'Accept a one-time invitation token to join another active business workspace',
    keywords: ['join', 'workspace', 'invite', 'token', 'business', 'accept'],
    aliases: ['join business', 'invite code', 'shamil', 'आमंत्रण', 'सामील'],
    ownerOnly: true,
  },
  {
    id: 'tax-gst-settings',
    groupId: 'business',
    sectionId: 'settings-tax-invoice',
    anchorId: 'settings-tax-invoice',
    title: 'GST & Tax Settings (GSTIN, Pricing, Rounding, HSN/SAC)',
    description: 'GST registration, GSTIN format check, state code, inclusive/exclusive pricing & rounding',
    keywords: ['gst', 'gstin', 'tax', 'cgst', 'sgst', 'igst', 'hsn', 'sac', 'rounding', 'inclusive', 'exclusive'],
    aliases: ['tax settings', 'gst number', 'kar', 'जीएसटी', 'कर'],
    ownerOnly: true,
  },
  {
    id: 'tax-invoice-settings',
    groupId: 'business',
    sectionId: 'settings-tax-invoice',
    anchorId: 'settings-tax-invoice',
    title: 'Invoice Settings (Prefix, Format, Paper Size, Terms)',
    description: 'Invoice prefix, numbering format, financial year, 58mm/80mm/A4 & display toggles',
    keywords: ['invoice', 'prefix', 'numbering', 'sequence', 'paper size', 'thermal', 'a4', 'terms', 'financial year'],
    aliases: ['bill format', 'pavti', 'bil', 'पावती', 'बिल'],
    ownerOnly: true,
  },
  {
    id: 'tax-invoice-preview',
    groupId: 'business',
    sectionId: 'settings-tax-invoice',
    anchorId: 'settings-tax-invoice',
    title: 'Invoice Preview (Thermal & A4)',
    description: 'Live sample preview with CGST+SGST or IGST breakdown (not a tax invoice)',
    keywords: ['invoice', 'preview', 'sample', 'thermal', 'a4', 'receipt', 'upi', 'qr'],
    aliases: ['bill preview', 'sample bill'],
    ownerOnly: true,
  },
  {
    id: 'shop-branding-profile',
    groupId: 'business',
    sectionId: 'settings-shop-profile',
    anchorId: 'settings-shop-profile',
    title: 'Shop Profile, Logo & Bill Branding',
    description: 'Logo, shop name, tagline, phone, UPI ID, address, state, PIN, FSSAI & bill footer',
    keywords: [
      'shop', 'logo', 'branding', 'bill', 'receipt', 'tagline', 'phone', 'upi', 'qr',
      'address', 'city', 'state', 'pincode', 'pin', 'fssai', 'license', 'footer',
    ],
    aliases: ['bill header', 'invoice header', 'shop address', 'maharashtra', 'state catalogue', 'dukaan'],
    ownerOnly: true,
  },
  {
    id: 'shop-online-store',
    groupId: 'business',
    sectionId: 'settings-shop-profile',
    anchorId: 'settings-shop-profile',
    title: 'Online Customer Store & Delivery ETA',
    description: 'Open or close the online store and set live delivery time promise',
    keywords: ['online', 'store', 'ecommerce', 'open', 'close', 'delivery', 'eta', 'time', 'minutes'],
    aliases: ['shop open', 'shop closed', 'delivery time', 'quick commerce'],
    ownerOnly: true,
  },
  {
    id: 'notif-alerts',
    groupId: 'business',
    sectionId: 'notifications',
    anchorId: 'settings-notifications',
    title: 'Notifications & Reminders',
    description: 'Low stock, expiry/FEFO, daily sales, payment & renewal alerts via Email or WhatsApp',
    keywords: [
      'notifications', 'alerts', 'reminders', 'low stock', 'expiry', 'fefo',
      'daily sales', 'payment', 'udhar', 'renewal', 'subscription', 'email', 'whatsapp',
    ],
    aliases: ['sms', 'alert settings', 'bell'],
    ownerOnly: true,
  },

  // 4. Preferences & Appearance (All)
  {
    id: 'pref-theme',
    groupId: 'preferences',
    sectionId: 'settings-preferences',
    anchorId: 'settings-preferences',
    title: 'App & Website Theme (4 Themes)',
    description: 'Switch between Emerald Dark, Emerald Light, Sunset Amber & Classic Mono',
    keywords: ['theme', 'dark', 'light', 'color', 'appearance', 'emerald', 'amber', 'sunset', 'mono'],
    aliases: ['dark mode', 'light mode', 'display', 'ui theme'],
    ownerOnly: false,
  },
  {
    id: 'pref-language',
    groupId: 'preferences',
    sectionId: 'settings-preferences',
    anchorId: 'settings-preferences',
    title: 'App Language (Roadmap)',
    description: 'English active now — Hindi, Marathi & regional languages planned',
    keywords: ['language', 'locale', 'english', 'hindi', 'marathi', 'regional', 'translation'],
    aliases: ['bhasha', 'i18n', 'gujarati', 'tamil', 'telugu'],
    ownerOnly: false,
  },
  {
    id: 'pref-support',
    groupId: 'preferences',
    sectionId: 'settings-preferences',
    anchorId: 'settings-preferences',
    title: 'Help & Support Form',
    description: 'Report an issue or contact the Quiker ERP support desk',
    keywords: ['help', 'support', 'contact', 'ticket', 'issue', 'bug', 'report'],
    aliases: ['customer care', 'helpdesk'],
    ownerOnly: false,
  },

  // 5. POS & Device Tools (All; extras for Owner)
  {
    id: 'pos-shake-scanner',
    groupId: 'pos-tools',
    sectionId: 'settings-pos-tools',
    anchorId: 'settings-pos-tools',
    title: 'Shake to Open Scanner',
    description: 'Shake your mobile device to launch the barcode scanner',
    keywords: ['shake', 'scanner', 'barcode', 'motion', 'sensor', 'camera'],
    aliases: ['shake phone', 'quick scan'],
    ownerOnly: false,
  },
  {
    id: 'pos-test-shake',
    groupId: 'pos-tools',
    sectionId: 'settings-pos-tools',
    anchorId: 'settings-pos-tools',
    title: 'Test Shake Scanner',
    description: 'Trigger the global billing scanner to verify shake behaviour',
    keywords: ['test', 'shake', 'scanner', 'barcode'],
    aliases: ['try scanner'],
    ownerOnly: true,
  },
  {
    id: 'pos-vibration',
    groupId: 'pos-tools',
    sectionId: 'settings-pos-tools',
    anchorId: 'settings-pos-tools',
    title: 'Vibration Feedback (Haptics)',
    description: 'Turn touch and scan vibration feedback ON or OFF',
    keywords: ['vibration', 'haptic', 'haptics', 'feedback', 'buzz'],
    aliases: ['vibrate', 'touch feedback'],
    ownerOnly: false,
  },
  {
    id: 'pos-haptic-intensity',
    groupId: 'pos-tools',
    sectionId: 'settings-pos-tools',
    anchorId: 'settings-pos-tools',
    title: 'Vibration Intensity & Custom Duration',
    description: 'Light, Medium, Strong or Custom (5–120 ms) plus test button',
    keywords: ['intensity', 'duration', 'custom', 'ms', 'light', 'medium', 'strong', 'test', 'vibration'],
    aliases: ['haptic strength'],
    ownerOnly: true,
  },

  // 6. Data & Cloud Sync (Sync: All, Data/Photos: Owner)
  {
    id: 'sync-offline-status',
    groupId: 'data-sync',
    sectionId: 'settings-sync',
    anchorId: 'settings-sync',
    title: 'Online / Offline Status & Sync Now',
    description: 'Inspect pending offline queue actions and trigger manual cloud sync',
    keywords: ['sync', 'offline', 'online', 'cloud', 'queue', 'pending', 'database'],
    aliases: ['force sync', 'upload pending'],
    ownerOnly: false,
  },
  {
    id: 'data-product-photos',
    groupId: 'data-sync',
    sectionId: 'settings-data',
    anchorId: 'settings-data',
    title: 'Product Photo Database',
    description: 'Audit and update product packshot images',
    keywords: ['product', 'photo', 'image', 'packshot', 'database', 'gallery'],
    aliases: ['product pictures'],
    ownerOnly: true,
  },
  {
    id: 'data-category-photos',
    groupId: 'data-sync',
    sectionId: 'settings-data',
    anchorId: 'settings-data',
    title: 'Category Photos & Custom URLs',
    description: 'Update category images for E-Commerce & POS',
    keywords: ['category', 'photos', 'images', 'url', 'ecommerce'],
    aliases: ['category icon'],
    ownerOnly: true,
  },
  {
    id: 'data-brand-logos',
    groupId: 'data-sync',
    sectionId: 'settings-data',
    anchorId: 'settings-data',
    title: 'Brand Master & Logos',
    description: 'Manage brand logos, priority order & E-Commerce visibility',
    keywords: ['brand', 'logo', 'master', 'priority', 'visibility'],
    aliases: ['brand images'],
    ownerOnly: true,
  },
  {
    id: 'data-image-health',
    groupId: 'data-sync',
    sectionId: 'settings-data',
    anchorId: 'settings-data',
    title: 'Product Image Health',
    description: 'Fix missing, broken or non-square product photos',
    keywords: ['image', 'health', 'missing', 'broken', 'fix', 'audit'],
    aliases: ['bad images', 'broken photos'],
    ownerOnly: true,
  },
  {
    id: 'data-barcode-integrations',
    groupId: 'data-sync',
    sectionId: 'settings-data',
    anchorId: 'settings-data',
    title: 'Barcode Database & API Integrations',
    description: 'Configure universal barcode providers, quotas, cache & unknown barcodes',
    keywords: ['barcode', 'api', 'integrations', 'openfoodfacts', 'wikidata', 'fda', 'isbn', 'gtin'],
    aliases: ['barcode engine', 'external catalog'],
    ownerOnly: true,
  },
  {
    id: 'data-backup-restore',
    groupId: 'data-sync',
    sectionId: 'settings-data',
    anchorId: 'settings-data',
    title: 'Backup & Restore (JSON)',
    description: 'Download or restore this device’s local shop data backup',
    keywords: ['backup', 'restore', 'json', 'export', 'import', 'download', 'data'],
    aliases: ['local backup', 'recover data'],
    ownerOnly: true,
  },

  // 7. Help, Legal & About (About/Updates: Owner, Legal/Privacy: All)
  {
    id: 'about-check-updates',
    groupId: 'help-legal',
    sectionId: 'settings-about',
    anchorId: 'settings-about',
    title: 'Check for App Updates',
    description: 'Verify whether a newer Quiker ERP version or APK is available',
    keywords: ['update', 'updates', 'version', 'check', 'build', 'latest'],
    aliases: ['upgrade app', 'new version'],
    ownerOnly: true,
  },
  {
    id: 'about-download-apk',
    groupId: 'help-legal',
    sectionId: 'settings-about',
    anchorId: 'settings-about',
    title: 'Download / Install Official APK',
    description: 'Install the official Quiker ERP Android application',
    keywords: ['apk', 'android', 'download', 'install', 'app'],
    aliases: ['mobile app', 'phone install'],
    ownerOnly: true,
  },
  {
    id: 'about-store-info',
    groupId: 'help-legal',
    sectionId: 'settings-about',
    anchorId: 'settings-about',
    title: 'Version & Active Store Info',
    description: 'Current app version, branding and active store details',
    keywords: ['version', 'active store', 'code', 'info', 'about'],
    aliases: ['store code', 'app info'],
    ownerOnly: true,
  },
  {
    id: 'privacy-permissions',
    groupId: 'help-legal',
    sectionId: 'settings-privacy',
    anchorId: 'settings-privacy',
    title: 'App Permissions & Consent Manager',
    description: 'Review or update Camera & Notification permissions',
    keywords: ['permissions', 'consent', 'camera', 'notification', 'access'],
    aliases: ['camera permission', 'allow camera'],
    ownerOnly: false,
  },
  {
    id: 'privacy-policy',
    groupId: 'help-legal',
    sectionId: 'settings-privacy',
    anchorId: 'settings-privacy',
    title: 'Privacy Policy',
    description: 'Data protection, RLS isolation & device usage disclosure',
    keywords: ['privacy', 'policy', 'data', 'rls', 'legal'],
    aliases: ['data privacy'],
    ownerOnly: false,
  },
  {
    id: 'privacy-terms',
    groupId: 'help-legal',
    sectionId: 'settings-privacy',
    anchorId: 'settings-privacy',
    title: 'Terms & Conditions',
    description: 'Play Store app license, GST & counter billing terms',
    keywords: ['terms', 'conditions', 'license', 'legal', 'agreement'],
    aliases: ['tos', 't&c'],
    ownerOnly: false,
  },
  {
    id: 'privacy-data-deletion',
    groupId: 'help-legal',
    sectionId: 'settings-privacy',
    anchorId: 'settings-privacy',
    title: 'Account & Data Deletion Policy',
    description: 'Policy describing how store & worker data can be deleted',
    keywords: ['deletion', 'policy', 'delete', 'data', 'account', 'legal'],
    aliases: ['remove data policy'],
    ownerOnly: false,
  },
  {
    id: 'privacy-about',
    groupId: 'help-legal',
    sectionId: 'settings-privacy',
    anchorId: 'settings-privacy',
    title: 'About Quiker ERP',
    description: 'App version and Android package details',
    keywords: ['about', 'quiker', 'erp', 'package', 'version'],
    aliases: ['app details'],
    ownerOnly: false,
  },
] as const;

export const getVisibleGroups = (access: SettingsAccess): SettingsGroupDefinition[] => {
  return SETTINGS_GROUPS.filter((g) => !g.ownerOnly || access.isOwner)
    .map((g) => ({
      ...g,
      sections: g.sections.filter((s) => !s.ownerOnly || access.isOwner),
    }))
    .filter((g) => g.sections.length > 0);
};

export const findGroupBySectionAnchor = (
  groups: readonly SettingsGroupDefinition[],
  rawHash: string
): { group: SettingsGroupDefinition; section?: SettingsSectionRef; highlightAnchor?: string } | null => {
  const clean = rawHash.replace(/^#/, '').trim();
  if (!clean) return null;

  // Sub-section deep-link aliases inside relocated / composite groups
  const SUB_ANCHOR_MAP: Record<
    string,
    { sectionId: string; highlightAnchor: string; requiresOwner?: boolean }
  > = {
    'settings-device-lock': {
      sectionId: 'profile',
      highlightAnchor: 'settings-device-lock',
      requiresOwner: true,
    },
    'settings-join-workspace': {
      sectionId: 'settings-business-workspace',
      highlightAnchor: 'settings-join-workspace',
      requiresOwner: true,
    },
  };

  const subAlias = SUB_ANCHOR_MAP[clean];
  if (subAlias) {
    if (subAlias.requiresOwner && !groups.some((g) => g.id === 'security')) {
      return null;
    }
    for (const group of groups) {
      const sec = group.sections.find((s) => s.sectionId === subAlias.sectionId);
      if (sec) return { group, section: sec, highlightAnchor: subAlias.highlightAnchor };
    }
    return null;
  }

  for (const group of groups) {
    if (clean === `group-${group.id}` || clean === group.id) {
      return { group, section: group.sections[0], highlightAnchor: group.sections[0]?.anchorId };
    }
    const sec = group.sections.find(
      (s) => s.anchorId === clean || s.sectionId === clean
    );
    if (sec) return { group, section: sec, highlightAnchor: sec.anchorId };
  }
  return null;
};
