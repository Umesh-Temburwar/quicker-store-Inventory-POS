import { PLATFORM_BRANDING } from '../../config/branding';

export type LegalDocKey = 'privacy' | 'terms' | 'data-deletion' | 'about';

export interface PermissionDisclosureItem {
  id: 'camera' | 'microphone' | 'notifications' | 'storage' | 'biometric' | 'network';
  title: string;
  androidPermission: string;
  requiredLabel: 'Optional' | 'Essential';
  summary: string;
  usage: string;
}

export const PLAY_STORE_APP_META = {
  appName: 'Quiker ERP',
  storeBrand: 'Quiker ERP',
  packageId: 'com.yogeshwari.dairyinventory',
  versionName: '1.0.5',
  versionCode: 6,
  developerName: 'Quiker ERP Systems',
  supportEmail: 'yogeshwaridairy9896@gmail.com',
  supportPhone: '+91 88560 87984',
  websiteUrl: 'https://quicker-store.vercel.app',
  lastUpdated: 'December 20, 2026',
} as const;

export const PERMISSION_DISCLOSURES: readonly PermissionDisclosureItem[] = [
  {
    id: 'camera',
    title: 'Camera Access',
    androidPermission: 'android.permission.CAMERA',
    requiredLabel: 'Optional',
    summary: 'Scan product barcodes, batch QR labels, and capture product catalog images.',
    usage: 'Activated only when you open the POS Scanner, Barcode Lookup, or Product Photo capture. No background photos or videos are ever recorded.',
  },
  {
    id: 'microphone',
    title: 'Microphone Access',
    androidPermission: 'android.permission.RECORD_AUDIO',
    requiredLabel: 'Optional',
    summary: 'Use voice input to add products and fill stock or billing details faster.',
    usage: 'Activated only when you tap a Microphone button for voice product entry. No background audio is ever recorded or stored.',
  },
  {
    id: 'notifications',
    title: 'Notifications & Order Alarms',
    androidPermission: 'android.permission.POST_NOTIFICATIONS',
    requiredLabel: 'Optional',
    summary: 'Receive real-time alerts for incoming online orders and expiring stock batches.',
    usage: 'Used solely for store counter operations (new order chime/alerts and FEFO batch expiry reminders). Never used for third-party promotional spam.',
  },
  {
    id: 'storage',
    title: 'Local Offline Storage & Cache',
    androidPermission: 'App Internal Storage',
    requiredLabel: 'Essential',
    summary: 'Keep offline POS bills, active theme/language preferences, and queued sync actions safe.',
    usage: 'Stored privately inside your browser/app sandbox so counter billing keeps working during brief internet drops.',
  },
  {
    id: 'biometric',
    title: 'Fingerprint / Device Biometric Lock',
    androidPermission: 'Device WebAuthn / Biometric Prompt',
    requiredLabel: 'Optional',
    summary: 'Quickly unlock the POS Security Gate with your device fingerprint or screen lock.',
    usage: 'Processed strictly by Android / OS secure hardware. Biometric templates never leave your device or touch our servers.',
  },
  {
    id: 'network',
    title: 'Encrypted Cloud Sync & Network State',
    androidPermission: 'android.permission.INTERNET · ACCESS_NETWORK_STATE',
    requiredLabel: 'Essential',
    summary: 'Sync products, stock batches, sales invoices, Khata balances, and worker sessions over HTTPS.',
    usage: 'Detects online/offline connectivity and syncs your isolated store ledger with Supabase PostgreSQL over TLS.',
  },
];

export interface LegalSectionBlock {
  heading: string;
  body: string[];
  bullets?: string[];
}

export interface LegalDocumentSpec {
  key: LegalDocKey;
  title: string;
  subtitle: string;
  path: string;
  sections: LegalSectionBlock[];
}

export const LEGAL_DOCUMENTS: Record<LegalDocKey, LegalDocumentSpec> = {
  privacy: {
    key: 'privacy',
    title: 'Privacy Policy',
    subtitle: 'How Quiker — Inventory & POS Billing collects, protects, and handles store & operator data.',
    path: '/privacy',
    sections: [
      {
        heading: '1. Overview & Scope',
        body: [
          `${PLAY_STORE_APP_META.appName} (Android package: ${PLAY_STORE_APP_META.packageId}, web platform: ${PLAY_STORE_APP_META.websiteUrl}) is a business-to-business retail inventory, FEFO batch tracking, and Point-of-Sale (POS) billing application operated for shop owners and authorized store staff.`,
          'This Privacy Policy applies to both the Android application published on Google Play and the web progressive application.',
        ],
      },
      {
        heading: '2. Information We Collect & Process',
        body: [
          'We collect only the information strictly necessary to operate your store workspace, authenticate staff, generate invoices, and manage quick-commerce orders:',
        ],
        bullets: [
          'Account & Staff Credentials: Full name, email address, login username, assigned Worker ID, counter label, role permissions, and hashed Master Security PIN (SHA-256).',
          'Store Business Profile: Shop name, store code, business phone/email, physical address/PIN code, optional GSTIN, FSSAI license, UPI ID, and custom shop logo for printed receipts.',
          'Retail Operations Data: Product catalog, supplier purchases, batch expiry dates, POS invoices, return/damage logs, expense entries, Udhar Khata customer ledgers, and e-commerce fulfillment records entered by your store.',
          'Optional Customer Receipt Metadata: Customer name, phone number (when saving Khata or digital bills), and optional demographic tags entered at billing.',
          'Device & App Diagnostics: Connectivity state (online/offline queue) and local preferences (selected theme, language, sidebar layout).',
        ],
      },
      {
        heading: '3. Device Permissions & Prominent Disclosure',
        body: [
          'Runtime permissions are requested transparently only when needed for store operations:',
        ],
        bullets: [
          'Camera (CAMERA): Used exclusively to scan EAN/UPC barcodes, batch labels, and product packshots. Camera frames are processed locally for barcode recognition or uploaded only when you save a product image.',
          'Microphone (RECORD_AUDIO): Used only when you actively tap the Microphone button for voice product search or form entry. Voice audio is processed for speech-to-text and is never recorded in the background.',
          'Notifications (POST_NOTIFICATIONS): Used to deliver real-time alerts for incoming online orders and near-expiry inventory batches.',
          'Biometric Verification: Optional POS screen unlock uses your device hardware WebAuthn/biometric API; biometric data is never accessible to or stored by Quiker.',
        ],
      },
      {
        heading: '4. Data Security, Isolation & Sharing',
        body: [
          'All communication between the app and cloud servers (Supabase PostgreSQL, Auth, and Express APIs) uses HTTPS/TLS encryption in transit.',
          'Each registered store operates inside an isolated workspace enforced by PostgreSQL Row-Level Security (RLS) and server-side role checks.',
          'We do NOT sell, rent, or trade your store or customer data, and we do NOT embed third-party advertising SDKs or behavioral ad trackers.',
        ],
      },
      {
        heading: '5. Data Retention & Deletion Rights',
        body: [
          'Store owners may manage or remove worker accounts, clear audit stream logs from Settings, or request full store and account deletion at any time using our Data Deletion page (/data-deletion).',
          'Upon verified deletion request, active account credentials and personal records are permanently deleted within 7 to 30 days, except where minimal invoice records must be retained by the merchant or law for statutory GST/tax compliance.',
        ],
      },
      {
        heading: '6. Age Requirement & Contact',
        body: [
          'This application is intended for retail shop owners and authorized store personnel aged 18 and above, and is not directed to children.',
          `Privacy inquiries or complaints may be sent to ${PLAY_STORE_APP_META.supportEmail} or via WhatsApp/Phone at ${PLAY_STORE_APP_META.supportPhone}.`,
        ],
      },
    ],
  },
  terms: {
    key: 'terms',
    title: 'Terms & Conditions',
    subtitle: 'Terms governing use of Quiker — Inventory & POS Billing across Android and Web.',
    path: '/terms',
    sections: [
      {
        heading: '1. Acceptance of Terms',
        body: [
          `By installing, accessing, or registering a store account on ${PLAY_STORE_APP_META.appName}, you agree to be bound by these Terms & Conditions and our Privacy Policy.`,
        ],
      },
      {
        heading: '2. Store Owner & Worker Accounts',
        body: [
          'The Store Owner is responsible for safeguarding owner credentials, Master Security PINs, and any Worker IDs/passwords provisioned for counter cashiers, inventory staff, packers, or store managers.',
          'You agree to provide accurate business details and revoke access immediately whenever a staff member leaves your store.',
        ],
      },
      {
        heading: '3. Billing, GST, FEFO & Statutory Compliance',
        body: [
          'Quiker provides automated POS calculations, thermal/A4 invoice printing, FEFO (First Expiry First Out) batch ordering, and Tally/Excel exports as productivity tools.',
          'The merchant remains solely responsible for verifying tax/GST rates, HSN codes, FSSAI licensing, MRP compliance, physical batch expiry inspection, and statutory tax filings applicable under Indian law.',
        ],
      },
      {
        heading: '4. Offline Queue & Cloud Availability',
        body: [
          'While offline POS mode queues bills locally when connectivity drops, timely cloud synchronization requires an active internet connection.',
          'We strive for high uptime across Supabase and API services but do not guarantee uninterrupted availability during third-party network or infrastructure outages.',
        ],
      },
      {
        heading: '5. Acceptable Use & Restrictions',
        body: [
          'You may not attempt to bypass authentication, reverse-engineer security checks, probe unauthorized store records, or use the platform for unlawful commerce.',
        ],
      },
      {
        heading: '6. Governing Law & Support',
        body: [
          'These terms are governed by the laws of India. For disputes, licensing questions, or operational support, contact our support desk before initiating legal proceedings.',
          `Support Email: ${PLAY_STORE_APP_META.supportEmail} | Phone: ${PLAY_STORE_APP_META.supportPhone}`,
        ],
      },
    ],
  },
  'data-deletion': {
    key: 'data-deletion',
    title: 'Account & Data Deletion',
    subtitle: 'How to permanently delete your store account, worker logins, and business data.',
    path: '/data-deletion',
    sections: [
      {
        heading: '1. In-App Self-Service Controls',
        body: [
          'Store Owners already have immediate deletion controls inside the signed-in application:',
        ],
        bullets: [
          'Worker Accounts: Open Settings → Manage Workers to deactivate or permanently delete any Worker ID and revoke counter login access immediately.',
          'Audit Stream Logs: Open Settings → Delete Live Audit Stream Data to clear admin activity logs.',
          'Products & Drafts: Individual catalog items, promotional banners, and draft entries can be removed directly inside Inventory Management.',
        ],
      },
      {
        heading: '2. Full Store & Account Deletion Request',
        body: [
          'To permanently delete your entire Shop Owner account, registered store workspace, authentication credentials, and associated cloud data without installing or opening the app:',
        ],
        bullets: [
          `Send an email to ${PLAY_STORE_APP_META.supportEmail} with subject "Account Deletion Request" from your registered Shop Owner email address, including your Store Code and Store Name.`,
          `Alternatively, message ${PLAY_STORE_APP_META.supportPhone} on WhatsApp from your registered store phone number.`,
          'We verify ownership via your registered email/phone before executing permanent deletion so unauthorized parties cannot delete your store.',
        ],
      },
      {
        heading: '3. Deletion Timeline & Data Scope',
        body: [
          'Once ownership is verified, your Supabase Auth login, owner/worker profiles, store settings, uploaded product/logo images, inventory batches, Khata records, and audit entries are deleted within 7 business days (and no later than 30 days across encrypted backups).',
          'Please export any GST/Tally/CSV invoices you need for statutory tax retention before requesting full workspace deletion, as deletion cannot be undone.',
        ],
      },
    ],
  },
  about: {
    key: 'about',
    title: 'About App & Permissions',
    subtitle: 'Technical overview, store architecture, and transparent device permission summary.',
    path: '/about',
    sections: [
      {
        heading: '1. Application Identity',
        body: [
          `Application: ${PLAY_STORE_APP_META.appName}`,
          `Version: v${PLAY_STORE_APP_META.versionName} (Build ${PLAY_STORE_APP_META.versionCode})`,
          `Android Package ID: ${PLAY_STORE_APP_META.packageId}`,
          'Platform Type: Multi-Store Retail Inventory, FEFO Batch Expiry Control, POS Counter Billing & Quick-Commerce Store Partner Platform.',
        ],
      },
      {
        heading: '2. Key Operational Capabilities',
        body: [
          'Built for dairy counters, kirana shops, supermarkets, and multi-counter retail stores needing reliable daily execution:',
        ],
        bullets: [
          'Fast POS counter billing with Cash, UPI QR, Split Payment, Udhar Khata, and thermal/A4 PDF receipts branded with your own shop name and logo.',
          'FEFO (First Expiry First Out) batch deduction and automated near-expiry alerts.',
          'Camera & USB barcode scanning plus supplier PDF/Tally stock import.',
          'Scoped Worker IDs & individual counter logins protected by a Master Security PIN.',
        ],
      },
      {
        heading: '3. Complete Permission Transparency',
        body: [
          'Below is every permission declared by the Android & Web app and why it exists:',
        ],
        bullets: PERMISSION_DISCLOSURES.map(
          (p) => `${p.title} (${p.androidPermission} • ${p.requiredLabel}): ${p.summary}`
        ),
      },
    ],
  },
};
