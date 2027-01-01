import { Router } from 'express';
import authRoutes from './authRoutes.js';
import productRoutes from './productRoutes.js';
import categoryRoutes from './categoryRoutes.js';
import brandRoutes from './brandRoutes.js';
import unitRoutes from './unitRoutes.js';
import supplierRoutes from './supplierRoutes.js';
import stockRoutes from './stockRoutes.js';
import aiRoutes from './aiRoutes.js';
import ecommerceRoutes from './ecommerceRoutes.js';
import riderRoutes from './riderRoutes.js';
import superAdminRoutes from './superAdminRoutes.js';
import subscriptionRoutes from './subscriptionRoutes.js';
import workspaceRoutes from './workspaceRoutes.js';
import barcodeRoutes from './barcodeRoutes.js';
import integrationRoutes from './integrationRoutes.js';
import automotiveRoutes from './automotiveRoutes.js';

const router = Router();

router.use('/auth', authRoutes);
router.use('/products', productRoutes);
router.use('/barcode', barcodeRoutes);
router.use('/integrations', integrationRoutes);
router.use('/automotive', automotiveRoutes);
router.use('/categories', categoryRoutes);
router.use('/brands', brandRoutes);
router.use('/units', unitRoutes);
router.use('/suppliers', supplierRoutes);
router.use('/stock', stockRoutes);
router.use('/ai', aiRoutes);
router.use('/ecommerce', ecommerceRoutes);
router.use('/rider', riderRoutes);
router.use('/super-admin', superAdminRoutes);
router.use('/subscriptions', subscriptionRoutes);
router.use('/workspaces', workspaceRoutes);

export default router;

