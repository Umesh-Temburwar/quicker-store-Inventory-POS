import { Request, Response, NextFunction } from 'express';
import { sendSuccess } from '../utils/apiResponse.js';
import { AppError } from '../utils/AppError.js';
import { AutomotiveCategory } from '../types/automotive.js';
import { sharedBarcodeLookupService } from '../services/barcode/barcodeLookupService.js';
import { sharedAutomotiveBarcodeService } from '../services/automotive/automotiveBarcodeLookupService.js';
import {
  decodeVinViaNhtsa,
  getNhtsaManufacturerParts,
  getVehicleModelsByMake,
} from '../services/automotive/nhtsaVpicAdapter.js';

export const lookupAutomotive = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const body = req.body as {
      barcode?: string;
      oem_number?: string;
      part_number?: string;
      manufacturer?: string;
      query?: string;
      category?: AutomotiveCategory;
      store_id?: string;
    };

    const storeId = await sharedBarcodeLookupService.resolveStoreIdForUser(req.user?.id, body.store_id, req.user?.accessToken, req.user?.authUserId);
    const result = await sharedAutomotiveBarcodeService.lookupAutomotivePart({
      barcode: body.barcode,
      oemNumber: body.oem_number,
      partNumber: body.part_number,
      manufacturer: body.manufacturer,
      query: body.query,
      category: body.category,
      storeId,
      userId: req.user?.id,
      accessToken: req.user?.accessToken,
    });

    sendSuccess(res, result, result.found ? 'Automotive part matched' : 'No matching part found');
  } catch (error) {
    next(error);
  }
};

export const lookupAutomotiveByBarcode = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const code = decodeURIComponent(req.params.code || '').trim();
    if (!code) throw new AppError('Barcode parameter required', 400, 'INVALID_BARCODE');

    const requestedStoreId = typeof req.query.store_id === 'string' ? req.query.store_id : undefined;
    const storeId = await sharedBarcodeLookupService.resolveStoreIdForUser(req.user?.id, requestedStoreId, req.user?.accessToken, req.user?.authUserId);
    const result = await sharedAutomotiveBarcodeService.lookupAutomotivePart({
      barcode: code,
      category: typeof req.query.category === 'string' ? (req.query.category as AutomotiveCategory) : undefined,
      storeId,
      userId: req.user?.id,
      accessToken: req.user?.accessToken,
    });

    sendSuccess(res, result, result.found ? 'Automotive part matched' : 'No matching part found');
  } catch (error) {
    next(error);
  }
};

export const searchAutomotive = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const requestedStoreId = typeof req.query.store_id === 'string' ? req.query.store_id : undefined;
    const storeId = await sharedBarcodeLookupService.resolveStoreIdForUser(req.user?.id, requestedStoreId, req.user?.accessToken, req.user?.authUserId);

    const result = await sharedAutomotiveBarcodeService.lookupAutomotivePart({
      barcode: typeof req.query.barcode === 'string' ? req.query.barcode : undefined,
      oemNumber: typeof req.query.oem === 'string' ? req.query.oem : typeof req.query.oem_number === 'string' ? req.query.oem_number : undefined,
      partNumber: typeof req.query.mpn === 'string' ? req.query.mpn : typeof req.query.part_number === 'string' ? req.query.part_number : undefined,
      manufacturer: typeof req.query.manufacturer === 'string' ? req.query.manufacturer : undefined,
      query: typeof req.query.q === 'string' ? req.query.q : undefined,
      category: typeof req.query.category === 'string' ? (req.query.category as AutomotiveCategory) : undefined,
      storeId,
      userId: req.user?.id,
      accessToken: req.user?.accessToken,
    });

    sendSuccess(res, result, 'Automotive search completed');
  } catch (error) {
    next(error);
  }
};

export const registerAutomotivePart = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const data = await sharedAutomotiveBarcodeService.registerAutomotivePart({
      ...req.body,
      user_id: req.user?.id,
      accessToken: req.user?.accessToken,
    });
    sendSuccess(res, data, 'Automotive spare part registered', 201);
  } catch (error) {
    next(error);
  }
};

export const getAutomotiveSources = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const sources = sharedAutomotiveBarcodeService.getDataSourcesMatrix();
    const meta = sharedAutomotiveBarcodeService.getCategoriesAndManufacturers();
    sendSuccess(res, { sources, ...meta }, 'Automotive data sources fetched');
  } catch (error) {
    next(error);
  }
};

export const getAutomotiveCatalogMeta = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    sendSuccess(res, sharedAutomotiveBarcodeService.getCategoriesAndManufacturers(), 'Automotive catalog taxonomy fetched');
  } catch (error) {
    next(error);
  }
};

export const decodeVin = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const data = await decodeVinViaNhtsa(req.params.vin);
    sendSuccess(res, data, 'VIN decoded via NHTSA vPIC');
  } catch (error) {
    next(error);
  }
};

export const getNhtsaModels = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const yearRaw = typeof req.query.year === 'string' ? Number(req.query.year) : undefined;
    const year = yearRaw && Number.isFinite(yearRaw) ? yearRaw : undefined;
    const items = await getVehicleModelsByMake(req.params.make, year);
    sendSuccess(res, { make: req.params.make, year: year || null, models: items }, 'Models fetched via NHTSA vPIC');
  } catch (error) {
    next(error);
  }
};

export const getNhtsaParts = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const typeRaw = typeof req.query.type === 'string' ? Number(req.query.type) : undefined;
    const items = await getNhtsaManufacturerParts({
      type: typeRaw && Number.isFinite(typeRaw) ? typeRaw : undefined,
      manufacturer: typeof req.query.manufacturer === 'string' ? req.query.manufacturer : undefined,
    });
    sendSuccess(res, { items }, 'NHTSA equipment parts fetched');
  } catch (error) {
    next(error);
  }
};
