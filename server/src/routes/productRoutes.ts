import { Router } from 'express';
import * as productController from '../controllers/productController.js';
import * as barcodeController from '../controllers/barcodeController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { createProductSchema, updateProductSchema, productQuerySchema } from '../schemas/productSchemas.js';

const router = Router();

router.get(
  '/',
  authMiddleware,
  requireRole('admin', 'owner', 'manager', 'cashier'),
  validateQuery(productQuerySchema),
  productController.listProducts
);

router.get(
  '/search',
  authMiddleware,
  requireRole('admin', 'owner', 'manager', 'cashier', 'inventory_staff'),
  barcodeController.searchProductsCombined
);

router.get(
  '/barcode/:code',
  authMiddleware,
  requireRole('admin', 'owner', 'manager', 'cashier', 'inventory_staff'),
  barcodeController.lookupByCodeParam
);

router.get(
  '/lookup-official-image',
  authMiddleware,
  requireRole('admin', 'owner'),
  productController.lookupOfficialImage
);

router.get(
  '/:id',
  authMiddleware,
  requireRole('admin', 'owner', 'manager', 'cashier'),
  productController.getProduct
);

router.post(
  '/',
  authMiddleware,
  requireRole('admin', 'owner', 'manager'),
  validateBody(createProductSchema),
  productController.createProduct
);

router.put(
  '/:id',
  authMiddleware,
  requireRole('admin', 'owner', 'manager'),
  validateBody(updateProductSchema),
  productController.updateProduct
);

router.delete(
  '/:id',
  authMiddleware,
  requireRole('admin', 'owner'),
  productController.deleteProduct
);

export default router;

