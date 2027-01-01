import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as barcodeController from '../controllers/barcodeController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import {
  barcodeLookupBodySchema,
  historyQuerySchema,
  manualRegistrationSchema,
} from '../schemas/barcodeSchemas.js';

const router = Router();

const barcodeLookupLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_BARCODE_LOOKUPS',
      message: 'Too many barcode lookup requests. Please wait a moment and retry.',
    },
  },
});

router.use(authMiddleware);

router.get(
  '/history',
  requireRole('admin', 'owner', 'manager', 'cashier', 'inventory_staff', 'super_admin'),
  validateQuery(historyQuerySchema),
  barcodeController.getHistory
);

router.get(
  '/providers',
  requireRole('admin', 'owner', 'manager', 'super_admin'),
  barcodeController.getProvidersList
);

router.get(
  '/unknown',
  requireRole('admin', 'owner', 'manager', 'inventory_staff', 'super_admin'),
  validateQuery(historyQuerySchema),
  barcodeController.getUnknownBarcodes
);

router.post(
  '/lookup',
  barcodeLookupLimiter,
  requireRole('admin', 'owner', 'manager', 'cashier', 'inventory_staff', 'packer', 'super_admin'),
  validateBody(barcodeLookupBodySchema),
  barcodeController.lookupByBody
);

router.post(
  '/manual-registration',
  requireRole('admin', 'owner', 'manager', 'inventory_staff', 'super_admin'),
  validateBody(manualRegistrationSchema),
  barcodeController.registerManualProduct
);

// Must stay AFTER static routes (/history, /providers, /unknown, /lookup, /manual-registration)
router.get(
  '/:code',
  barcodeLookupLimiter,
  requireRole('admin', 'owner', 'manager', 'cashier', 'inventory_staff', 'packer', 'super_admin'),
  barcodeController.lookupByCodeParam
);

export default router;
