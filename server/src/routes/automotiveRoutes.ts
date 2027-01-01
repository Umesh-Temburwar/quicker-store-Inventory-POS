import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as automotiveController from '../controllers/automotiveController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { validateBody } from '../middleware/validate.js';
import {
  automotiveLookupBodySchema,
  registerAutomotivePartSchema,
} from '../schemas/automotiveSchemas.js';

const router = Router();

const autoLookupLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many automotive lookup requests. Please wait and retry.',
    },
  },
});

router.use(authMiddleware);

router.get(
  '/sources',
  requireRole('admin', 'owner', 'manager', 'cashier', 'inventory_staff', 'super_admin'),
  automotiveController.getAutomotiveSources
);

router.get(
  '/manufacturers',
  requireRole('admin', 'owner', 'manager', 'cashier', 'inventory_staff', 'super_admin'),
  automotiveController.getAutomotiveCatalogMeta
);

router.get(
  '/search',
  autoLookupLimiter,
  requireRole('admin', 'owner', 'manager', 'cashier', 'inventory_staff', 'super_admin'),
  automotiveController.searchAutomotive
);

router.get(
  '/barcode/:code',
  autoLookupLimiter,
  requireRole('admin', 'owner', 'manager', 'cashier', 'inventory_staff', 'packer', 'super_admin'),
  automotiveController.lookupAutomotiveByBarcode
);

router.post(
  '/lookup',
  autoLookupLimiter,
  requireRole('admin', 'owner', 'manager', 'cashier', 'inventory_staff', 'packer', 'super_admin'),
  validateBody(automotiveLookupBodySchema),
  automotiveController.lookupAutomotive
);

router.post(
  '/parts',
  requireRole('admin', 'owner', 'manager', 'inventory_staff', 'super_admin'),
  validateBody(registerAutomotivePartSchema),
  automotiveController.registerAutomotivePart
);

// Official Free NHTSA vPIC Vehicle / VIN / Equipment Registry Endpoints
router.get(
  '/vin/:vin',
  autoLookupLimiter,
  requireRole('admin', 'owner', 'manager', 'cashier', 'inventory_staff', 'super_admin'),
  automotiveController.decodeVin
);

router.get(
  '/vehicles/:make/models',
  autoLookupLimiter,
  requireRole('admin', 'owner', 'manager', 'cashier', 'inventory_staff', 'super_admin'),
  automotiveController.getNhtsaModels
);

router.get(
  '/nhtsa-parts',
  autoLookupLimiter,
  requireRole('admin', 'owner', 'manager', 'inventory_staff', 'super_admin'),
  automotiveController.getNhtsaParts
);

export default router;
