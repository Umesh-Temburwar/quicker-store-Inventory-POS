import { Request, Response, NextFunction } from 'express';
import * as subscriptionService from '../services/subscriptionService.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { AppError } from '../utils/AppError.js';
import {
  StartCheckoutInput,
  VerifyPaymentInput,
  ChangePlanInput,
  NotificationPreferencesInput,
} from '../schemas/subscriptionSchemas.js';

const buildContext = (req: Request): subscriptionService.SubscriptionContext => {
  if (!req.user) throw new AppError('Authentication required', 401, 'UNAUTHORIZED');

  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  // Only real Supabase JWTs may be used for user-scoped RPCs (not dev mocks)
  const accessToken = bearer && !bearer.startsWith('dev-token-') ? bearer : null;

  return {
    userId: req.user.id,
    storeId: req.user.storeId,
    ownerProfileId: req.user.id,
    accessToken,
  };
};

const respond = (
  res: Response,
  result: subscriptionService.SubscriptionResult,
  message: string
): void => {
  // Tells clients whether Supabase RPCs or the in-memory simulation answered,
  // so a client with its own Supabase access never trusts a simulated payload.
  res.setHeader('X-Subscription-Source', result.source);
  sendSuccess(res, result.data, message);
};

export const getSubscription = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    respond(res, await subscriptionService.getMySubscription(buildContext(req)), 'Subscription fetched successfully');
  } catch (error) {
    next(error);
  }
};

export const activateFree = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    respond(res, await subscriptionService.activateFreeSubscription(buildContext(req)), 'Starter Free plan activated');
  } catch (error) {
    next(error);
  }
};

export const startCheckout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const input = req.body as StartCheckoutInput;
    respond(res, await subscriptionService.startPaidCheckout(buildContext(req), input), 'Checkout started — awaiting payment verification');
  } catch (error) {
    next(error);
  }
};

export const verifyPayment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const input = req.body as VerifyPaymentInput;
    respond(res, await subscriptionService.verifySubscriptionPayment(buildContext(req), input), 'Payment verified');
  } catch (error) {
    next(error);
  }
};

export const changePlan = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const input = req.body as ChangePlanInput;
    respond(res, await subscriptionService.changeSubscriptionPlan(buildContext(req), input), 'Subscription plan updated');
  } catch (error) {
    next(error);
  }
};

export const cancel = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    respond(res, await subscriptionService.cancelSubscription(buildContext(req)), 'Subscription cancelled');
  } catch (error) {
    next(error);
  }
};

export const getInvoices = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const limit = Number.parseInt(String(req.query.limit ?? ''), 10);
    respond(
      res,
      await subscriptionService.getSubscriptionPayments(buildContext(req), Number.isFinite(limit) ? limit : 24),
      'Invoice history fetched successfully'
    );
  } catch (error) {
    next(error);
  }
};

export const getNotificationPreferences = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    respond(
      res,
      await subscriptionService.getNotificationPreferences(buildContext(req)),
      'Notification preferences fetched successfully'
    );
  } catch (error) {
    next(error);
  }
};

export const saveNotificationPreferences = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const input = req.body as NotificationPreferencesInput;
    respond(
      res,
      await subscriptionService.saveNotificationPreferences(buildContext(req), input),
      'Notification preferences saved'
    );
  } catch (error) {
    next(error);
  }
};
