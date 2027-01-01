import {
  NhtsaEquipmentPartItem,
  NhtsaModelItem,
  NhtsaVinDecodeResult,
} from '../../types/automotive.js';
import { AppError } from '../../utils/AppError.js';

const NHTSA_BASE = 'https://vpic.nhtsa.dot.gov/api/vehicles';

async function fetchNhtsaJson<T>(url: string, timeoutMs = 6000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': process.env.BARCODE_USER_AGENT || 'QuikerERP-Auto/1.0',
      },
    });
    if (!res.ok) {
      throw new AppError(`NHTSA vPIC API returned HTTP ${res.status}`, 502, 'NHTSA_UPSTREAM_ERROR');
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof AppError) throw err;
    const msg = err instanceof Error ? err.message : 'NHTSA vPIC request failed';
    throw new AppError(`NHTSA vPIC error: ${msg}`, 504, 'NHTSA_UNAVAILABLE');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Official free public NHTSA vPIC VIN Decoder (`DecodeVinValues/{vin}?format=json`).
 * Decodes vehicle manufacturer, make, model, year, engine & plant metadata.
 * IMPORTANT: NHTSA vPIC is a vehicle/safety registry, NOT a retail spare-parts barcode lookup.
 */
export async function decodeVinViaNhtsa(rawVin: string): Promise<NhtsaVinDecodeResult> {
  const vin = (rawVin || '').trim().toUpperCase();
  if (!/^[A-HJ-NPR-Z0-9]{11,17}$/.test(vin)) {
    throw new AppError('Valid 11-17 character VIN is required for NHTSA decoding.', 400, 'INVALID_VIN');
  }

  const url = `${NHTSA_BASE}/DecodeVinValues/${encodeURIComponent(vin)}?format=json`;
  const payload = await fetchNhtsaJson<{ Results?: Array<Record<string, string>> }>(url);
  const row = payload?.Results?.[0] || {};

  return {
    vin,
    make: (row.Make || '').trim(),
    manufacturer: (row.Manufacturer || '').trim(),
    model: (row.Model || '').trim(),
    modelYear: (row.ModelYear || '').trim(),
    vehicleType: (row.VehicleType || '').trim(),
    bodyClass: (row.BodyClass || '').trim(),
    displacementL: (row.DisplacementL || '').trim(),
    fuelTypePrimary: (row.FuelTypePrimary || '').trim(),
    plantCountry: (row.PlantCountry || '').trim(),
    source: 'nhtsa_vpic',
    sourceUrl: url,
    sourceLicense: 'U.S. Government Public Open Data (NHTSA vPIC)',
    isPartsBarcodeDatabase: false,
  };
}

/**
 * Official free NHTSA vPIC Make -> Models lookup (`GetModelsForMake` / `GetModelsForMakeYear`).
 */
export async function getVehicleModelsByMake(make: string, year?: number): Promise<NhtsaModelItem[]> {
  const cleanMake = (make || '').trim();
  if (cleanMake.length < 2) {
    throw new AppError('Vehicle make name is required.', 400, 'INVALID_MAKE');
  }

  const url = year
    ? `${NHTSA_BASE}/GetModelsForMakeYear/make/${encodeURIComponent(cleanMake)}/modelyear/${year}?format=json`
    : `${NHTSA_BASE}/GetModelsForMake/${encodeURIComponent(cleanMake)}?format=json`;

  const payload = await fetchNhtsaJson<{
    Results?: Array<{ Make_ID?: number; Make_Name?: string; Model_ID?: number; Model_Name?: string }>;
  }>(url);

  return (payload?.Results || [])
    .filter((r) => Boolean(r.Model_Name))
    .map((r) => ({
      makeId: Number(r.Make_ID || 0),
      makeName: String(r.Make_Name || cleanMake),
      modelId: Number(r.Model_ID || 0),
      modelName: String(r.Model_Name || ''),
    }));
}

/**
 * Official NHTSA vPIC `GetParts` endpoint (manufacturer equipment/safety filings, e.g. brake hoses, lighting, plant codes).
 */
export async function getNhtsaManufacturerParts(params: {
  type?: number;
  manufacturer?: string;
}): Promise<NhtsaEquipmentPartItem[]> {
  const qs = new URLSearchParams({ format: 'json' });
  if (params.type) qs.set('type', String(params.type));
  if (params.manufacturer?.trim()) qs.set('manufacturer', params.manufacturer.trim());

  const url = `${NHTSA_BASE}/GetParts?${qs.toString()}`;
  const payload = await fetchNhtsaJson<{
    Results?: Array<{
      Name?: string;
      Type?: string;
      URL?: string;
      ManufacturerName?: string;
      ModelYearFrom?: string;
    }>;
  }>(url);

  return (payload?.Results || [])
    .filter((r) => Boolean(r.Name))
    .slice(0, 50)
    .map((r) => ({
      name: String(r.Name || ''),
      type: String(r.Type || ''),
      url: String(r.URL || ''),
      manufacturerName: String(r.ManufacturerName || ''),
      modelYear: r.ModelYearFrom ? String(r.ModelYearFrom) : undefined,
    }));
}
