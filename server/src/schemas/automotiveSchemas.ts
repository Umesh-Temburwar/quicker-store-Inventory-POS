import { z } from 'zod';
import { AUTOMOTIVE_CATEGORIES } from '../types/automotive.js';

export const automotiveLookupBodySchema = z
  .object({
    barcode: z.string().trim().max(128).optional(),
    oem_number: z.string().trim().max(64).optional(),
    part_number: z.string().trim().max(64).optional(),
    manufacturer: z.string().trim().max(100).optional(),
    query: z.string().trim().max(120).optional(),
    store_id: z.string().uuid().optional(),
    category: z.enum(AUTOMOTIVE_CATEGORIES).optional(),
  })
  .refine(
    (v) => Boolean(v.barcode || v.oem_number || v.part_number || v.query || v.manufacturer),
    { message: 'Provide barcode, oem_number, part_number, manufacturer, or query.' }
  );

export const compatibleVehicleSchema = z.object({
  make: z.string().trim().min(1).max(80),
  model: z.string().trim().min(1).max(100),
  variant: z.string().trim().max(80).optional(),
  year_from: z.number().int().min(1950).max(2050).optional().nullable(),
  year_to: z.number().int().min(1950).max(2050).optional().nullable(),
  fitment_position: z.string().trim().max(64).optional().nullable(),
});

export const registerAutomotivePartSchema = z.object({
  barcode: z.string().trim().max(128).optional(),
  product_name: z.string().trim().min(2).max(180),
  brand: z.string().trim().max(100).optional(),
  manufacturer: z.string().trim().max(100).optional(),
  part_number: z.string().trim().max(64).optional(),
  oem_number: z.string().trim().max(64).optional(),
  cross_references: z
    .array(
      z.object({
        part_number: z.string().trim().min(1).max(64),
        brand_name: z.string().trim().max(80).optional(),
      })
    )
    .optional(),
  category: z.enum(AUTOMOTIVE_CATEGORIES),
  is_oem: z.boolean().default(false),
  description: z.string().trim().max(500).optional(),
  image_url: z.string().url().optional().or(z.literal('')),
  compatible_vehicles: z.array(compatibleVehicleSchema).optional(),
  // Shop inventory & supplier fields
  purchase_price: z.number().nonnegative().optional(),
  selling_price: z.number().positive().optional(),
  quantity: z.number().nonnegative().optional(),
  unit: z.string().trim().max(32).optional(),
  supplier_name: z.string().trim().max(120).optional(),
  store_id: z.string().uuid().optional(),
});
