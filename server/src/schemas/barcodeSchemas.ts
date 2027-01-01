import { z } from 'zod';

const BUSINESS_INDUSTRIES = [
  'grocery',
  'pharmacy',
  'auto_parts',
  'electronics',
  'hardware',
  'clothing',
  'cosmetics',
  'household',
  'restaurant',
  'agriculture',
  'stationery',
  'toys',
  'sports',
  'pet_food',
  'books',
  'industrial',
  'wholesale',
  'general_retail',
] as const;

const SYMBOLOGIES = [
  'EAN_8',
  'EAN_13',
  'UPC_A',
  'UPC_E',
  'GTIN_8',
  'GTIN_12',
  'GTIN_13',
  'GTIN_14',
  'ISBN_10',
  'ISBN_13',
  'ITF_14',
  'CODE_128',
  'CODE_39',
  'QR_CODE',
  'DATA_MATRIX',
  'GS1_128',
  'GS1_DATAMATRIX',
  'GS1_DIGITAL_LINK',
  'INTERNAL_SKU',
  'UNKNOWN',
] as const;

export const barcodeLookupBodySchema = z.object({
  barcode: z.string().trim().min(1, 'Barcode is required').max(512),
  store_id: z.string().uuid().optional(),
  industry: z.enum(BUSINESS_INDUSTRIES).optional(),
  category: z.string().trim().max(100).optional(),
  country: z.string().trim().max(10).optional(),
  format_hint: z.enum(SYMBOLOGIES).optional(),
  prefer_external: z.boolean().optional(),
  include_external: z.boolean().optional(),
  bypass_cache: z.boolean().optional(),
});

export const manualRegistrationSchema = z.object({
  barcode: z.string().trim().min(3, 'Barcode is required').max(128),
  product_name: z.string().trim().min(2, 'Product name is required').max(180),
  brand: z.string().trim().max(120).optional(),
  category: z.string().trim().min(1, 'Category is required').max(120),
  sku: z.string().trim().max(64).optional(),
  manufacturer: z.string().trim().max(120).optional(),
  purchase_price: z.number().nonnegative(),
  selling_price: z.number().positive(),
  tax_percent: z.number().min(0).max(28).optional(),
  quantity: z.number().nonnegative().optional(),
  unit: z.string().trim().max(64).optional(),
  image_url: z.string().url().optional().or(z.literal('')),
  supplier_name: z.string().trim().max(120).optional(),
  batch_no: z.string().trim().max(64).optional(),
  expiry_date: z.string().trim().max(32).optional(),
  publish_to_shared_catalogue: z.boolean().optional(),
  store_id: z.string().uuid().optional(),
});

export const toggleProviderSchema = z.object({
  enabled: z.boolean(),
});

export const historyQuerySchema = z.object({
  store_id: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const globalSubmissionSchema = z.object({
  barcode: z.string().trim().min(3, 'Barcode is required').max(128),
  product_name: z.string().trim().min(2, 'Product name is required').max(180),
  brand: z.string().trim().max(120).optional(),
  category: z.string().trim().min(1, 'Category is required').max(120),
  manufacturer: z.string().trim().max(120).optional(),
  unit: z.string().trim().max(64).optional(),
  description: z.string().trim().max(500).optional(),
  image_url: z.string().url().optional().or(z.literal('')),
  store_id: z.string().uuid().optional(),
});
