import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as authController from '../controllers/authController.js';
import { validateBody } from '../middleware/validate.js';
import { loginSchema, registerSchema, forgotPasswordSchema, publicSignupSchema } from '../schemas/authSchemas.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/rbacMiddleware.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many authentication attempts. Please try again shortly.',
    },
  },
});

router.post('/login', authLimiter, validateBody(loginSchema), authController.login);
router.post('/signup', authLimiter, validateBody(publicSignupSchema), authController.publicSignup);
router.post(
  '/register',
  authMiddleware,
  requireRole('super_admin', 'owner', 'admin', 'store_admin'),
  validateBody(registerSchema),
  authController.register
);
router.post('/forgot-password', authLimiter, validateBody(forgotPasswordSchema), authController.forgotPassword);
router.get('/me', authMiddleware, authController.getMe);
router.post('/logout', authMiddleware, authController.logout);
router.delete('/account', authMiddleware, authController.deleteMyAccount);

export default router;

