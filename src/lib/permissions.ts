import type { AppView } from '../context/StoreContext';
import type { WorkerSessionProfile } from '../context/AuthContext';
import type { UserRole } from '../types';
import { DEFAULT_PERMISSIONS_BY_ROLE, type WorkerPermissions } from '../services/workerService';

export interface EffectiveUserAccess {
  /** True only for a genuine Shop Owner / Store Admin account */
  isOwnerAccount: boolean;
  /** True when the current UI mode grants full owner-level views */
  hasOwnerUiAccess: boolean;
  /** True when signed in as a worker account (non-owner) */
  isWorkerAccount: boolean;
  permissions: WorkerPermissions;
}

export const getWorkerDisplayRole = (staffRole?: string | null): string => {
  const normalized = (staffRole || '').trim().toLowerCase();
  if (!normalized || normalized === 'admin' || normalized === 'store_admin') {
    return 'Worker';
  }
  if (normalized === 'inventory_staff') return 'Inventory Staff';
  if (normalized === 'delivery_boy') return 'Delivery Rider';
  if (normalized === 'packer') return 'Order Packer';
  if (normalized === 'store_manager' || normalized === 'manager') return 'Manager';
  if (normalized === 'cashier') return 'Cashier';
  return staffRole!.trim();
};

export const getEffectiveUserAccess = (
  role: UserRole,
  workerProfile: WorkerSessionProfile | null
): EffectiveUserAccess => {
  const isPendingOwnerAccount = Boolean(
    workerProfile &&
    role === 'Owner' &&
    !workerProfile.isStoreOwner &&
    !workerProfile.storeId &&
    workerProfile.staffRole.trim().toLowerCase() === 'owner'
  );
  const isOwnerAccount = workerProfile
    ? workerProfile.isStoreOwner || isPendingOwnerAccount
    : role === 'Owner';
  const isWorkerAccount = !isOwnerAccount;
  const hasOwnerUiAccess = role === 'Owner' && (!workerProfile || workerProfile.isStoreOwner);

  const permissions: WorkerPermissions = isPendingOwnerAccount
    ? {
        pos: false,
        inventory_view: false,
        inventory_edit: false,
        online_orders: false,
        khata: false,
        expenses: false,
        reports: false,
      }
    : workerProfile
    ? workerProfile.permissions
    : isOwnerAccount
    ? {
        pos: true,
        inventory_view: true,
        inventory_edit: true,
        online_orders: true,
        khata: true,
        expenses: true,
        reports: true,
      }
    : DEFAULT_PERMISSIONS_BY_ROLE.Cashier;

  return {
    isOwnerAccount,
    hasOwnerUiAccess,
    isWorkerAccount,
    permissions,
  };
};

export const canAccessView = (
  view: AppView | 'photo-db',
  access: EffectiveUserAccess
): boolean => {
  if (access.hasOwnerUiAccess) return true;

  const p = access.permissions;
  switch (view) {
    case 'settings':
    case 'support':
      // Safe counter/device preferences & in-app helpdesk support form.
      return true;
    case 'photo-db':
    case 'image-health':
    case 'billing':
      // Owner-only catalog image administration & SaaS billing
      return false;
    case 'barcode-integrations':
      // Universal Barcode Search & Global Catalogue access for all authorized store users
      return p.inventory_view || p.inventory_edit || p.pos;
    case 'dashboard':
    case 'analytics':
    case 'sales':
    case 'returns':
      return p.reports;
    case 'pos':
      return p.pos;
    case 'inventory':
      return p.inventory_view || p.inventory_edit;
    case 'automotive-parts':
      return p.inventory_view || p.inventory_edit || p.pos;
    case 'expiry':
    case 'reorder':
    case 'damages':
      return p.inventory_edit;
    case 'purchases':
    case 'supplier-pdf-import':
      return p.inventory_edit && p.expenses;
    case 'udhar':
      return p.khata;
    case 'expenses':
      return p.expenses;
    case 'manage-business':
    case 'manage-branches':
    case 'manage-workspace':
      // Management pages are owner-only (already checked at top of function)
      return false;
    default:
      return false;
  }
};

export const getDefaultAllowedView = (access: EffectiveUserAccess): AppView => {
  if (access.hasOwnerUiAccess) return 'dashboard';

  const priorityOrder: AppView[] = [
    'pos',
    'inventory',
    'udhar',
    'expenses',
    'dashboard',
    'analytics',
    'sales',
    'expiry',
    'reorder',
    'purchases',
    'damages',
    'returns',
  ];

  for (const view of priorityOrder) {
    if (canAccessView(view, access)) {
      return view;
    }
  }
  return 'pos';
};
