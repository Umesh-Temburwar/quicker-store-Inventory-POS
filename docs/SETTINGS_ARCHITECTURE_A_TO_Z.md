# Quiker ERP — Complete Settings Architecture (A to Z)

> Purpose: Copy-paste this entire document into ChatGPT (or any architect/designer) to cleanly redesign, deduplicate, and restructure the **Settings** module of **Quiker ERP** (React + TypeScript + Vite + Capacitor Android + Supabase PostgreSQL + Express API).
>
> Everything below reflects the **actual live codebase** as of Phase 117.

---

## 1. High-Level Entry Points & Navigation Shell

Settings is mounted inside `src/App.tsx` (`MainContent`) when `activeView === 'settings'`:

| Entry Point | File | Access Rule |
|---|---|---|
| Top Navbar → Profile Dropdown → **Settings** | `src/components/Navbar.tsx` | `canAccessView('settings', userAccess)` |
| Left Sidebar → Pinned footer → **Settings** | `src/components/Sidebar.tsx` | `canAccessView('settings', userAccess)` |
| Mobile Drawer → Pinned footer → **Settings** | `src/components/Sidebar.tsx` | `canAccessView('settings', userAccess)` |
| Manage Business / Branches / Workspace → **All Settings** / Back | `src/components/Workspaces/Manage*.tsx` | Owners |
| Legacy modal trigger (`isSettingsOpen`) | `src/App.tsx` → `SupabaseConfigModal.tsx` | Legacy DB/Shake modal (still wired separately in `App.tsx`) |

### Props passed from `src/App.tsx` to `<SettingsPage />`
```ts
<SettingsPage
  onOpenChangePasscode={() => setIsChangePasscodeOpen(true)}
  onOpenPhotoDatabase={() => setIsPhotoDatabaseOpen(true)}
  onOpenCategoryPhotos={() => setIsCategoryPhotosOpen(true)}
  onOpenBrandLogos={() => setIsBrandLogosOpen(true)}
  onOpenWorkerManager={() => setIsWorkerManagerOpen(true)}
  onOpenImageHealth={() => setActiveView('image-health')}
  onOpenAppDownload={() => setIsAppDownloadOpen(true)}
  onCheckAppUpdate={() => checkNow(true)}
  isCheckingAppUpdate={isCheckingAppUpdate}
/>
```

### Layout Mechanism (One-Section-at-a-Time Viewer)
- File: `src/components/Settings/SettingsSectionIndex.tsx`
- On render, `useSettingsSectionNav(contentRef, [isOwner])` scans DOM for all `[data-settings-section]` elements inside `div[data-settings-viewport="true"]`.
- **Desktop (`lg:`+):** Sticky left rail (`15rem`) listing each section label + right content panel.
- **Mobile/Tablet (`< lg`):** Sticky horizontal pill chip strip beneath the Settings header (`Sync` button).
- **Visibility CSS (`buildSettingsPanelStyles`):** Hides every `[data-settings-section]` via `display: none` except the active one, animating it in from the right (`settings-panel-in`, 240ms).
- **NOTE (Architectural quirk):** Because sections are collected dynamically via DOM attribute scanning, any section component missing `data-settings-section` (or rendered inside a wrapper) affects tab discovery. Currently `NotificationPreferencesSection` uses a wrapper `<div data-settings-section="notifications">` around `<SettingSection>` (which has no `anchorId`), while `BusinessSettingsSection` supplies `anchorId="settings-business-workspace"` directly.

---

## 2. File Inventory (All Settings-Related Files)

### UI Components (`src/components/Settings/`)
1. `SettingsPage.tsx` (~1,780 lines) — Main container + Profile, Security, Cloud Sync, Preferences, Shop Profile & Branding & Online Store, POS Tools & Haptics, About/Updates, Privacy/Terms, Data & Photos, and Delete Account modal.
2. `SettingsPrimitives.tsx` — Reusable `SettingSection`, `ToggleSwitch`, `SettingRow`, `SegmentedControl`.
3. `SettingsSectionIndex.tsx` — Dynamic tab collector (`useSettingsSectionNav`), CSS generator (`buildSettingsPanelStyles`), and rail/chip strip UI.
4. `BusinessSettingsSection.tsx` — Owner-only section for **Manage Business / Manage Branches / Manage** buttons, workspace quick links, business name, business type change (non-destructive), custom categories, inventory/business modules checkboxes, branch creation, and staff invite token generator.
5. `NotificationPreferencesSection.tsx` — Owner-only toggles for alerts & delivery channels.
6. `DataBackupRestore.tsx` — Device-level local JSON backup download & restore preview/confirm (overwrites `localStorage` keys prefixed `yd_u_${user.id}_`).
7. `ChangeMasterPasscodeModal.tsx` — Modal to set/change the user's numeric Master Passcode PIN (1–16 digits).
8. `SupabaseConfigModal.tsx` — Legacy modal for custom Supabase URL/key override, SQL schema copy, passcode shortcut, shake-to-scan toggle, and sample data reset.

### Separate Workspace Pages Linked From Settings
1. `src/components/Workspaces/ManageBusinessPage.tsx` (`activeView = 'manage-business'`) — Business summary card + section shortcut grid (redirects to `settings`, `billing`, or `manage-workspace`) + Danger Zone links.
2. `src/components/Workspaces/ManageBranchesPage.tsx` (`activeView = 'manage-branches'`) — Stats + full CRUD modals for **Add Branch**, **Edit Branch**, **Set Default**, **Archive Branch**, and **Open Branch**.
3. `src/components/Workspaces/ManageWorkspacePage.tsx` (`activeView = 'manage-workspace'`) — Overview, preferences checkboxes (note: currently uncontrolled UI checkboxes!), live data summary counts (`products`, `sales`, `invoices`, `workers`), quick actions, Export Config JSON, **Archive Workspace**, and **Delete Workspace Permanently** (with exact workspace code confirmation).
4. `src/components/Workspaces/WorkspacesPage.tsx` — All businesses card grid + Join via Invite Token modal + Add New Business wizard trigger (also links to Manage Business / Branches / Manage).

### External Modals & Views Triggered From Settings
- `ChangeMasterPasscodeModal` (`src/components/Settings/ChangeMasterPasscodeModal.tsx`)
- `WorkerManagerModal` (`src/components/Admin/WorkerManagerModal.tsx`)
- `ProductImageManagerModal` (`src/components/Admin/ProductImageManagerModal.tsx`)
- `CategoryPhotoManagerModal` (`src/components/Admin/CategoryPhotoManagerModal.tsx`)
- `BrandLogoManagerModal` (`src/components/Admin/BrandLogoManagerModal.tsx`)
- `ImageHealthView` (`activeView = 'image-health'`, `src/components/Admin/ImageHealthView.tsx`)
- `AppDownloadModal` (`src/components/Common/AppDownloadModal.tsx`)
- `AppUpdateModal` (via `useAppUpdate` in `src/services/appUpdateService.ts`)
- `PermissionsConsentModal` (via event `OPEN_PERMISSIONS_MODAL_EVENT` in `src/components/Legal/legalModalsBridge.ts`)
- `LegalDocModal` (via event `OPEN_LEGAL_DOC_EVENT` in `src/components/Legal/legalModalsBridge.ts`, content in `playStoreLegalContent.ts`)
- `SupportPage` (`activeView = 'support'`)
- `BillingSubscriptionView` (`activeView = 'billing'`) — **Not currently inside Settings tabs** (accessed from Sidebar).

---

## 3. Role & Access Matrix (Owner vs Worker)

Computed by:
```ts
const isOwner = getEffectiveUserAccess(role, workerProfile).hasOwnerUiAccess;
// Additional checks inside SettingsPage use: role === 'Owner'
// NotificationPreferencesSection checks: workerProfile ? workerProfile.isStoreOwner : role === 'Owner'
```

| # | Section Tab (`data-settings-section`) | Index Label | Owner Sees? | Worker Sees? |
|---|---|---|---|---|
| 1 | `profile` | **Profile** | Yes | Yes |
| 2 | `settings-security` | **Security** | Yes | No |
| 3 | `notifications` | **Notifications** | Yes | No |
| 4 | `settings-business-workspace` | **Business & Workspace** | Yes | No |
| 5 | `settings-sync` | **Cloud Sync** | Yes | Yes |
| 6 | `settings-preferences` | **Preferences** | Yes | Yes |
| 7 | `settings-shop-profile` | **Shop & Online Store** | Yes | No |
| 8 | `settings-pos-tools` | **POS Tools & Haptics** | Yes | Yes (limited rows) |
| 9 | `settings-about` | **About & Updates** | Yes | No |
| 10 | `settings-privacy` | **Privacy & Terms** | Yes | Yes |
| 11 | `settings-data` | **Data & Photos** | Yes | No |

**Total top-level sections:** **11 for Owners**, **5 for Workers**.

> **Note:** In addition to these 11 sections, `SupabaseConfigModal` exists separately in `App.tsx` (12th hidden surface).

---

## 4. Complete A-to-Z Catalog of Every Setting Option (Count, State, Storage & Backend)

### Section 1: Profile (`profile`) — All Users (6 options)
| # | Option / Control | Type | Storage / Backend | Notes / Connections |
|---|---|---|---|---|
| 1.1 | **Avatar Upload / Change Photo** | File input (`image/*`) | Compressed client-side to ≤20 KB WebP/JPEG → Supabase Storage bucket `product-images/avatars/u_<uid>_<hash>.<ext>` → `auth.updateUser({ data: { avatar_url } })` → RPC `fn_update_my_profile(p_avatar_url)` → `localStorage` (`ydo_profile_avatars_v2` keyed by `uid:` & `email:`) | Updates `AuthContext.avatarUrl`, Navbar, Sidebar, Lock screen. Strictly self-scoped (Phase 115). |
| 1.2 | **Reset Profile Photo** | Button | Calls `updateProfileAvatar(null)` → `fn_update_my_profile(p_clear_avatar: true)` + Auth metadata `avatar_url: null` | Visible only when `hasCustomAvatar` is true. |
| 1.3 | **Profile Identity Display** | Read-only | `AuthContext.user`, `role`, `workerProfile.workerCode`, `workerProfile.username`, `user.email` | Currently **no inline editor** for Full Name or Mobile Number! |
| 1.4 | **Lock Counter** | Button | `AuthContext.lockSecurity()` → removes `sessionStorage['ydo_sec_session_token_v1']` | Disabled when `!passcodeReady || !masterLockEnabled`. |
| 1.5 | **Logout** | Button | `AuthContext.signOut()` (`supabase.auth.signOut({ scope: 'local' })`) + clears local store caches | Local scope keeps other devices logged in. |
| 1.6 | **Delete Quiker ERP Account** | Button + Modal | Preview: RPC `fn_get_my_account_deletion_preview()`. Delete: RPC `fn_delete_my_account_permanently(p_confirm_email)` with fallback `DELETE /api/v1/auth/account` (`supabaseAdmin.auth.admin.deleteUser`). | Requires typing exact email. Deletes solo-owned workspaces, transfers co-owned workspaces, wipes profile/memberships/device settings/`auth.users`. Clears `localStorage` & `sessionStorage`. |

---

### Section 2: Security (`settings-security`) — Owner Only (6 options)
| # | Option / Control | Type | Storage / Backend | Notes / Connections |
|---|---|---|---|---|
| 2.1 | **Master Password Lock (ON/OFF)** | Toggle | **Per-device!** Local: `ydo_sec_v3_<uid>_<deviceId>_lock_enabled`. Cloud: table `public.user_device_security_settings` via RPC `fn_save_my_device_security(p_device_id, p_lock_enabled, p_unlock_method, p_device_label)`. Device ID stored in `localStorage['quiker_device_id_v1']`. | Cannot be turned ON until a passcode hash exists (`hasConfiguredMasterPasscode()`). Shows current device label (e.g., `Chrome • Windows`). Does NOT affect other logged-in devices! |
| 2.2 | **Unlock Method** (`Password` / `Fingerprint` / `Both`) | Segmented Radio (3) | **Per-device!** Local: `ydo_sec_v3_<uid>_<deviceId>_unlock_method`. Cloud: `user_device_security_settings.master_unlock_method`. | Visible only when `masterLockEnabled === true`. Uses `isBiometricSupported()` (`src/lib/biometricAuth.ts`) for capability hint. |
| 2.3 | **Change Master Passcode** | Action Row → Modal | Opens `ChangeMasterPasscodeModal`. Saves salted SHA-256 hash to `public.profiles.master_passcode_hash` via `fn_save_my_master_passcode(...)` (shared across user's devices; does NOT overwrite other devices' lock ON/OFF). Logs to `admin_audit_logs`. | Also mirrored locally in `ydo_sec_v2_<uid>_hash` and `length`. |
| 2.4 | **Workers, IDs & Passwords** | Action Row → Modal | Opens `WorkerManagerModal`. Manages `public.store_workers` via Phase 87/91/92 RPCs (create worker, login email, Worker ID, username, password, Master PIN, permissions, delete worker). | Shown only if `onOpenWorkerManager && role === 'Owner'`. |
| 2.5 | **Live Audit Stream (ON/OFF)** | Toggle | `localStorage['ydo_live_audit_stream_enabled']` + CustomEvent `ydo_audit_stream_toggle` (`src/lib/auditStreamConfig.ts`). | **Local browser only** (not synced to Supabase!). |
| 2.6 | **Delete Live Audit Stream Data** | Button + Inline Confirm | `StoreContext.clearAdminActivities()` (deletes from `admin_audit_logs` + local cache). | Displays live count from `adminActivities.length`. |

---

### Section 3: Notifications (`notifications`) — Owner Only (7 toggles)
Component: `NotificationPreferencesSection.tsx` → `src/services/subscriptionService.ts` (Phase 94 RPC + local fallback).

| # | Option | Key | Default | Category |
|---|---|---|---|---|
| 3.1 | **Low stock alerts** | `lowStockAlerts` | boolean | Alerts |
| 3.2 | **Expiry & FEFO alerts** | `expiryAlerts` | boolean | Alerts |
| 3.3 | **Daily sales summary** | `dailySalesSummary` | boolean | Alerts |
| 3.4 | **Payment reminders** | `paymentReminders` | boolean | Alerts |
| 3.5 | **Subscription renewal reminders** | `subscriptionRenewals` | boolean | Alerts |
| 3.6 | **Email channel** | `channelEmail` | boolean | Channels |
| 3.7 | **WhatsApp channel** | `channelWhatsapp` | boolean | Channels |

**Storage:** Per-store in Supabase (Phase 94 RPC `fetchNotificationPreferences` / `saveNotificationPreferences`) with localStorage fallback.

---

### Section 4: Business & Workspace (`settings-business-workspace`) — Owner Only (10 groups)
Component: `BusinessSettingsSection.tsx` → `src/services/workspaceService.ts` + `WorkspaceContext.tsx`.

| # | Option / Block | Type | Storage / Backend | Notes / Connections |
|---|---|---|---|---|
| 4.1 | **Manage Business** | Quick Action Card | `setActiveView('manage-business')` | Available for 1-business & multi-business owners. |
| 4.2 | **Manage Branches** | Quick Action Card | `setActiveView('manage-branches')` | Shows live branch count. Opens full CRUD page. |
| 4.3 | **Manage** (Workspace) | Quick Action Card | `setActiveView('manage-workspace')` | Leads to overview, live counts, export, archive, permanent delete. |
| 4.4 | **Your Businesses / Add Business / Export Config** | 3 Buttons | `openWorkspacesPage()`, `openOnboardingWizard(false)`, `exportBusinessDataSnapshot(activeWorkspace)` (JSON download) | Quick multi-business toolbar. |
| 4.5 | **Business Name** (inline input + Save) | Text + Button | `updateBusinessSettings()` → `stores.name` + `business_settings` | **OVERLAPS** with Section 7 (`Shop Name` in `SettingsPage.tsx`)! |
| 4.6 | **Change Primary Business Type** (+ Preview Impact + Non-Destructive Confirm) | Select + Conditional Custom Input + Confirm Panel | RPC `fn_change_business_type(p_store_id, p_new_type_code, p_custom_type_name)` → updates `stores.business_type_code`, `business_settings`, logs audit entry | Preserves all products, sales, batches, customers, suppliers. |
| 4.7 | **Product Categories** (list chips + archive + add custom) | Chips + Input + Button | `business_categories` table (`addBusinessCategory`, `archiveBusinessCategory`) | Separate from global catalogue & `categories` table used by POS/E-Commerce! |
| 4.8 | **Inventory & Business Modules** (checkbox matrix + Save Modules) | Checkbox Grid (`INVENTORY_MODULES` + `BUSINESS_MODULES`) | `business_settings.inventory_modules` & `business_modules` JSONB via `updateBusinessSettings()` | Controls `WorkspaceContext.isModuleEnabled(kind, key)`. |
| 4.9 | **Branches** (list + inline quick add) | List + Form | `business_branches` insert via `addBusinessBranch()` | **OVERLAPS** with `ManageBranchesPage.tsx` (which has richer edit/default/archive modals). |
| 4.10 | **Generate Authorized Member Invitation Token** | Email + Role Select + Button + Copy Token | RPC `fn_create_business_invitation()` → stores SHA-256 `token_hash` in `business_invitations`, returns plaintext token once | Roles: `Manager`, `Cashier`, `inventory_staff`. Separate from `WorkerManagerModal`! |

---

### Section 5: Cloud Sync (`settings-sync`) — All Users (1 action block)
| # | Option | Type | Storage / Backend | Notes |
|---|---|---|---|---|
| 5.1 | **Online/Offline Status + Sync Now** | Status Card + Button | `useNetworkSync()` hook (`src/hooks/useNetworkSync.ts`) | Displays `isOnline`, `pendingCount`, triggers `syncOfflineNow()`. Header also has a global `Sync` button calling `refreshData()` + `refreshProfileAvatars()`. |

---

### Section 6: Preferences (`settings-preferences`) — All Users (2 options)
| # | Option | Type | Storage / Backend | Notes |
|---|---|---|---|---|
| 6.1 | **App & Website Theme (4 Themes)** | 4-Card Selector (`Emerald Dark`, `Emerald Light`, `Sunset Amber Light`, `Classic Mono Light`) | `ThemeContext` → `localStorage['quiker_brand_theme']` + `<html data-theme="...">` + `.dark` class + `<meta name="theme-color">` | **Device-local only.** |
| 6.2 | **Help & Support Form** | Navigation Row | `setActiveView('support')` | Opens `SupportPage`. |

---

### Section 7: Shop & Online Store (`settings-shop-profile`) — Owner Only (15 controls)
Rendered directly inside `SettingsPage.tsx`!

| # | Option | Type | Storage / Backend | Notes / Overlaps |
|---|---|---|---|---|
| 7.1 | **Shop Logo Upload / URL / Reset** | File + URL Input + Reset | `uploadStoreLogoFile()` → Storage `product-images/store-logos/<storeId>_<ts>.png` → `fn_update_my_store_branding` → `stores.logo_url` | Shown on bills, PDFs, sidebar, lock screen. |
| 7.2 | **Shop Name** | Text (required) | `stores.name` via `fn_update_my_store_branding` | **DUPLICATES** Business Name in Section 4 (`BusinessSettingsSection.tsx`)! |
| 7.3 | **Bill Subtitle / Tagline** | Text | `stores.tagline` | Used on bills & PDFs. |
| 7.4 | **Shop Phone Number** | Tel | `stores.phone` | Used on bills & PDFs. |
| 7.5 | **Store UPI ID** | Text (mono) | `stores.upi_id` | Used for bill QR codes. |
| 7.6 | **Shop Address** | Text | `stores.address` + `completeLegacyBusinessLocation()` | Also affects branch/store location. |
| 7.7 | **City** | Text | `stores.city` + `completeLegacyBusinessLocation()` | — |
| 7.8 | **State / Union Territory** | Select (required, `INDIAN_STATES`) | `stores.state` + RPC `fn_complete_legacy_business_location()` | **CRITICAL:** Gates Phase 110 state-wise shared barcode catalogue! Clears state catalogue cache on save. |
| 7.9 | **PIN Code** | Text | `stores.pincode` + `completeLegacyBusinessLocation()` | — |
| 7.10 | **GSTIN (Optional)** | Text (uppercase) | `stores.gst_number` | **Note:** `business_settings.tax_settings` is a separate JSONB config! |
| 7.11 | **FSSAI / License No. (Optional)** | Text | `stores.fssai_number` | Printed on receipts. |
| 7.12 | **Bill Thank-You / Footer Note** | Text | `stores.bill_footer_note` | Printed on receipts. |
| 7.13 | **Save Shop Profile & Bill Branding** | Submit Button | Calls `updateMyStoreBranding()` AND `completeLegacyBusinessLocation()` sequentially | Note: saves only if `shopStateInput` is selected. |
| 7.14 | **Online Customer Store (Open / Closed)** | Toggle | `onlineOrdersService.updateOnlineStoreStatus(nextOpen, eta)` + `localStorage['ydo_online_store_open']` | Syncs customer app live. |
| 7.15 | **E-Commerce Delivery Time Promise (ETA)** | 5-Preset Buttons (`10-15`, `15-25`, `20-30`, `30-45`, `45-60 mins`) | `onlineOrdersService.updateOnlineStoreDeliveryTime(eta)` + `localStorage['ydo_online_delivery_time']` | Syncs customer app live. |

---

### Section 8: POS Tools & Haptics (`settings-pos-tools`) — All Users (4 controls)
| # | Option | Role | Type | Storage / Backend |
|---|---|---|---|---|
| 8.1 | **Shake to Open Scanner (ON/OFF)** | All | Toggle | `localStorage['ydo_shake_to_scan_enabled']` (`useLocalStorage`) + `requestMotionPermission()` |
| 8.2 | **Test Shake Scanner** | Owner | Action Row | Triggers vibration + `StoreContext.triggerGlobalBillingScanner()` |
| 8.3 | **Vibration Feedback (ON/OFF)** | All | Toggle | `hapticService.ts` → `localStorage['yd_haptic_enabled']` |
| 8.4 | **Feedback Intensity (`light` / `medium` / `strong` / `custom` 5–120ms) + Test Vibration** | Owner | Segmented + Range Slider + Button | `localStorage['yd_haptic_mode']`, `localStorage['yd_haptic_duration']` |

> **Note:** Shake-to-Scan is also duplicated inside legacy `SupabaseConfigModal.tsx`.

---

### Section 9: About & Updates (`settings-about`) — Owner Only (3 blocks)
| # | Option | Type | Backend / Source |
|---|---|---|---|
| 9.1 | **Check for App Updates** | Action Row | `useAppUpdate().checkNow(true)` (`src/services/appUpdateService.ts`), compares `CURRENT_APP_VERSION` & `CURRENT_BUILD_NUMBER` |
| 9.2 | **Download / Install Official APK** | Action Row | Opens `AppDownloadModal` |
| 9.3 | **Version & Active Store Info Card** | Read-only | `PLATFORM_BRANDING`, `CURRENT_APP_VERSION`, `activeStore` |

---

### Section 10: Privacy & Terms (`settings-privacy`) — All Users (5 action rows)
| # | Option | Action |
|---|---|---|
| 10.1 | **App Permissions & Consent Manager** | `triggerPermissionsManagerModal()` → opens `PermissionsConsentModal` |
| 10.2 | **Privacy Policy** | `triggerLegalDocModal('privacy')` → opens `LegalDocModal` |
| 10.3 | **Terms & Conditions** | `triggerLegalDocModal('terms')` → opens `LegalDocModal` |
| 10.4 | **Account & Data Deletion Policy** | `triggerLegalDocModal('data-deletion')` → opens `LegalDocModal` |
| 10.5 | **About Quiker ERP** | `triggerLegalDocModal('about')` → opens `LegalDocModal` |

---

### Section 11: Data & Photos (`settings-data`) — Owner Only (5 controls)
| # | Option | Type | Action / Backend |
|---|---|---|---|
| 11.1 | **Product Photo Database** | Action Row | Opens `ProductImageManagerModal` |
| 11.2 | **Category Photos & Custom URLs** | Action Row | Opens `CategoryPhotoManagerModal` |
| 11.3 | **Brand Master & Logos** | Action Row | Opens `BrandLogoManagerModal` |
| 11.4 | **Product Image Health** (with live issue badge count) | Action Row | `setActiveView('image-health')` (`ImageHealthView`) |
| 11.5 | **Backup & Restore (JSON)** | Embedded Component (`DataBackupRestore.tsx`) | Exports live `StoreContext` arrays as `quiker-backup-YYYY-MM-DD.json`. Restoring overwrites device `localStorage` keys `yd_u_${user.id}_*` and reloads page (**does NOT push restored data to Supabase!**). |

---

### Total Count Summary
- **Owner sections:** 11
- **Worker sections:** 5
- **Total individual controls/options inside SettingsPage + embedded sections:** **~62 distinct controls** (plus 3 linked Workspace pages + 1 legacy `SupabaseConfigModal` + 6 external modals/views).

---

## 5. Data Flow & Architecture Diagram

```mermaid
flowchart TD
    UI["SettingsPage.tsx (Container + 11 Sections)"]
    NAV["SettingsSectionIndex (Left Rail / Mobile Chips)"]
    PR["SettingsPrimitives (Section, Row, Toggle, Segmented)"]

    UI --> NAV
    UI --> PR

    subgraph Contexts["React Contexts"]
      AUTH["AuthContext (user, role, workerProfile, avatarUrl, masterLockEnabled, unlockMethod)"]
      WS["WorkspaceContext (workspaces, activeWorkspace, activeBranch, switchWorkspace)"]
      STORE["StoreContext (products, sales, batches, adminActivities, refreshData)"]
      THEME["ThemeContext (brandTheme, setBrandTheme)"]
    end

    UI --> AUTH
    UI --> WS
    UI --> STORE
    UI --> THEME

    subgraph Services["Services & Local Helpers"]
      SEC["security.ts + ownerConfigCache.ts (device_id + SHA-256 hash)"]
      PHOTO["profilePhotoService.ts (<=20KB compress + Storage)"]
      STORE_PROF["storeProfileService.ts (stores branding + logo)"]
      WS_SVC["workspaceService.ts (CRUD, branches, delete workspace/account)"]
      SUB_SVC["subscriptionService.ts (notification prefs)"]
      ONL_SVC["onlineOrdersService.ts (open/closed, ETA)"]
      HAP["hapticService.ts (localStorage)"]
      AUD["auditStreamConfig.ts (localStorage)"]
    end

    AUTH --> SEC
    AUTH --> PHOTO
    WS --> WS_SVC
    UI --> STORE_PROF
    UI --> SUB_SVC
    UI --> ONL_SVC
    UI --> HAP
    UI --> AUD

    subgraph DB["Supabase PostgreSQL + Storage"]
      PROF["public.profiles (strict self-only RLS + fn_update_my_profile)"]
      DEV["public.user_device_security_settings (per-device lock)"]
      STORES["public.stores + business_* tables"]
      WORK["public.store_workers"]
      AUDIT["public.admin_audit_logs"]
      NOTIF["store_notification_preferences (Phase 94)"]
      STOR["Storage: product-images (avatars/ & store-logos/)"]
      AUTHU["auth.users"]
    end

    SEC --> PROF
    SEC --> DEV
    PHOTO --> STOR
    PHOTO --> PROF
    STORE_PROF --> STORES
    STORE_PROF --> STOR
    WS_SVC --> STORES
    WS_SVC --> PROF
    WS_SVC --> AUTHU
    SUB_SVC --> NOTIF
    STORE --> AUDIT
```

---

## 6. Complete `localStorage` / `sessionStorage` Keys Used by Settings

| Key | Scope | Controlled By |
|---|---|---|
| `quiker_device_id_v1` | Device | `security.ts` (unique per browser/app install) |
| `ydo_sec_v2_<uid>_hash` | User | `security.ts` (Master PIN SHA-256 hash) |
| `ydo_sec_v2_<uid>_length` | User | `security.ts` |
| `ydo_sec_v2_<uid>_setup_skipped` | User | `security.ts` |
| `ydo_sec_v3_<uid>_<deviceId>_lock_enabled` | **User + Device** | `security.ts` |
| `ydo_sec_v3_<uid>_<deviceId>_unlock_method` | **User + Device** | `security.ts` |
| `ydo_sec_session_token_v1` (`sessionStorage`) | Tab Session | `security.ts` |
| `ydo_sec_failed_attempts` / `ydo_sec_lockout_until` (`sessionStorage`) | Tab Session | `security.ts` |
| `ydo_profile_avatars_v2` | User (`uid:`/`email:`) | `profilePhotoService.ts` |
| `quicker_active_store_profile_v2` | Active Store | `storeProfileService.ts` |
| `quiker_brand_theme` | Device | `ThemeContext.tsx` |
| `ydo_live_audit_stream_enabled` | Device | `auditStreamConfig.ts` |
| `ydo_shake_to_scan_enabled` | Device | `SettingsPage.tsx` / `SupabaseConfigModal.tsx` |
| `yd_haptic_enabled`, `yd_haptic_mode`, `yd_haptic_duration` | Device | `hapticService.ts` |
| `ydo_online_store_open`, `ydo_online_delivery_time` | Device cache | `SettingsPage.tsx` / `onlineOrdersService.ts` |
| `yd_u_<uid>_*` | User Offline Cache | `DataBackupRestore.tsx` |
| `quiker_last_workspace_v1_<uid>` | User | `workspaceService.ts` |

---

## 7. Complete Supabase Tables & RPCs Connected to Settings

| Table / RPC | Purpose |
|---|---|
| `public.profiles` | Personal profile (`full_name`, `phone`, `phone_country_code`, `avatar_url`, `master_passcode_hash`, `store_id`, `active_store_id`, `role`). Strict self-only RLS (Phase 115+). |
| `public.user_device_security_settings` | Per-device Master Lock ON/OFF & unlock method (`auth_user_id`, `device_id`, `device_label`). |
| `public.stores` | Store identity, branding, address, state, GSTIN, FSSAI, UPI, lifecycle (`archived_at`, `deleted_at`, `status`). |
| `public.business_memberships` | Multi-business user ↔ store links & roles. |
| `public.business_branches` / `public.branches` | Store branches (note: legacy `branches` table from Phase 100 exists alongside `business_branches` from Phase 98!). |
| `public.business_categories` | Per-business onboarding categories. |
| `public.business_settings` | Modules, billing preferences, tax settings, regional settings. |
| `public.business_invitations` | Hashed-token member invitations. |
| `public.store_workers` | Worker IDs, usernames, passwords, permissions, Master PINs. |
| `public.admin_audit_logs` | Live audit stream events. |
| `fn_update_my_profile(...)` | Self-only update for name, phone, country code, avatar. |
| `fn_get_my_security_config(p_device_id)` | Returns shared passcode hash + device-specific lock ON/OFF & unlock method. |
| `fn_save_my_device_security(...)` | Persists device-only lock ON/OFF & unlock method. |
| `fn_save_my_master_passcode(...)` | Updates shared PIN hash (+ device lock if `p_device_id` passed). |
| `fn_get_my_store_branding()` / `fn_update_my_store_branding(...)` | Reads/updates active store branding & bill identity. |
| `fn_complete_legacy_business_location(...)` | Saves state/city/pincode/address for Phase 110 state-wise catalogue. |
| `fn_change_business_type(...)` | Non-destructive business type change. |
| `fn_create_business_invitation(...)` | Generates one-time SHA-256 hashed invite token. |
| `fn_update_business_branch(...)`, `fn_set_default_branch(...)`, `fn_archive_business_branch(...)` | Branch CRUD (Phase 116). |
| `fn_get_workspace_summary(p_store_id)` | Live counts of products, sales, invoices, workers, branches, customers. |
| `fn_archive_workspace(...)`, `fn_soft_delete_workspace(...)`, `fn_restore_*` | Workspace lifecycle RPCs. |
| `fn_delete_workspace_permanently(p_store_id, p_confirm_code, p_reason)` | Owner-only permanent workspace deletion with dynamic FK sweep (Phase 117). |
| `fn_get_my_account_deletion_preview()` / `fn_delete_my_account_permanently(p_confirm_email, p_reason)` | Full account deletion including solo-owned stores, profile, device settings, and `auth.users` (Phase 117). |

---

## 8. Known Overlaps, Pain Points & Restructuring Opportunities

Use this checklist when redesigning Settings in ChatGPT:

1. **Duplicate Business Name & Location editing:**
   - Exists in **both** Section 4 (`BusinessSettingsSection.tsx`) **and** Section 7 (`SettingsPage.tsx` → Shop Profile). Should have ONE single source of truth!
2. **Duplicate Branch Management:**
   - Quick-add branch exists inline in `BusinessSettingsSection.tsx` **and** full CRUD exists in `ManageBranchesPage.tsx`.
3. **Two Staff Systems side-by-side:**
   - `WorkerManagerModal` (Section 2: Security → Workers, IDs & Passwords, creates `store_workers`) vs `Generate Invitation Token` (Section 4: Business & Workspace → `business_invitations`). Confusing for owners.
4. **Two Category Systems:**
   - `business_categories` in `BusinessSettingsSection` vs `categories` table used by POS/E-Commerce + `CategoryPhotoManagerModal`.
5. **Monolithic `SettingsPage.tsx` (~1,780 lines):**
   - Almost everything lives inside one huge file instead of clean modular files per domain (`ProfileSettings.tsx`, `SecuritySettings.tsx`, `ShopBrandingSettings.tsx`, `OnlineStoreSettings.tsx`, `PosToolsSettings.tsx`, `AboutUpdatesSettings.tsx`, `PrivacyLegalSettings.tsx`, `DataPhotosSettings.tsx`).
6. **Missing Profile Text Editors:**
   - Profile tab lets you edit **avatar**, lock, logout, and delete account — but has **no UI** to edit your own **Full Name**, **Mobile Number**, or **Country Code** (even though `fn_update_my_profile` already supports it!).
7. **Unwired Workspace Preferences Toggles:**
   - `ManageWorkspacePage.tsx` has two uncontrolled `<input type="checkbox" />` toggles (`Set as Default Workspace`, `Workspace Notifications`) that don't persist yet.
8. **Tax Settings Split:**
   - `stores.gst_number` is edited in Section 7 (`Shop & Online Store`), while `business_settings.tax_settings` (pricing mode inclusive/exclusive, GST registered toggle, invoice prefix, paper size) is only editable during onboarding or not exposed cleanly in Settings.
9. **Local-only vs Cloud-synced confusion:**
   - `Live Audit Stream ON/OFF`, `Theme`, `Shake-to-Scan`, `Haptics`, and `DataBackupRestore` are **device-local only** (no badge telling the user!). Meanwhile `Master Password Lock` is **per-device synced to cloud**, `Avatar` & `PIN hash` are **account-wide**, and `Shop Branding` / `Notifications` / `Online Store` are **store-wide**.
10. **Billing & Subscription not reachable inside Settings:**
    - Lives only in Sidebar (`billing` view), though owners naturally look for it inside Settings too.
11. **Legacy `SupabaseConfigModal.tsx` overlap:**
    - Duplicates `Change Master Passcode` and `Shake-to-Scan`, and contains an old single-tenant SQL snippet referencing `YOGESHWARI_MAIN`.
12. **Online Store vs Shop Branding merged awkwardly:**
    - Editing Shop Logo/Name/GSTIN/FSSAI/State is combined with toggling E-Commerce Open/Closed & Delivery ETA in one long tab (`Shop & Online Store`).
13. **Language switcher missing inside Settings:**
    - Login page supports EN / MR / HI, and `LanguageContext` exists, yet Settings → Preferences doesn't show a Language selector!
14. **Inconsistent Role Checks:**
    - Mixes `isOwner` (`hasOwnerUiAccess`), `role === 'Owner'`, and `workerProfile.isStoreOwner` across sections.
15. **Security / Account vs Workspace Danger Zone:**
    - `Delete Account` is in **Profile**, `Delete Live Audit Logs` is in **Security**, `Archive/Delete Workspace` is inside **Manage Workspace** (linked from Business & Workspace). Grouping or clearly labeling Account vs Workspace destructive actions avoids confusion.

---

## 9. Recommended Target Information Architecture (To Discuss With GPT)

A clean, modern SaaS ERP Settings layout typically groups into **6–8 clear categories** (instead of 11+ fragmented tabs + 3 sub-pages):

1. **My Account** *(All users)* — Profile photo, Full name, Mobile number, Email (read-only), Password reset, Device Lock shortcut, Logout, **Danger Zone: Delete My Account**.
2. **Appearance & Language** *(All users)* — Theme (4 themes), Language (EN/MR/HI), Haptics, Shake-to-Scan, Help & Support.
3. **Business Profile & Branding** *(Owner)* — Single unified form: Business Name, Legal Name, Type (non-destructive change), Logo, Tagline, Address/State/PIN (for state barcode catalogue), GST/FSSAI/UPI, Invoice prefix & thermal/A4 paper size, Bill footer.
4. **Branches & Workspaces** *(Owner)* — Active workspace overview, live counts, Manage Branches CRUD, All Businesses, Add Business, Export Config, **Danger Zone: Archive / Delete Workspace**.
5. **Team & Security** *(Owner)* — Per-device Master Password Lock ON/OFF + Unlock method, Change Master PIN, Workers/IDs/Permissions (unified with Invite Token), Live Audit Stream toggle + Clear Logs.
6. **Online Store & Notifications** *(Owner)* — Online Store Open/Closed, Delivery ETA, Alert toggles (Low stock, Expiry, Daily sales, Payments, Renewals), Delivery channels (Email/WhatsApp).
7. **Inventory, Media & Data** *(Owner)* — Modules toggles, Categories, Product Photo DB, Category Photos, Brand Logos, Image Health, Cloud Sync status, Backup & Restore (with clear "Local vs Cloud" labels).
8. **Billing, Updates & Legal** *(Owner: Billing/Updates; All: Legal)* — Plan & Invoices shortcut, Check for App Updates / APK Download, Permissions Consent, Privacy Policy, Terms, Data Deletion Policy, About Quiker ERP.

---

## 10. Prompt You Can Paste Directly Into ChatGPT

```text
Above is the complete A-to-Z architecture of the Settings module in my React + TypeScript + Supabase app "Quiker ERP".
Please redesign and restructure Settings into a clean, modular, zero-duplication SaaS ERP Settings system:
1. Give me the final grouped Information Architecture (sidebar sections + exact options per section, clearly separated for Owner vs Worker).
2. Show the exact folder/file structure to split the ~1,780-line SettingsPage.tsx into maintainable components.
3. Eliminate every duplicate listed in Section 8 (Business Name/Location, Branches, Staff vs Invites, Categories, Tax, Online Store, legacy SupabaseConfigModal).
4. Clearly label scope badges on every setting: [This Device], [Per Device - Synced], [Account-Wide], or [Store-Wide].
5. Keep strict separation between "Delete Workspace" (single business) and "Delete Account" (entire login + solo-owned stores).
6. Recommend which local-only settings should move to Supabase cloud vs stay local.
7. Provide a step-by-step migration order so zero existing data or functionality breaks.
```
