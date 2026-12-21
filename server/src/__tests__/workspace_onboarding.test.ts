import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../index.js';
import { resetSimulatedWorkspaces } from '../services/workspaceService.js';

// Deterministic dev identities (mirrors server/src/middleware/authMiddleware.ts)
const OWNER = { Authorization: 'Bearer dev-token-owner' }; // owner@dairy.local  -> ...0009
const CUSTOMER = { Authorization: 'Bearer dev-token-customer' }; // customer@dairy.local -> ...0001
const MANAGER = { Authorization: 'Bearer dev-token-manager-bob' }; // manager@dairy.local -> ...0002
const SUPER_ADMIN = { Authorization: 'Bearer dev-token-super_admin' }; // super_admin@dairy.local

const basePayload = (overrides: Record<string, unknown> = {}) => ({
  businessName: 'Sunrise Provisions',
  primaryBusinessType: 'grocery',
  selectedCategories: [
    { key: 'grocery', name: 'Grocery' },
    { key: 'dairy', name: 'Dairy' },
  ],
  ...overrides,
});

describe('Phase 98 — Workspace onboarding, auth & multi-tenant authorization', { timeout: 20000 }, () => {
  beforeEach(() => {
    resetSimulatedWorkspaces();
  });

  // -----------------------------------------------------------------------
  // Authentication guard
  // -----------------------------------------------------------------------
  it('rejects unauthenticated workspace access', async () => {
    const list = await request(app).get('/api/v1/workspaces');
    expect(list.status).toBe(401);
    expect(list.body.error.code).toBe('UNAUTHORIZED');

    const create = await request(app).post('/api/v1/workspaces').send({
      idempotencyKey: 'no-auth-key',
      payload: basePayload(),
    });
    expect(create.status).toBe(401);
  });

  // -----------------------------------------------------------------------
  // Payload validation (Zod)
  // -----------------------------------------------------------------------
  it('rejects malformed onboarding payloads', async () => {
    const missing = await request(app).post('/api/v1/workspaces').set(OWNER).send({});
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('VALIDATION_ERROR');

    const shortName = await request(app)
      .post('/api/v1/workspaces')
      .set(OWNER)
      .send({ idempotencyKey: 'ws-key-0001', payload: basePayload({ businessName: 'A' }) });
    expect(shortName.status).toBe(400);
    expect(shortName.body.error.code).toBe('VALIDATION_ERROR');

    const noCategories = await request(app)
      .post('/api/v1/workspaces')
      .set(OWNER)
      .send({
        idempotencyKey: 'ws-key-0002',
        payload: basePayload({ selectedCategories: [] }),
      });
    expect(noCategories.status).toBe(400);
    expect(noCategories.body.error.code).toBe('VALIDATION_ERROR');

    const badSwitch = await request(app)
      .post('/api/v1/workspaces/switch')
      .set(OWNER)
      .send({ storeId: 'not-a-uuid' });
    expect(badSwitch.status).toBe(400);
    expect(badSwitch.body.error.code).toBe('VALIDATION_ERROR');
  });

  // -----------------------------------------------------------------------
  // New business onboarding — full lifecycle
  // -----------------------------------------------------------------------
  it('completes the full owner onboarding lifecycle end to end', async () => {
    // 1. Save & resume an onboarding draft
    const draft = await request(app).put('/api/v1/workspaces/draft').set(OWNER).send({
      currentStep: 3,
      completedSteps: [1, 2],
      payload: { businessName: 'Sunrise Provisions' },
    });
    expect(draft.status).toBe(200);
    expect(draft.body.data.current_step).toBe(3);
    expect(draft.headers['x-workspace-source']).toBe('simulation');
    const draftId: string = draft.body.data.id;
    expect(draftId).toBeTruthy();

    const resumed = await request(app).get('/api/v1/workspaces').set(OWNER);
    expect(resumed.body.data.draft.id).toBe(draftId);

    // 2. Create the business workspace (single shop + 2 categories)
    const created = await request(app)
      .post('/api/v1/workspaces')
      .set(OWNER)
      .send({ idempotencyKey: 'idem-owner-0001', draftId, payload: basePayload() });
    expect(created.status).toBe(201);
    expect(created.body.message).toBe('Business workspace ready');
    const storeId: string = created.body.data.store_id;
    const branchId: string = created.body.data.branch_id;
    expect(storeId).toBeTruthy();
    expect(branchId).toBeTruthy();

    // 3. Duplicate registration is prevented via idempotency key
    const dup = await request(app)
      .post('/api/v1/workspaces')
      .set(OWNER)
      .send({ idempotencyKey: 'idem-owner-0001', payload: basePayload() });
    expect(dup.status).toBe(200);
    expect(dup.body.data.already_created).toBe(true);
    expect(dup.body.data.store_id).toBe(storeId);

    // 4. Listing reflects the created workspace and a completed draft
    const afterCreate = await request(app).get('/api/v1/workspaces').set(OWNER);
    expect(afterCreate.body.data.draft).toBeNull();
    expect(afterCreate.body.data.workspaces).toHaveLength(1);
    expect(afterCreate.body.data.workspaces[0].is_primary_owner).toBe(true);
    expect(afterCreate.body.data.workspaces[0].role).toBe('Owner');
    expect(afterCreate.body.data.workspaces[0].categories).toHaveLength(2);

    // 5. Switch into the workspace (branch selection)
    const switched = await request(app)
      .post('/api/v1/workspaces/switch')
      .set(OWNER)
      .send({ storeId, branchId });
    expect(switched.status).toBe(200);
    expect(switched.body.data.store_id).toBe(storeId);
    expect(switched.body.data.branch_id).toBe(branchId);
    expect(switched.body.data.is_store_owner).toBe(true);

    // 5b. Selecting a branch that does not belong to the business is rejected
    const badBranch = await request(app)
      .post('/api/v1/workspaces/switch')
      .set(OWNER)
      .send({ storeId, branchId: '11111111-1111-1111-1111-111111111111' });
    expect(badBranch.status).toBe(400);
    expect(badBranch.body.error.code).toBe('INVALID_BRANCH');

    // 6. Add a second branch
    const branch = await request(app).post(`/api/v1/workspaces/${storeId}/branches`).set(OWNER).send({
      branchCode: 'br-west',
      name: 'West Wing',
      branchType: 'branch',
    });
    expect(branch.status).toBe(201);
    expect(branch.body.data.branch_code).toBe('BR-WEST');

    // 7. Add a custom product category
    const cat = await request(app).post(`/api/v1/workspaces/${storeId}/categories`).set(OWNER).send({
      categoryKey: 'HomeMade',
      name: 'Homemade Goods',
    });
    expect(cat.status).toBe(201);
    expect(cat.body.data.category_key).toBe('homemade');
    expect(cat.body.data.is_custom).toBe(true);

    // 8. Correct a wrong business type without losing existing data
    const changed = await request(app)
      .patch(`/api/v1/workspaces/${storeId}/business-type`)
      .set(OWNER)
      .send({ businessTypeCode: 'restaurant' });
    expect(changed.status).toBe(200);
    expect(changed.body.data.previous_type).toBe('grocery');
    expect(changed.body.data.new_type).toBe('restaurant');
    expect(changed.body.data.data_preserved).toBe(true);

    // 9. Update business settings / modules
    const settings = await request(app)
      .patch(`/api/v1/workspaces/${storeId}/settings`)
      .set(OWNER)
      .send({ onboardingChecklistDismissed: true, inventoryModules: { batch_tracking: true } });
    expect(settings.status).toBe(200);
    expect(settings.body.data.onboarding_checklist_dismissed).toBe(true);
    expect(settings.body.data.inventory_modules.batch_tracking).toBe(true);
  });

  // -----------------------------------------------------------------------
  // Multiple businesses per owner
  // -----------------------------------------------------------------------
  it('allows an owner to run multiple businesses and switch between them', async () => {
    const first = await request(app)
      .post('/api/v1/workspaces')
      .set(OWNER)
      .send({ idempotencyKey: 'idem-multi-0001', payload: basePayload({ businessName: 'First Shop' }) });
    const second = await request(app)
      .post('/api/v1/workspaces')
      .set(OWNER)
      .send({
        idempotencyKey: 'idem-multi-0002',
        payload: basePayload({ businessName: 'Second Shop', primaryBusinessType: 'pharmacy' }),
      });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body.data.store_id).not.toBe(second.body.data.store_id);

    const list = await request(app).get('/api/v1/workspaces').set(OWNER);
    expect(list.body.data.workspaces).toHaveLength(2);

    const switchBack = await request(app)
      .post('/api/v1/workspaces/switch')
      .set(OWNER)
      .send({ storeId: first.body.data.store_id });
    expect(switchBack.status).toBe(200);
    expect(switchBack.body.data.store_id).toBe(first.body.data.store_id);

    const afterSwitch = await request(app).get('/api/v1/workspaces').set(OWNER);
    expect(afterSwitch.body.data.active_store_id).toBe(first.body.data.store_id);
  });

  // -----------------------------------------------------------------------
  // Cross-tenant isolation (RLS / membership authorization)
  // -----------------------------------------------------------------------
  it('enforces cross-tenant membership isolation', async () => {
    const created = await request(app)
      .post('/api/v1/workspaces')
      .set(OWNER)
      .send({ idempotencyKey: 'idem-owner-0002', payload: basePayload({ businessName: 'Owner Only Traders' }) });
    const storeId: string = created.body.data.store_id;

    // A foreign authenticated user cannot switch into the workspace
    const intruderSwitch = await request(app)
      .post('/api/v1/workspaces/switch')
      .set(CUSTOMER)
      .send({ storeId });
    expect(intruderSwitch.status).toBe(403);
    expect(intruderSwitch.body.error.code).toBe('FORBIDDEN');

    // ...nor mutate its settings, branches or categories
    const intruderSettings = await request(app)
      .patch(`/api/v1/workspaces/${storeId}/settings`)
      .set(CUSTOMER)
      .send({ businessName: 'Hijacked' });
    expect(intruderSettings.status).toBe(403);

    const intruderBranch = await request(app)
      .post(`/api/v1/workspaces/${storeId}/branches`)
      .set(CUSTOMER)
      .send({ branchCode: 'HACK', name: 'Hack Branch' });
    expect(intruderBranch.status).toBe(403);

    const intruderCategory = await request(app)
      .post(`/api/v1/workspaces/${storeId}/categories`)
      .set(CUSTOMER)
      .send({ categoryKey: 'hack', name: 'Hack' });
    expect(intruderCategory.status).toBe(403);

    // The foreign user's own listing never leaks the workspace
    const intruderList = await request(app).get('/api/v1/workspaces').set(CUSTOMER);
    expect(intruderList.body.data.workspaces).toHaveLength(0);
    expect(intruderList.body.data.active_store_id).toBeNull();
  });

  // -----------------------------------------------------------------------
  // Invitations & role-scoped permissions
  // -----------------------------------------------------------------------
  it('supports owner-issued invitations with role-scoped permissions', async () => {
    const created = await request(app)
      .post('/api/v1/workspaces')
      .set(OWNER)
      .send({ idempotencyKey: 'idem-owner-0003', payload: basePayload({ businessName: 'Invite Hub' }) });
    const storeId: string = created.body.data.store_id;

    // A non-member cannot issue invitations
    const outsiderInvite = await request(app)
      .post('/api/v1/workspaces/invitations')
      .set(MANAGER)
      .send({ storeId, email: 'x@dairy.local', role: 'Cashier' });
    expect(outsiderInvite.status).toBe(403);

    // The owner invites a manager
    const invite = await request(app)
      .post('/api/v1/workspaces/invitations')
      .set(OWNER)
      .send({ storeId, email: 'manager@dairy.local', role: 'Manager' });
    expect(invite.status).toBe(201);
    const token: string = invite.body.data.invite_token;
    expect(token).toBeTruthy();

    // An invitation issued to someone else cannot be accepted by a different account
    const mismatch = await request(app)
      .post('/api/v1/workspaces/invitations/accept')
      .set(CUSTOMER)
      .send({ token });
    expect(mismatch.status).toBe(403);
    expect(mismatch.body.error.code).toBe('INVITE_EMAIL_MISMATCH');

    // The intended invitee accepts and gains access
    const accepted = await request(app)
      .post('/api/v1/workspaces/invitations/accept')
      .set(MANAGER)
      .send({ token });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.accepted).toBe(true);
    expect(accepted.body.data.store_id).toBe(storeId);

    const list = await request(app).get('/api/v1/workspaces').set(MANAGER);
    const ws = list.body.data.workspaces.find((w: any) => w.store_id === storeId);
    expect(ws).toBeTruthy();
    expect(ws.role).toBe('Manager');
    expect(ws.is_primary_owner).toBe(false);

    // A manager is not the owner -> owner-only actions stay forbidden
    const managerChange = await request(app)
      .patch(`/api/v1/workspaces/${storeId}/business-type`)
      .set(MANAGER)
      .send({ businessTypeCode: 'cafe' });
    expect(managerChange.status).toBe(403);
    expect(managerChange.body.error.code).toBe('FORBIDDEN');

    // Invitation tokens are single-use
    const reused = await request(app)
      .post('/api/v1/workspaces/invitations/accept')
      .set(MANAGER)
      .send({ token });
    expect(reused.status).toBe(404);
    expect(reused.body.error.code).toBe('INVITE_NOT_FOUND');
  });

  // -----------------------------------------------------------------------
  // Super admin signalling
  // -----------------------------------------------------------------------
  it('flags super admins in the workspace envelope', async () => {
    const res = await request(app).get('/api/v1/workspaces').set(SUPER_ADMIN);
    expect(res.status).toBe(200);
    expect(res.body.data.is_super_admin).toBe(true);
  });
});
