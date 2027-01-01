import { supabase } from './supabase';
import { getApiBaseUrl } from './apiBase';

export const AUTOMOTIVE_CATEGORIES = [
  'Motorcycle Spare Parts',
  'Scooter Spare Parts',
  'Bike Accessories',
  'Car Spare Parts',
  'Truck & Bus Parts',
  'Tractor & Agricultural Vehicle Parts',
  'Engine Components',
  'Brake Systems',
  'Clutch Components',
  'Filters & Bearings',
  'Batteries',
  'Tyres & Tubes',
  'Electrical Components',
  'Lubricants',
  'Body Parts',
  'OEM & Aftermarket Accessories',
] as const;

export type AutomotiveCategory = (typeof AUTOMOTIVE_CATEGORIES)[number];

export interface CompatibleVehicleEntry {
  make: string;
  model: string;
  variant?: string;
  year_from?: number | null;
  year_to?: number | null;
  fitment_position?: string | null;
  verified: boolean;
}

export interface AutomotiveProductResponse {
  barcode: string;
  product_name: string;
  brand: string;
  manufacturer: string;
  part_number: string;
  oem_number: string;
  category: string;
  image_url: string;
  compatible_vehicles: CompatibleVehicleEntry[];
  description: string;
  source: string;
  source_url: string;
  source_license: string;
  verified: boolean;
}

export interface AutomotiveDataSourceInfo {
  sourceCode: string;
  displayName: string;
  providerType:
    | 'vehicle_vin_api'
    | 'barcode_open'
    | 'barcode_commercial'
    | 'automotive_epc_paid'
    | 'oem_reference_only'
    | 'internal_store';
  baseUrl: string;
  isFreeApi: boolean;
  commercialAllowed: boolean;
  requiresApiKey: boolean;
  configured: boolean;
  supportsBarcodeLookup: boolean;
  supportsOemLookup: boolean;
  supportsVinDecode: boolean;
  supportsVehicleFitment: boolean;
  sourceLicense: string;
  attributionText: string | null;
  rateLimitNotes: string;
  status: 'active' | 'commercial_license_required' | 'evaluation_only' | 'reference_only';
}

export interface AutomotiveLookupResult {
  found: boolean;
  matchedScope:
    | 'automotive_catalog'
    | 'organization_inventory'
    | 'global_catalog'
    | 'external_barcode_api'
    | 'not_found';
  product: AutomotiveProductResponse | null;
  matches: AutomotiveProductResponse[];
  crossReferences: Array<{
    partNumber: string;
    brand: string;
    referenceType: string;
    verified: boolean;
  }>;
  providersQueried: string[];
  providersSkipped: Array<{ providerId: string; reason: string }>;
  manualRegistrationRequired: boolean;
  note?: string;
}

export interface NhtsaVinDecodeResult {
  vin: string;
  make: string;
  manufacturer: string;
  model: string;
  modelYear: string;
  vehicleType: string;
  bodyClass: string;
  displacementL: string;
  fuelTypePrimary: string;
  plantCountry: string;
  source: 'nhtsa_vpic';
  sourceUrl: string;
  sourceLicense: string;
  isPartsBarcodeDatabase: false;
}

export interface NhtsaModelItem {
  makeId: number;
  makeName: string;
  modelId: number;
  modelName: string;
}

export interface NhtsaEquipmentPartItem {
  name: string;
  type: string;
  url: string;
  manufacturerName: string;
  modelYear?: string;
}

export interface AutomotiveManufacturerInfo {
  name: string;
  country: string;
  type: string;
}

export interface RegisterAutomotivePartInput {
  barcode?: string;
  product_name: string;
  brand?: string;
  manufacturer?: string;
  part_number?: string;
  oem_number?: string;
  cross_references?: Array<{ part_number: string; brand_name?: string }>;
  category: AutomotiveCategory;
  is_oem?: boolean;
  description?: string;
  image_url?: string;
  compatible_vehicles?: Array<{
    make: string;
    model: string;
    variant?: string;
    year_from?: number | null;
    year_to?: number | null;
    fitment_position?: string | null;
  }>;
  purchase_price?: number;
  selling_price?: number;
  quantity?: number;
  unit?: string;
  supplier_name?: string;
  store_id?: string;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Non-blocking when auth session cannot be resolved
    }
  }
  return headers;
}

async function parseJsonResponse<T>(res: Response, fallbackMessage: string): Promise<T> {
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      json?.error?.message ||
      json?.message ||
      `${fallbackMessage} (${res.status})`;
    throw new Error(msg);
  }
  return (json?.data ?? json) as T;
}

export async function fetchAutomotiveSources(storeId?: string): Promise<{
  sources: AutomotiveDataSourceInfo[];
  categories: AutomotiveCategory[];
  manufacturers: AutomotiveManufacturerInfo[];
}> {
  const headers = await getAuthHeaders();
  const qs = storeId ? `?store_id=${encodeURIComponent(storeId)}` : '';
  const res = await fetch(`${getApiBaseUrl()}/automotive/sources${qs}`, { headers });
  return parseJsonResponse(res, 'Failed to load automotive data sources');
}

export async function lookupAutomotivePart(input: {
  barcode?: string;
  oem_number?: string;
  part_number?: string;
  manufacturer?: string;
  query?: string;
  category?: AutomotiveCategory | '';
  store_id?: string;
}): Promise<AutomotiveLookupResult> {
  const headers = await getAuthHeaders();
  const payload: Record<string, string> = {};
  if (input.barcode?.trim()) payload.barcode = input.barcode.trim();
  if (input.oem_number?.trim()) payload.oem_number = input.oem_number.trim();
  if (input.part_number?.trim()) payload.part_number = input.part_number.trim();
  if (input.manufacturer?.trim()) payload.manufacturer = input.manufacturer.trim();
  if (input.query?.trim()) payload.query = input.query.trim();
  if (input.category) payload.category = input.category;
  if (input.store_id) payload.store_id = input.store_id;

  const res = await fetch(`${getApiBaseUrl()}/automotive/lookup`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res, 'Automotive part lookup failed');
}

export async function searchAutomotiveParts(params: {
  q?: string;
  oem?: string;
  mpn?: string;
  manufacturer?: string;
  category?: AutomotiveCategory | '';
  store_id?: string;
}): Promise<AutomotiveLookupResult> {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.oem?.trim()) qs.set('oem', params.oem.trim());
  if (params.mpn?.trim()) qs.set('mpn', params.mpn.trim());
  if (params.manufacturer?.trim()) qs.set('manufacturer', params.manufacturer.trim());
  if (params.category) qs.set('category', params.category);
  if (params.store_id) qs.set('store_id', params.store_id);

  const res = await fetch(`${getApiBaseUrl()}/automotive/search?${qs.toString()}`, { headers });
  return parseJsonResponse(res, 'Automotive search failed');
}

export async function registerAutomotivePart(input: RegisterAutomotivePartInput): Promise<{
  automotivePart: AutomotiveProductResponse;
  id: string;
  productId: string | null;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/automotive/parts`, {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
  });
  return parseJsonResponse(res, 'Failed to register automotive spare part');
}

export async function decodeVinViaNhtsaBackend(vin: string): Promise<NhtsaVinDecodeResult> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/automotive/vin/${encodeURIComponent(vin.trim())}`, {
    headers,
  });
  return parseJsonResponse(res, 'Failed to decode VIN via NHTSA vPIC');
}

export async function fetchNhtsaModelsForMake(
  make: string,
  year?: string
): Promise<{ make: string; year: string | null; models: NhtsaModelItem[] }> {
  const headers = await getAuthHeaders();
  const qs = year?.trim() ? `?year=${encodeURIComponent(year.trim())}` : '';
  const res = await fetch(
    `${getApiBaseUrl()}/automotive/vehicles/${encodeURIComponent(make.trim())}/models${qs}`,
    { headers }
  );
  return parseJsonResponse(res, 'Failed to load NHTSA vehicle models');
}

export async function fetchNhtsaSafetyEquipmentParts(
  type = '565',
  manufacturer?: string
): Promise<{ items: NhtsaEquipmentPartItem[] }> {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams();
  if (type.trim()) qs.set('type', type.trim());
  if (manufacturer?.trim()) qs.set('manufacturer', manufacturer.trim());
  const res = await fetch(`${getApiBaseUrl()}/automotive/nhtsa-parts?${qs.toString()}`, {
    headers,
  });
  return parseJsonResponse(res, 'Failed to load NHTSA equipment parts');
}
