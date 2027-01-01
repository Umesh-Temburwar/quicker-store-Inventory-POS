import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as barcodeController from '../controllers/barcodeController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import {
  barcodeLookupBodySchema,
  globalSubmissionSchema,
  historyQuerySchema,
  manualRegistrationSchema,
} from '../schemas/barcodeSchemas.js';

const router = Router();

const AUTHORIZED_STAFF_ROLES = [
  'admin',
  'owner',
  'store_admin',
  'store_manager',
  'manager',
  'cashier',
  'inventory_staff',
  'packer',
  'super_admin',
] as const;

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
  requireRole(...AUTHORIZED_STAFF_ROLES),
  validateQuery(historyQuerySchema),
  barcodeController.getHistory
);

router.get(
  '/providers',
  requireRole(...AUTHORIZED_STAFF_ROLES),
  barcodeController.getProvidersList
);

router.get(
  '/unknown',
  requireRole(...AUTHORIZED_STAFF_ROLES),
  validateQuery(historyQuerySchema),
  barcodeController.getUnknownBarcodes
);

router.get(
  '/global-search',
  barcodeLookupLimiter,
  requireRole(...AUTHORIZED_STAFF_ROLES),
  barcodeController.searchGlobalCatalogue
);

router.post(
  '/lookup',
  barcodeLookupLimiter,
  requireRole(...AUTHORIZED_STAFF_ROLES),
  validateBody(barcodeLookupBodySchema),
  barcodeController.lookupByBody
);

router.post(
  '/manual-registration',
  requireRole('admin', 'owner', 'store_admin', 'store_manager', 'manager', 'inventory_staff', 'super_admin'),
  validateBody(manualRegistrationSchema),
  barcodeController.registerManualProduct
);

router.post(
  '/submit-global',
  requireRole(...AUTHORIZED_STAFF_ROLES),
  validateBody(globalSubmissionSchema),
  barcodeController.submitGlobalVerification
);

router.patch(
  '/global-verify/:id',
  requireRole('super_admin'),
  barcodeController.approveGlobalVerification
);

// Must stay AFTER static routes (/history, /providers, /unknown, /global-search, /lookup, /manual-registration, /submit-global)
router.get(
  '/:code',
  barcodeLookupLimiter,
  requireRole(...AUTHORIZED_STAFF_ROLES),
  barcodeController.lookupByCodeParam
);

export default router;
