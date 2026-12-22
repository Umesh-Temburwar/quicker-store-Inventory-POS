import { z } from 'zod';

export const ownershipTypeEnum = z.enum([
  'individual',
  'sole_proprietorship',
  'partnership',
  'llp',
  'private_limited',
  'other',
]);

export const operatingModelEnum = z.enum([
  'retail',
  'wholesale',
  'retail_and_wholesale',
  'service_business',
  'distribution',
  'manufacturing',
  'online_business',
  'offline_business',
  'online_and_offline',
]);

export const structureTypeEnum = z.enum([
  'single_shop',
  'multiple_branches',
  'multiple_warehouses',
]);

export const selectedCategorySchema = z.object({
  key: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  parentKey: z.string().trim().max(80).optional().nullable(),
  subcategory: z.string().trim().max(120).optional().nullable(),
  isCustom: z.boolean().optional().default(false),
});

export const businessLocationSchema = z.object({
  country: z.string().trim().min(1).max(80).default('India'),
  countryCode: z.string().trim().max(8).optional().default(''),
  state: z.string().trim().max(100).optional().default(''),
  district: z.string().trim().max(100).optional().default(''),
  taluka: z.string().trim().max(100).optional().default(''),
  city: z.string().trim().max(100).optional().default(''),
  pincode: z.string().trim().max(20).optional().default(''),
  address: z.string().trim().max(400).optional().default(''),
  addressLine2: z.string().trim().max(240).optional().default(''),
  landmark: z.string().trim().max(180).optional().default(''),
  latitude: z.string().trim().max(24).optional().default(''),
  longitude: z.string().trim().max(24).optional().default(''),
});

export const ownerInfoSchema = z.object({
  fullName: z.string().trim().min(2, 'Owner full name must be at least 2 characters').max(160),
  mobile: z.string().trim().min(6, 'Valid owner mobile required').max(20),
  mobileCountryCode: z.string().trim().max(8).optional().default('+91'),
  email: z.string().trim().email('Invalid owner email').or(z.literal('')).optional().default(''),
  preferredLanguage: z.enum(['en', 'hi', 'mr']).default('en'),
});

export const activationConsentSchema = z.object({
  catalogueEnabled: z.boolean().default(true),
  productContributionConsent: z.boolean().default(false),
  regionalContributionConsent: z.boolean().default(false),
  termsAccepted: z.boolean().default(false),
  privacyAccepted: z.boolean().default(false),
});

export const taxConfigSchema = z
  .object({
    gstRegistered: z.boolean().default(false),
    gstin: z.string().trim().max(20).optional().default(''),
    registeredBusinessName: z.string().trim().max(220).optional().default(''),
    pricingMode: z.enum(['inclusive', 'exclusive']).default('inclusive'),
  })
  .refine(
    (data) => {
      if (!data.gstRegistered || !data.gstin) return true;
      return /^[0-9A-Za-z]{15}$/.test(data.gstin.trim());
    },
    { message: 'GSTIN must be 15 alphanumeric characters', path: ['gstin'] }
  );

export const createWorkspaceSchema = z.object({
  idempotencyKey: z.string().trim().min(6).max(160),
  draftId: z.string().uuid().optional().nullable(),
  payload: z.object({
    owner: ownerInfoSchema.optional(),
    businessName: z.string().trim().min(2, 'Business name must be at least 2 characters').max(200),
    legalBusinessName: z.string().trim().max(220).optional().default(''),
    businessCode: z.string().trim().max(40).optional().default(''),
    businessPhone: z.string().trim().max(30).optional().default(''),
    businessEmail: z
      .string()
      .trim()
      .email('Invalid business email')
      .or(z.literal(''))
      .optional()
      .default(''),
    logoUrl: z.string().trim().max(2048).optional().nullable(),
    ownershipType: ownershipTypeEnum.default('individual'),
    operatingModel: operatingModelEnum.default('retail'),
    primaryBusinessType: z.string().trim().min(1).max(80).default('mixed_retail'),
    primaryBusinessTypeLabel: z.string().trim().max(120).optional().default(''),
    customBusinessType: z.string().trim().max(120).optional().default(''),
    selectedCategories: z.array(selectedCategorySchema).min(1, 'Select at least one product category').max(120),
    location: businessLocationSchema.default({
      country: 'India',
      countryCode: '',
      state: '',
      district: '',
      taluka: '',
      city: '',
      pincode: '',
      address: '',
      addressLine2: '',
      landmark: '',
      latitude: '',
      longitude: '',
    }),
    tax: taxConfigSchema.default({ gstRegistered: false, gstin: '', registeredBusinessName: '', pricingMode: 'inclusive' }),
    inventoryModules: z.record(z.boolean()).optional().default({}),
    businessModules: z.record(z.boolean()).optional().default({}),
    billingPreferences: z.record(z.unknown()).optional().default({}),
    regionalSettings: z.record(z.unknown()).optional().default({}),
    structureType: structureTypeEnum.default('single_shop'),
    defaultBranchName: z.string().trim().max(150).optional().default(''),
    counters: z.array(z.string().trim().min(1).max(100)).max(20).optional().default([]),
    planId: z.string().trim().max(40).optional().default('free'),
    activation: activationConsentSchema.optional(),
  }),
});

export const switchWorkspaceSchema = z.object({
  storeId: z.string().uuid('Valid business ID required'),
  branchId: z.string().uuid('Valid branch ID required').optional().nullable(),
});

export const saveDraftSchema = z.object({
  draftId: z.string().uuid().optional().nullable(),
  currentStep: z.number().int().min(1).max(9),
  completedSteps: z.array(z.number().int().min(1).max(9)).max(9).default([]),
  idempotencyKey: z.string().trim().max(160).optional().nullable(),
  payload: z.record(z.unknown()).default({}),
});

export const createInvitationSchema = z.object({
  storeId: z.string().uuid('Valid business ID required'),
  email: z.string().trim().email('Valid invitee email required'),
  role: z
    .enum(['Admin', 'Manager', 'Cashier', 'inventory_staff', 'packer', 'delivery_boy'])
    .default('Cashier'),
  branchId: z.string().uuid().optional().nullable(),
  permissions: z.record(z.boolean()).optional(),
  expiresHours: z.number().int().min(1).max(720).optional().default(72),
});

export const acceptInvitationSchema = z.object({
  token: z.string().trim().min(12, 'Valid invitation token required').max(256),
});

export const changeBusinessTypeSchema = z.object({
  businessTypeCode: z.string().trim().min(1).max(80),
  customBusinessType: z.string().trim().max(120).optional().nullable(),
});

export const updateBusinessSettingsSchema = z.object({
  businessName: z.string().trim().min(2).max(200).optional(),
  inventoryModules: z.record(z.boolean()).optional(),
  businessModules: z.record(z.boolean()).optional(),
  billingPreferences: z.record(z.unknown()).optional(),
  regionalSettings: z.record(z.unknown()).optional(),
  taxSettings: z.record(z.unknown()).optional(),
  onboardingChecklistDismissed: z.boolean().optional(),
});

export const createBranchSchema = z.object({
  branchCode: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(150),
  branchType: z.enum(['main', 'branch', 'warehouse', 'dark_store']).default('branch'),
  phone: z.string().trim().max(30).optional().default(''),
  address: z.string().trim().max(400).optional().default(''),
  city: z.string().trim().max(100).optional().default(''),
  state: z.string().trim().max(100).optional().default(''),
  pincode: z.string().trim().max(20).optional().default(''),
});

export const addCategorySchema = z.object({
  categoryKey: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  parentKey: z.string().trim().max(80).optional().nullable(),
  isCustom: z.boolean().optional().default(true),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type SwitchWorkspaceInput = z.infer<typeof switchWorkspaceSchema>;
export type SaveDraftInput = z.infer<typeof saveDraftSchema>;
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
export type ChangeBusinessTypeInput = z.infer<typeof changeBusinessTypeSchema>;
export type UpdateBusinessSettingsInput = z.infer<typeof updateBusinessSettingsSchema>;
export type CreateBranchInput = z.infer<typeof createBranchSchema>;
export type AddCategoryInput = z.infer<typeof addCategorySchema>;
