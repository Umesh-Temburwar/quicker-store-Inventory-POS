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
  matchedScope: 'automotive_catalog' | 'organization_inventory' | 'global_catalog' | 'external_barcode_api' | 'not_found';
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
