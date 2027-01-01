export type BusinessIndustry =
  | 'grocery'
  | 'pharmacy'
  | 'auto_parts'
  | 'electronics'
  | 'hardware'
  | 'clothing'
  | 'cosmetics'
  | 'household'
  | 'restaurant'
  | 'agriculture'
  | 'stationery'
  | 'toys'
  | 'sports'
  | 'pet_food'
  | 'books'
  | 'industrial'
  | 'wholesale'
  | 'general_retail';

export type BarcodeSymbology =
  | 'EAN_8'
  | 'EAN_13'
  | 'UPC_A'
  | 'UPC_E'
  | 'GTIN_8'
  | 'GTIN_12'
  | 'GTIN_13'
  | 'GTIN_14'
  | 'ISBN_10'
  | 'ISBN_13'
  | 'ITF_14'
  | 'CODE_128'
  | 'CODE_39'
  | 'QR_CODE'
  | 'DATA_MATRIX'
  | 'GS1_128'
  | 'GS1_DATAMATRIX'
  | 'GS1_DIGITAL_LINK'
  | 'INTERNAL_SKU'
  | 'UNKNOWN';

export type BarcodeIdentifierType =
  | 'GTIN'
  | 'ISBN'
  | 'GS1_STRUCTURED'
  | 'VARIABLE_WEIGHT'
  | 'INTERNAL_CUSTOM'
  | 'URL_OR_TEXT'
  | 'INVALID';

export type ProviderLicenseClass = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';

export interface Gs1ParsedData {
  gtin?: string;
  batchNo?: string;
  expiryDate?: string;
  mfgDate?: string;
  serialNumber?: string;
  count?: number;
  netWeightKg?: number;
  digitalLinkUrl?: string;
  rawAis: Record<string, string>;
}

export interface ParsedBarcodeInfo {
  raw: string;
  cleanCode: string;
  symbology: BarcodeSymbology;
  identifierType: BarcodeIdentifierType;
  isValid: boolean;
  hasValidCheckDigit: boolean;
  isRestrictedCirculation: boolean;
  externalSearchable: boolean;
  canonicalGtin14: string | null;
  isbn13: string | null;
  isbn10: string | null;
  gs1CompanyPrefixHint: string | null;
  lookupCandidates: string[];
  gs1Data: Gs1ParsedData | null;
  validationReason?: string;
}

export interface StandardProductResponse {
  barcode: string;
  product_name: string;
  brand: string;
  category: string;
  description: string;
  image_url: string;
  manufacturer: string;
  country: string;
  quantity: string;
  unit: string;
  ingredients: string[];
  nutrition: Record<string, string | number>;
  attributes: Record<string, string | number | boolean | string[]>;
  source: string;
  source_url: string;
  source_license: string;
  verified: boolean;
  confidence_score: number;
}

export interface SourceRecordEntry {
  sourceCode: string;
  displayName: string;
  licenseClass: ProviderLicenseClass;
  sourceLicense: string;
  attributionText: string | null;
  commercialAllowed: boolean;
  fetchedAt: string;
  confidenceScore: number;
  product: StandardProductResponse;
}

export interface RateLimitStatus {
  providerId: string;
  perMinuteLimit: number | null;
  perMinuteUsed: number;
  dailyLimit: number | null;
  dailyUsed: number;
  monthlyLimit: number | null;
  monthlyUsed: number;
  remainingQuota: number | null;
  isRateLimited: boolean;
  resetAt: string | null;
}

export interface ProviderErrorInfo {
  code: 'TIMEOUT' | 'RATE_LIMITED' | 'AUTH_ERROR' | 'UNAVAILABLE' | 'NOT_FOUND' | 'BAD_RESPONSE';
  message: string;
  retryable: boolean;
  httpStatus?: number;
}

export interface ProviderAvailability {
  available: boolean;
  enabled: boolean;
  configured: boolean;
  commercialApproved: boolean;
  circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
  reason?: string;
}

export interface ProviderStatusSnapshot {
  id: string;
  displayName: string;
  licenseClass: ProviderLicenseClass;
  sourceLicense: string;
  commercialAllowed: boolean;
  attributionRequired: boolean;
  attributionText: string | null;
  termsUrl: string | null;
  categoryScopes: string[];
  enabled: boolean;
  configured: boolean;
  commercialApproved: boolean;
  requiresApiKey: boolean;
  priority: number;
  circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
  rateLimit: RateLimitStatus;
  metrics: {
    totalCalls: number;
    successCount: number;
    hitCount: number;
    errorCount: number;
    avgLatencyMs: number;
    lastSuccessAt: string | null;
    lastErrorAt: string | null;
    lastErrorMessage: string | null;
  };
}

export interface BarcodeLookupContext {
  rawBarcode: string;
  parsed: ParsedBarcodeInfo;
  storeId?: string;
  userId?: string;
  accessToken?: string;
  industryHint?: BusinessIndustry;
  categoryHint?: string;
  countryHint?: string;
  preferExternal?: boolean;
  bypassCache?: boolean;
}

export interface ProviderLookupResult {
  providerId: string;
  found: boolean;
  product: StandardProductResponse | null;
  latencyMs: number;
  httpStatus?: number;
  rateLimitHeaders?: {
    remaining?: number;
    resetSeconds?: number;
  };
  error?: ProviderErrorInfo;
}

export interface BarcodeProviderAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly licenseClass: ProviderLicenseClass;
  readonly sourceLicense: string;
  readonly commercialAllowed: boolean;
  readonly attributionRequired: boolean;
  readonly attributionText: string | null;
  readonly termsUrl: string | null;
  readonly categoryScopes: readonly string[];
  readonly requiresApiKey: boolean;

  lookupBarcode(ctx: BarcodeLookupContext): Promise<ProviderLookupResult>;
  normalizeResponse(raw: unknown, ctx: BarcodeLookupContext): StandardProductResponse | null;
  checkAvailability(): Promise<ProviderAvailability>;
  getProviderStatus(): ProviderStatusSnapshot;
  handleProviderError(err: unknown, httpStatus?: number): ProviderErrorInfo;
  getRateLimitStatus(): RateLimitStatus;
}

export interface BarcodeLookupResponse {
  found: boolean;
  product: StandardProductResponse | null;
  matchedScope: 'organization_inventory' | 'global_catalog' | 'cache' | 'external_api' | 'not_found';
  cacheHit: boolean;
  parsed: ParsedBarcodeInfo;
  gs1Data: Gs1ParsedData | null;
  sourceRecords: SourceRecordEntry[];
  conflictingRecords: SourceRecordEntry[];
  providersQueried: string[];
  providersSkipped: Array<{ providerId: string; reason: string }>;
  localProduct?: {
    id: string;
    name: string;
    sku?: string;
    barcode?: string;
    selling_price?: number;
    stock_quantity?: number;
    unit?: string;
  } | null;
  manualRegistrationRequired: boolean;
  lookupLatencyMs: number;
}
