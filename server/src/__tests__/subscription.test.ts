import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../index.js';

const AUTH = { Authorization: 'Bearer dev-token-owner' };

describe('SaaS Subscription + Payment-Gateway Simulation API', { timeout: 20000 }, () => {
  it('rejects unauthenticated subscription access', async () => {
    const res = await request(app).get('/api/v1/subscriptions/me');
    expect(res.status).toBe(401);
  });

  it('rejects invalid checkout payloads', async () => {
    const res = await request(app)
      .post('/api/v1/subscriptions/checkout')
      .set(AUTH)
      .send({ planId: 'not-a-plan' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('enforces the full subscription state machine end to end', async () => {
    // 1. Starter Free activates immediately (no payment)
    const free = await request(app).post('/api/v1/subscriptions/activate-free').set(AUTH);
    expect(free.status).toBe(200);
    expect(free.body.data.plan_id).toBe('free');
    expect(free.body.data.status).toBe('active');
    // Supabase is not configured in tests -> the in-memory gateway simulation answers
    expect(free.headers['x-subscription-source']).toBe('simulation');

    // 2. Paid checkout -> pending_payment + a 'created' payment (never active)
    const checkout = await request(app)
      .post('/api/v1/subscriptions/checkout')
      .set(AUTH)
      .send({ planId: 'pro', billingCycle: 'monthly', idempotencyKey: 'test-idem-key-1' });
    expect(checkout.status).toBe(200);
    expect(checkout.body.data.subscription.status).toBe('pending_payment');
    expect(checkout.body.data.subscription.plan_id).toBe('pro');
    expect(checkout.body.data.subscription.amount_inr).toBeGreaterThan(0);
    expect(checkout.body.data.payment.status).toBe('created');
    const paymentId: string = checkout.body.data.payment.id;

    // 3. Idempotent retry with the same key reuses the payment
    const retry = await request(app)
      .post('/api/v1/subscriptions/checkout')
      .set(AUTH)
      .send({ planId: 'pro', billingCycle: 'monthly', idempotencyKey: 'test-idem-key-1' });
    expect(retry.status).toBe(200);
    expect(retry.body.data.payment.id).toBe(paymentId);

    // 4. Server-side verification activates the paid plan
    const verify = await request(app)
      .post('/api/v1/subscriptions/verify-payment')
      .set(AUTH)
      .send({ paymentId });
    expect(verify.status).toBe(200);
    expect(verify.body.data.payment_status).toBe('verified');
    expect(verify.body.data.subscription.status).toBe('active');
    expect(verify.body.data.subscription.current_period_end).toBeTruthy();

    // 5. Re-verifying is idempotent
    const verifyAgain = await request(app)
      .post('/api/v1/subscriptions/verify-payment')
      .set(AUTH)
      .send({ paymentId });
    expect(verifyAgain.status).toBe(200);
    expect(verifyAgain.body.data.subscription.status).toBe('active');

    // 6. Cancelling a paid plan falls back to Starter Free (shop never locked out)
    const cancel = await request(app).post('/api/v1/subscriptions/cancel').set(AUTH);
    expect(cancel.status).toBe(200);
    expect(cancel.body.data.plan_id).toBe('free');
    expect(cancel.body.data.status).toBe('active');
  });
});
