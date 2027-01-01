import { Router } from 'express';
import * as barcodeController from '../controllers/barcodeController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { validateBody } from '../middleware/validate.js';
import { toggleProviderSchema } from '../schemas/barcodeSchemas.js';

const router = Router();

router.use(authMiddleware);

router.get(
  '/',
  requireRole('admin', 'owner', 'store_admin', 'store_manager', 'manager', 'cashier', 'inventory_staff', 'super_admin'),
  barcodeController.getIntegrationsOverview
);

router.get(
  '/status',
  requireRole('admin', 'owner', 'store_admin', 'store_manager', 'manager', 'cashier', 'inventory_staff', 'super_admin'),
  barcodeController.getIntegrationsOverview
);

router.patch(
  '/providers/:providerId',
  requireRole('admin', 'owner', 'super_admin'),
  validateBody(toggleProviderSchema),
  barcodeController.toggleProvider
);

export default router;
