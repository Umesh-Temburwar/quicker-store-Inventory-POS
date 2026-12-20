import { Router } from 'express';
import * as subscriptionController from '../controllers/subscriptionController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { validateBody } from '../middleware/validate.js';
import {
  startCheckoutSchema,
  verifyPaymentSchema,
  changePlanSchema,
  notificationPreferencesSchema,
} from '../schemas/subscriptionSchemas.js';

const router = Router();

// Every subscription action requires an authenticated Shop Owner / worker
router.use(authMiddleware);

router.get('/me', subscriptionController.getSubscription);
router.post('/activate-free', subscriptionController.activateFree);
router.post('/checkout', validateBody(startCheckoutSchema), subscriptionController.startCheckout);
router.post('/verify-payment', validateBody(verifyPaymentSchema), subscriptionController.verifyPayment);
router.post('/change-plan', validateBody(changePlanSchema), subscriptionController.changePlan);
router.post('/cancel', subscriptionController.cancel);

// Phase 94 — owner billing invoices + notification preferences
router.get('/invoices', subscriptionController.getInvoices);
router.get('/notification-preferences', subscriptionController.getNotificationPreferences);
router.post(
  '/notification-preferences',
  validateBody(notificationPreferencesSchema),
  subscriptionController.saveNotificationPreferences
);

export default router;
