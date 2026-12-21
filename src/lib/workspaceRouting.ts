import type {
  SmartRouteDecision,
  WorkspaceSummary,
  WorkspacesEnvelope,
} from '../types/workspace';

export interface SmartRouteInput {
  envelope: WorkspacesEnvelope;
  isWorkerAccount: boolean;
  requestedStoreId?: string | null;
  requestedBranchId?: string | null;
  lastUsedStoreId?: string | null;
  lastUsedBranchId?: string | null;
}

const isActiveWorkspace = (w: WorkspaceSummary): boolean =>
  w.membership_status === 'active' && w.status === 'active';

const isSuspendedWorkspace = (w: WorkspaceSummary): boolean =>
  w.status === 'suspended' || w.membership_status === 'suspended';

const resolveBranchForWorkspace = (
  workspace: WorkspaceSummary,
  preferredBranchId?: string | null
): { branchId: string | null; needsSelection: boolean } => {
  const activeBranches = (workspace.branches || []).filter((b) => b.is_active);
  if (activeBranches.length === 0) {
    return { branchId: null, needsSelection: false };
  }
  if (activeBranches.length === 1) {
    return { branchId: activeBranches[0].id, needsSelection: false };
  }
  if (preferredBranchId) {
    const matched = activeBranches.find((b) => b.id === preferredBranchId);
    if (matched) return { branchId: matched.id, needsSelection: false };
  }
  if (workspace.default_branch_id) {
    const defaultMatch = activeBranches.find((b) => b.id === workspace.default_branch_id);
    if (defaultMatch) return { branchId: defaultMatch.id, needsSelection: false };
  }
  return { branchId: null, needsSelection: true };
};

/**
 * Pure, deterministic Smart Post-Login Routing Engine (Scenarios 1–9).
 * Client-supplied `lastUsedStoreId` / `requestedStoreId` are honored ONLY when
 * present and active in the server-validated `envelope.workspaces` list.
 */
export function resolveSmartPostLoginRoute(input: SmartRouteInput): SmartRouteDecision {
  const {
    envelope,
    isWorkerAccount,
    requestedStoreId,
    requestedBranchId,
    lastUsedStoreId,
    lastUsedBranchId,
  } = input;

  // Scenario 9: Super Admin -> isolated administration area
  if (envelope.is_super_admin || (envelope.profile_role || '').toLowerCase() === 'super_admin') {
    return {
      destination: 'super_admin',
      reason: 'Platform super admin routed to isolated administration notice.',
    };
  }

  const allWorkspaces = envelope.workspaces || [];
  const activeWorkspaces = allWorkspaces.filter(isActiveWorkspace);
  const suspendedWorkspaces = allWorkspaces.filter(isSuspendedWorkspace);

  // Scenario 6: Worker login -> strictly assigned business & branch only
  if (isWorkerAccount) {
    if (activeWorkspaces.length === 0) {
      if (suspendedWorkspaces.length > 0) {
        return {
          destination: 'suspended',
          targetStoreId: suspendedWorkspaces[0].store_id,
          reason: 'Assigned worker business is suspended.',
        };
      }
      return {
        destination: 'no_membership',
        reason: 'Worker account has no active business membership.',
      };
    }

    const workerStore =
      activeWorkspaces.find((w) => w.store_id === envelope.active_store_id) ||
      activeWorkspaces[0];
    const branch = resolveBranchForWorkspace(workerStore, envelope.active_branch_id || requestedBranchId);

    return {
      destination: 'worker_workspace',
      targetStoreId: workerStore.store_id,
      targetBranchId: branch.branchId,
      reason: 'Worker routed exclusively to assigned business and branch.',
    };
  }

  // Scenario 5: Incomplete business onboarding draft (when user has no active business yet)
  if (activeWorkspaces.length === 0 && envelope.draft && envelope.draft.status === 'draft') {
    return {
      destination: 'onboarding_resume',
      resumeStep: Math.min(7, Math.max(1, envelope.draft.current_step || 1)),
      reason: 'Resuming incomplete onboarding draft.',
    };
  }

  // Scenario 7: All assigned businesses are suspended
  if (activeWorkspaces.length === 0 && suspendedWorkspaces.length > 0) {
    return {
      destination: 'suspended',
      targetStoreId: suspendedWorkspaces[0].store_id,
      reason: 'All businesses for this user are suspended.',
    };
  }

  // Scenario 1 / 8: New user or user with no active membership
  if (activeWorkspaces.length === 0) {
    if (envelope.pending_invitations && envelope.pending_invitations.length > 0) {
      return {
        destination: 'onboarding_welcome',
        reason: 'User has pending invitations and no active business yet.',
      };
    }
    return {
      destination: allWorkspaces.length === 0 ? 'onboarding_welcome' : 'no_membership',
      reason:
        allWorkspaces.length === 0
          ? 'New account with no registered business yet.'
          : 'No active membership found.',
    };
  }

  // Validate explicit requested or restored business ID against authorized active list
  const candidateStoreId = requestedStoreId || lastUsedStoreId || envelope.active_store_id;
  const validatedWorkspace = candidateStoreId
    ? activeWorkspaces.find((w) => w.store_id === candidateStoreId)
    : undefined;

  // Scenario 3: Multiple businesses -> open /workspaces selector when none explicitly validated
  if (activeWorkspaces.length > 1 && !requestedStoreId) {
    return {
      destination: 'workspaces',
      targetStoreId: validatedWorkspace?.store_id ?? activeWorkspaces[0].store_id,
      reason: 'Multiple businesses found; displaying workspace selector.',
    };
  }

  // Scenario 2 & Scenario 4: Single active business (or validated multi-business target)
  const target = validatedWorkspace || activeWorkspaces[0];
  const preferredBranch = requestedBranchId || lastUsedBranchId || envelope.active_branch_id;
  const branchInfo = resolveBranchForWorkspace(target, preferredBranch);

  if (branchInfo.needsSelection) {
    return {
      destination: 'branch_select',
      targetStoreId: target.store_id,
      reason: 'Multiple branches require selection.',
    };
  }

  return {
    destination: 'dashboard',
    targetStoreId: target.store_id,
    targetBranchId: branchInfo.branchId,
    reason: 'Single authorized business opened directly.',
  };
}
