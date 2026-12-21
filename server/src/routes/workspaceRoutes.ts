import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { validateBody } from '../middleware/validate.js';
import * as workspaceController from '../controllers/workspaceController.js';
import {
  acceptInvitationSchema,
  addCategorySchema,
  changeBusinessTypeSchema,
  createBranchSchema,
  createInvitationSchema,
  createWorkspaceSchema,
  saveDraftSchema,
  switchWorkspaceSchema,
  updateBusinessSettingsSchema,
} from '../schemas/workspaceSchemas.js';

const router = Router();

const inviteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many invitation requests. Please wait and try again.',
    },
  },
});

router.use(authMiddleware);

router.get('/', workspaceController.listWorkspaces);
router.post('/', validateBody(createWorkspaceSchema), workspaceController.createWorkspace);
router.post('/switch', validateBody(switchWorkspaceSchema), workspaceController.switchWorkspace);
router.put('/draft', validateBody(saveDraftSchema), workspaceController.saveDraft);
router.post('/invitations', inviteLimiter, validateBody(createInvitationSchema), workspaceController.createInvitation);
router.post('/invitations/accept', inviteLimiter, validateBody(acceptInvitationSchema), workspaceController.acceptInvitation);
router.patch('/:storeId/business-type', validateBody(changeBusinessTypeSchema), workspaceController.changeBusinessType);
router.patch('/:storeId/settings', validateBody(updateBusinessSettingsSchema), workspaceController.updateBusinessSettings);
router.post('/:storeId/branches', validateBody(createBranchSchema), workspaceController.createBranch);
router.post('/:storeId/categories', validateBody(addCategorySchema), workspaceController.addCategory);

export default router;
