import { useMemo } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { getEffectiveUserAccess, type EffectiveUserAccess } from '../../../lib/permissions';

export interface SettingsAccess {
  access: EffectiveUserAccess;
  /** True when the caller has full Owner UI access (same rule used across SettingsPage). */
  isOwner: boolean;
  /** True strictly when role === 'Owner' (preserves existing action guards without altering logic). */
  isStrictOwnerRole: boolean;
  isWorkerAccount: boolean;
}

/**
 * Single shared role-access hook for the Settings module.
 * Wraps `getEffectiveUserAccess` without altering existing permission rules.
 */
export const useSettingsAccess = (): SettingsAccess => {
  const { role, workerProfile } = useAuth();

  return useMemo(() => {
    const access = getEffectiveUserAccess(role, workerProfile);
    return {
      access,
      isOwner: access.hasOwnerUiAccess,
      isStrictOwnerRole: role === 'Owner',
      isWorkerAccount: access.isWorkerAccount,
    };
  }, [role, workerProfile]);
};
