import { Request, Response, NextFunction } from 'express';
import { sendSuccess } from '../utils/apiResponse.js';
import { AppError } from '../utils/AppError.js';
import * as workspaceService from '../services/workspaceService.js';
import type {
  AcceptInvitationInput,
  AddCategoryInput,
  ChangeBusinessTypeInput,
  CreateBranchInput,
  CreateInvitationInput,
  CreateWorkspaceInput,
  SaveDraftInput,
  SwitchWorkspaceInput,
  UpdateBusinessSettingsInput,
} from '../schemas/workspaceSchemas.js';

const getCaller = (req: Request): workspaceService.WorkspaceCaller => {
  if (!req.user) {
    throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
  }
  const authHeader = req.headers.authorization || '';
  const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const accessToken = rawToken && !rawToken.startsWith('dev-token-') ? rawToken : null;
  return {
    userId: req.user.id,
    email: req.user.email,
    role: req.user.role,
    fullName: req.user.fullName,
    accessToken,
  };
};

export const listWorkspaces = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await workspaceService.getMyWorkspaces(getCaller(req));
    res.setHeader('X-Workspace-Source', result.source);
    sendSuccess(res, result.data);
  } catch (err) {
    next(err);
  }
};

export const createWorkspace = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await workspaceService.createWorkspace(getCaller(req), req.body as CreateWorkspaceInput);
    res.setHeader('X-Workspace-Source', result.source);
    sendSuccess(res, result.data, 'Business workspace ready', result.data.already_created ? 200 : 201);
  } catch (err) {
    next(err);
  }
};

export const switchWorkspace = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const body = req.body as SwitchWorkspaceInput;
    const result = await workspaceService.switchWorkspace(getCaller(req), body.storeId, body.branchId);
    res.setHeader('X-Workspace-Source', result.source);
    sendSuccess(res, result.data, 'Workspace switched');
  } catch (err) {
    next(err);
  }
};

export const saveDraft = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await workspaceService.saveDraft(getCaller(req), req.body as SaveDraftInput);
    res.setHeader('X-Workspace-Source', result.source);
    sendSuccess(res, result.data, 'Onboarding draft saved');
  } catch (err) {
    next(err);
  }
};

export const createInvitation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await workspaceService.createInvitation(getCaller(req), req.body as CreateInvitationInput);
    res.setHeader('X-Workspace-Source', result.source);
    sendSuccess(res, result.data, 'Invitation created', 201);
  } catch (err) {
    next(err);
  }
};

export const acceptInvitation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const body = req.body as AcceptInvitationInput;
    const result = await workspaceService.acceptInvitation(getCaller(req), body.token);
    res.setHeader('X-Workspace-Source', result.source);
    sendSuccess(res, result.data, 'Invitation accepted');
  } catch (err) {
    next(err);
  }
};

export const changeBusinessType = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await workspaceService.changeBusinessType(
      getCaller(req),
      req.params.storeId,
      req.body as ChangeBusinessTypeInput
    );
    res.setHeader('X-Workspace-Source', result.source);
    sendSuccess(res, result.data, 'Business type updated without deleting data');
  } catch (err) {
    next(err);
  }
};

export const updateBusinessSettings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await workspaceService.updateBusinessSettings(
      getCaller(req),
      req.params.storeId,
      req.body as UpdateBusinessSettingsInput
    );
    res.setHeader('X-Workspace-Source', result.source);
    sendSuccess(res, result.data, 'Business settings updated');
  } catch (err) {
    next(err);
  }
};

export const createBranch = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await workspaceService.createBranch(
      getCaller(req),
      req.params.storeId,
      req.body as CreateBranchInput
    );
    res.setHeader('X-Workspace-Source', result.source);
    sendSuccess(res, result.data, 'Branch created', 201);
  } catch (err) {
    next(err);
  }
};

export const addCategory = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await workspaceService.addCategory(
      getCaller(req),
      req.params.storeId,
      req.body as AddCategoryInput
    );
    res.setHeader('X-Workspace-Source', result.source);
    sendSuccess(res, result.data, 'Category saved', 201);
  } catch (err) {
    next(err);
  }
};
