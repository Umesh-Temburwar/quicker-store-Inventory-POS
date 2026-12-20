import { z } from 'zod';

export const subscriptionPlanIdSchema = z.enum(['free', 'pro', 'business']);
export const paidPlanIdSchema = z.enum(['pro', 'business']);
export const billingCycleSchema = z.enum(['monthly', 'yearly']);

export const startCheckoutSchema = z.object({
  planId: paidPlanIdSchema,
  billingCycle: billingCycleSchema.default('monthly'),
  idempotencyKey: z.string().min(6).max(200).optional(),
});

export const verifyPaymentSchema = z.object({
  paymentId: z.string().uuid(),
  providerPaymentId: z.string().min(4).max(120).optional(),
});

export const changePlanSchema = z.object({
  planId: subscriptionPlanIdSchema,
  billingCycle: billingCycleSchema.default('monthly'),
  idempotencyKey: z.string().min(6).max(200).optional(),
});

export type StartCheckoutInput = z.infer<typeof startCheckoutSchema>;
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
export type ChangePlanInput = z.infer<typeof changePlanSchema>;
