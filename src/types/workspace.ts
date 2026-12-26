export type BusinessSupportLevel = 'full' | 'partial' | 'coming_soon';

export type OwnershipType =
  | 'individual'
  | 'sole_proprietorship'
  | 'partnership'
  | 'llp'
  | 'private_limited'
  | 'other';

export type OperatingModel =
  | 'retail'
  | 'wholesale'
  | 'retail_and_wholesale'
  | 'service_business'
  | 'distribution'
  | 'manufacturing'
  | 'online_business'
  | 'offline_business'
  | 'online_and_offline';

export type StructureType =
  | 'single_shop'
  | 'multiple_branches'
  | 'multiple_warehouses';

export type BusinessStatus = 'active' | 'suspended' | 'onboarding' | 'archived';

export interface SelectedCategoryInput {
  key: string;
  name: string;
  parentKey?: string | null;
  /** Optional subcategory captured alongside the parent category (Phase 108). */
  subcategory?: string | null;
  isCustom?: boolean;
}

export interface BusinessLocationInput {
  country: string;
  /** Phase 108 — ISO dial code / country code, e.g. '+91' / 'IN'. */
  countryCode: string;
  state: string;
  district: string;
  /** Phase 108 — Taluka / Tehsil / Sub-district. */
  taluka: string;
  city: string;
  pincode: string;
  address: string;
  addressLine2: string;
  landmark: string;
  /** Phase 108 — Optional GPS coordinates captured from map / device. */
  latitude: string;
  longitude: string;
}

export interface OwnerInfoInput {
  fullName: string;
  mobile: string;
  mobileCountryCode: string;
  email: string;
  preferredLanguage: 'en' | 'hi' | 'mr';
}

export interface ActivationConsentInput {
  /** PHASE 110 — State catalogue preferences (search visibility toggle). */
  catalogueEnabled: boolean;
  /** PHASE 110 — Consent to publish eligible product metadata to the caller's STATE catalogue. */
  productContributionConsent: boolean;
  /** Consent to record regional (location) contribution metadata. */
  regionalContributionConsent: boolean;
  termsAccepted: boolean;
  privacyAccepted: boolean;
}

export interface TaxConfigInput {
  gstRegistered: boolean;
  gstin: string;
  registeredBusinessName: string;
  pricingMode: 'inclusive' | 'exclusive';
}

export interface BillingPreferencesInput {
  invoiceType: 'gst' | 'non_gst';
  paperSize: 'thermal_58mm' | 'thermal_80mm' | 'a4';
  invoicePrefix: string;
  invoiceLanguage: 'en' | 'hi' | 'mr';
  /** Phase 108 — UPI ID used for QR / payment collection. */
  upiId: string;
  showLogoOnReceipt: boolean;
  paymentModes: string[];
  pricingModes: string[];
}

export interface RegionalSettingsInput {
  language: 'en' | 'hi' | 'mr';
  currency: string;
  timezone: string;
  dateFormat: 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';
  financialYear: 'april_march' | 'january_december';
  measurementUnits: string[];
}

export interface StaffInviteDraft {
  email: string;
  role: 'Manager' | 'Cashier' | 'inventory_staff';
}

export interface OnboardingPayload {
  owner: OwnerInfoInput;
  businessName: string;
  legalBusinessName: string;
  businessCode: string;
  businessPhone: string;
  businessEmail: string;
  logoUrl: string;
  ownershipType: OwnershipType;
  operatingModel: OperatingModel;
  primaryBusinessType: string;
  primaryBusinessTypeLabel: string;
  customBusinessType: string;
  selectedCategories: SelectedCategoryInput[];
  location: BusinessLocationInput;
  tax: TaxConfigInput;
  inventoryModules: Record<string, boolean>;
  businessModules: Record<string, boolean>;
  billingPreferences: BillingPreferencesInput;
  regionalSettings: RegionalSettingsInput;
  structureType: StructureType;
  defaultBranchName: string;
  counters: string[];
  staffInvites: StaffInviteDraft[];
  planId: 'free' | 'pro' | 'business';
  activation: ActivationConsentInput;
}

export interface WorkspaceBranch {
  id: string;
  branch_code: string;
  name: string;
  branch_type: 'main' | 'branch' | 'warehouse' | 'dark_store';
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  is_default: boolean;
  is_active: boolean;
}

export interface WorkspaceCategory {
  id: string;
  category_key: string;
  name: string;
  parent_key?: string | null;
  is_custom: boolean;
  is_archived: boolean;
}

export interface BusinessSettingsData {
  primary_business_type: string;
  custom_business_type?: string | null;
  ownership_type?: string | null;
  operating_model?: string | null;
  inventory_modules: Record<string, boolean>;
  business_modules: Record<string, boolean>;
  billing_preferences: Partial<BillingPreferencesInput> & Record<string, unknown>;
  regional_settings: Partial<RegionalSettingsInput> & Record<string, unknown>;
  tax_settings: {
    gst_registered?: boolean;
    gstin?: string | null;
    registered_business_name?: string | null;
    pricing_mode?: 'inclusive' | 'exclusive';
  };
  onboarding_checklist_dismissed?: boolean;
}

export interface WorkspaceSummary {
  store_id: string;
  code: string;
  name: string;
  legal_name?: string | null;
  logo_url?: string | null;
  business_type_code: string;
  custom_business_type?: string | null;
  ownership_type?: string | null;
  operating_model?: string | null;
  status: BusinessStatus;
  suspension_reason?: string | null;
  onboarding_completed: boolean;
  structure_type: StructureType;
  role: string;
  is_primary_owner: boolean;
  membership_status: 'active' | 'suspended';
  permissions: Record<string, boolean>;
  default_branch_id?: string | null;
  is_last_used: boolean;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  branch_count: number;
  branches: WorkspaceBranch[];
  categories: WorkspaceCategory[];
  settings: BusinessSettingsData | null;
  last_accessed_at?: string | null;
  created_at?: string;
}

export interface OnboardingDraftRecord {
  id: string;
  current_step: number;
  completed_steps: number[];
  payload: Partial<OnboardingPayload>;
  idempotency_key?: string | null;
  status: 'draft' | 'completed' | 'abandoned';
  last_saved_at: string;
}

export interface PendingInvitationSummary {
  id: string;
  store_id: string;
  store_name: string;
  store_code: string;
  role: string;
  expires_at: string;
}

export interface WorkspacesEnvelope {
  user_id: string;
  is_super_admin: boolean;
  active_store_id: string | null;
  active_branch_id: string | null;
  profile_role: string | null;
  workspaces: WorkspaceSummary[];
  draft: OnboardingDraftRecord | null;
  pending_invitations: PendingInvitationSummary[];
}

export type SmartRouteDestination =
  | 'dashboard'
  | 'onboarding_welcome'
  | 'onboarding_resume'
  | 'workspaces'
  | 'branch_select'
  | 'worker_workspace'
  | 'suspended'
  | 'no_membership'
  | 'super_admin';

export interface SmartRouteDecision {
  destination: SmartRouteDestination;
  targetStoreId?: string | null;
  targetBranchId?: string | null;
  resumeStep?: number;
  reason: string;
}
