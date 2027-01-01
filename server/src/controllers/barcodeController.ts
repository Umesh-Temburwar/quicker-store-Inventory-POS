import { Request, Response, NextFunction } from 'express';
import { sendSuccess } from '../utils/apiResponse.js';
import { AppError } from '../utils/AppError.js';
import { sharedBarcodeLookupService } from '../services/barcode/barcodeLookupService.js';
import { BarcodeSymbology, BusinessIndustry } from '../types/barcode.js';

export const lookupByCodeParam = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const code = decodeURIComponent(req.params.code || '').trim();
    if (!code) {
      throw new AppError('Barcode parameter is required', 400, 'INVALID_BARCODE');
    }

    const requestedStoreId =
      typeof req.query.store_id === 'string' ? req.query.store_id : undefined;
    const resolvedStoreId = await sharedBarcodeLookupService.resolveStoreIdForUser(
      req.user?.id,
      requestedStoreId,
      req.user?.accessToken,
      req.user?.authUserId
    );

    const result = await sharedBarcodeLookupService.lookupBarcode({
      barcode: code,
      storeId: resolvedStoreId,
      userId: req.user?.id,
      accessToken: req.user?.accessToken,
      industryHint:
        typeof req.query.industry === 'string'
          ? (req.query.industry as BusinessIndustry)
          : undefined,
      categoryHint: typeof req.query.category === 'string' ? req.query.category : undefined,
      countryHint: typeof req.query.country === 'string' ? req.query.country : undefined,
      preferExternal: req.query.prefer_external === 'true',
      includeExternal: req.query.include_external === 'true',
      bypassCache: req.query.bypass_cache === 'true',
    });

    sendSuccess(res, result, result.found ? 'Product found' : 'Product not found');
  } catch (error) {
    next(error);
  }
};

export const lookupByBody = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const body = req.body as {
      barcode: string;
      store_id?: string;
      industry?: BusinessIndustry;
      category?: string;
      country?: string;
      format_hint?: BarcodeSymbology;
      prefer_external?: boolean;
      include_external?: boolean;
      bypass_cache?: boolean;
    };

    const resolvedStoreId = await sharedBarcodeLookupService.resolveStoreIdForUser(
      req.user?.id,
      body.store_id,
      req.user?.accessToken,
      req.user?.authUserId
    );

    const result = await sharedBarcodeLookupService.lookupBarcode({
      barcode: body.barcode,
      storeId: resolvedStoreId,
      userId: req.user?.id,
      accessToken: req.user?.accessToken,
      industryHint: body.industry,
      categoryHint: body.category,
      countryHint: body.country,
      formatHint: body.format_hint,
      preferExternal: body.prefer_external,
      includeExternal: body.include_external,
      bypassCache: body.bypass_cache,
    });

    sendSuccess(res, result, result.found ? 'Product found' : 'Product not found');
  } catch (error) {
    next(error);
  }
};

export const registerManualProduct = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await sharedBarcodeLookupService.registerManualBarcode({
      ...req.body,
      user_id: req.user?.id,
      user_role: req.user?.role,
      accessToken: req.user?.accessToken,
    });
    sendSuccess(res, result, 'Product registered successfully', 201);
  } catch (error) {
    next(error);
  }
};

export const getProvidersList = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const data = sharedBarcodeLookupService.getProvidersOverview();
    sendSuccess(res, data, 'Barcode providers fetched successfully');
  } catch (error) {
    next(error);
  }
};

export const getIntegrationsOverview = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const requestedStoreId =
      typeof req.query.store_id === 'string' ? req.query.store_id : undefined;
    const storeId = await sharedBarcodeLookupService.resolveStoreIdForUser(
      req.user?.id,
      requestedStoreId,
      req.user?.accessToken,
      req.user?.authUserId
    );
    const data = await sharedBarcodeLookupService.getIntegrationsDashboard(storeId, req.user?.accessToken);
    sendSuccess(res, data, 'Integrations dashboard fetched successfully');
  } catch (error) {
    next(error);
  }
};

export const toggleProvider = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { providerId } = req.params;
    const { enabled } = req.body as { enabled: boolean };
    const updated = await sharedBarcodeLookupService.toggleProviderConfig(
      providerId,
      enabled,
      req.user?.id,
      req.user?.accessToken
    );
    sendSuccess(res, updated, `Provider '${providerId}' updated`);
  } catch (error) {
    next(error);
  }
};

export const getHistory = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const requestedStoreId =
      typeof req.query.store_id === 'string' ? req.query.store_id : undefined;
    const limit = Number(req.query.limit || 50);
    const storeId = await sharedBarcodeLookupService.resolveStoreIdForUser(
      req.user?.id,
      requestedStoreId,
      req.user?.accessToken,
      req.user?.authUserId
    );
    const items = await sharedBarcodeLookupService.getLookupHistory(storeId, limit, req.user?.accessToken);
    sendSuccess(res, { items }, 'Barcode lookup history fetched');
  } catch (error) {
    next(error);
  }
};

export const getUnknownBarcodes = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const requestedStoreId =
      typeof req.query.store_id === 'string' ? req.query.store_id : undefined;
    const limit = Number(req.query.limit || 50);
    const storeId = await sharedBarcodeLookupService.resolveStoreIdForUser(
      req.user?.id,
      requestedStoreId,
      req.user?.accessToken,
      req.user?.authUserId
    );
    const items = await sharedBarcodeLookupService.getUnknownBarcodes(storeId, limit, req.user?.accessToken);
    sendSuccess(res, { items }, 'Unknown barcode queue fetched');
  } catch (error) {
    next(error);
  }
};

export const searchProductsCombined = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : typeof req.query.search === 'string' ? req.query.search : '';
    const requestedStoreId =
      typeof req.query.store_id === 'string' ? req.query.store_id : undefined;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 30)));
    const storeId = await sharedBarcodeLookupService.resolveStoreIdForUser(
      req.user?.id,
      requestedStoreId,
      req.user?.accessToken,
      req.user?.authUserId
    );
    const data = await sharedBarcodeLookupService.searchCombinedProducts(q, storeId, limit, req.user?.accessToken);
    sendSuccess(res, data, 'Products search completed');
  } catch (error) {
    next(error);
  }
};

export const searchGlobalCatalogue = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : typeof req.query.search === 'string' ? req.query.search : '';
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 30)));
    const data = await sharedBarcodeLookupService.searchGlobalCatalogue(q, limit, req.user?.accessToken);
    sendSuccess(res, data, 'Global catalogue search completed');
  } catch (error) {
    next(error);
  }
};

export const submitGlobalVerification = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const data = await sharedBarcodeLookupService.submitForGlobalVerification({
      ...req.body,
      user_id: req.user?.id,
      user_role: req.user?.role,
      accessToken: req.user?.accessToken,
    });
    sendSuccess(res, data, 'Submitted for global catalogue verification', 201);
  } catch (error) {
    next(error);
  }
};

export const approveGlobalVerification = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const data = await sharedBarcodeLookupService.approveGlobalSubmission(
      req.params.id,
      req.user?.role,
      req.user?.accessToken
    );
    sendSuccess(res, data, 'Global catalogue submission approved');
  } catch (error) {
    next(error);
  }
};
