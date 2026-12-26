import React, { useEffect, useState } from 'react';
import { 
  ArrowLeft, 
  Building2, 
  Info, 
  Settings,
  Database,
  Users,
  Package,
  ShoppingCart,
  FileText,
  Download,
  Archive,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  X,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useAuth } from '../../context/AuthContext';
import {
  archiveWorkspaceServer,
  deleteWorkspacePermanentlyServer,
  exportBusinessDataSnapshot,
  fetchWorkspaceSummary,
  saveStoredLastWorkspace,
  type WorkspaceDataSummary,
} from '../../services/workspaceService';
import { clearCachedActiveStoreProfile } from '../../services/storeProfileService';
import { clearCategoriesCache } from '../../services/categoryService';
import { clearBannersCache } from '../../services/bannerService';

const clearTenantLocalStorage = () => {
  try {
    [
      'yd_products',
      'yd_batches',
      'yd_sales',
      'yd_purchases',
      'yd_damages',
      'yd_customers',
      'yd_udhar_transactions',
      'yd_expenses',
      'yd_returns',
      'yd_supplier_returns',
      'yd_admin_activities',
    ].forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
};

export const ManageWorkspacePage: React.FC = () => {
  const { setActiveView } = useStore();
  const { user } = useAuth();
  const { activeWorkspace, activeBranch, openWorkspacesPage, refreshWorkspaces, setScreenMode } = useWorkspace();
  const [showArchiveConfirm, setShowArchiveConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmCode, setDeleteConfirmCode] = useState('');
  const [isArchiving, setIsArchiving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [summary, setSummary] = useState<WorkspaceDataSummary | null>(null);

  useEffect(() => {
    if (!activeWorkspace?.store_id) return;
    let active = true;
    void fetchWorkspaceSummary(activeWorkspace.store_id).then((res) => {
      if (active && res) setSummary(res);
    });
    return () => {
      active = false;
    };
  }, [activeWorkspace?.store_id]);

  if (!activeWorkspace) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center">
        <div className="text-center">
          <AlertTriangle className="w-12 h-12 text-amber-500 mx-auto mb-4" />
          <p className="text-[var(--fg-muted)]">No active workspace selected</p>
          <button
            onClick={openWorkspacesPage}
            className="mt-4 px-4 py-2 rounded-lg border border-[var(--border)] text-sm font-medium hover:bg-[var(--surface-2)] cursor-pointer"
          >
            Select Workspace
          </button>
        </div>
      </div>
    );
  }

  const isWorkspaceOwner =
    Boolean(activeWorkspace.is_primary_owner) ||
    ['owner', 'store_admin'].includes((activeWorkspace.role || '').toLowerCase());

  const codesMatch =
    deleteConfirmCode.trim().toUpperCase() === (activeWorkspace.code || '').trim().toUpperCase();

  const handleArchiveWorkspace = async () => {
    if (isArchiving) return;
    setActionError(null);
    setActionSuccess(null);
    setIsArchiving(true);
    try {
      const res = await archiveWorkspaceServer(activeWorkspace.store_id);
      if (!res.success) {
        setActionError(res.error || 'Could not archive workspace.');
        return;
      }
      setShowArchiveConfirm(false);
      clearCachedActiveStoreProfile();
      clearCategoriesCache();
      clearBannersCache();
      clearTenantLocalStorage();
      if (user?.id) {
        saveStoredLastWorkspace(user.id, res.nextStoreId ?? null, null);
      }
      await refreshWorkspaces(true);
      if (res.nextStoreId) {
        window.dispatchEvent(
          new CustomEvent('quiker_workspace_switched', {
            detail: { storeId: res.nextStoreId, branchId: null },
          })
        );
        openWorkspacesPage();
      } else {
        window.dispatchEvent(
          new CustomEvent('quiker_workspace_switched', {
            detail: { storeId: null, branchId: null },
          })
        );
        setScreenMode('onboarding_welcome');
      }
    } finally {
      setIsArchiving(false);
    }
  };

  const handleDeleteWorkspace = async () => {
    if (isDeleting) return;
    if (!codesMatch) {
      setActionError('Incorrect workspace code. Please type the exact code to confirm.');
      return;
    }
    setActionError(null);
    setActionSuccess(null);
    setIsDeleting(true);
    try {
      const res = await deleteWorkspacePermanentlyServer(
        activeWorkspace.store_id,
        deleteConfirmCode.trim()
      );
      if (!res.success) {
        setActionError(res.error || 'Could not permanently delete workspace.');
        return;
      }
      setShowDeleteConfirm(false);
      setDeleteConfirmCode('');
      clearCachedActiveStoreProfile();
      clearCategoriesCache();
      clearBannersCache();
      clearTenantLocalStorage();
      if (user?.id) {
        saveStoredLastWorkspace(user.id, res.nextStoreId ?? null, res.nextBranchId ?? null);
      }
      await refreshWorkspaces(true);
      window.dispatchEvent(
        new CustomEvent('quiker_workspace_switched', {
          detail: { storeId: res.nextStoreId ?? null, branchId: res.nextBranchId ?? null },
        })
      );
      if ((res.remainingWorkspaces ?? 0) > 0) {
        openWorkspacesPage();
      } else {
        setScreenMode('onboarding_welcome');
      }
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-[var(--surface-1)]/95 backdrop-blur-md border-b border-[var(--border)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <button
                onClick={() => setActiveView('dashboard')}
                className="p-2 rounded-lg hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div>
                <h1 className="text-2xl font-bold">Manage Workspace</h1>
                <p className="text-sm text-[var(--fg-muted)] mt-0.5">{activeWorkspace.name}</p>
              </div>
            </div>
            <button
              onClick={openWorkspacesPage}
              className="px-4 py-2 rounded-lg border border-[var(--border)] text-sm font-medium hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
            >
              All Workspaces
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        {actionError && (
          <div role="alert" className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 flex items-start gap-3 text-sm text-rose-800 dark:text-rose-200 font-medium">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
            <span className="flex-1">{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} className="p-1 hover:opacity-70 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {actionSuccess && (
          <div role="status" className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 flex items-start gap-3 text-sm text-emerald-800 dark:text-emerald-200 font-medium">
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-600" />
            <span className="flex-1">{actionSuccess}</span>
          </div>
        )}
        {/* Workspace Overview */}
        <section className="p-6 rounded-2xl bg-[var(--surface-1)] border border-[var(--border)]">
          <div className="flex items-start gap-4 mb-6">
            <div className="p-3 rounded-xl bg-[var(--surface-2)]">
              <Info className="w-6 h-6 text-[var(--brand-primary)]" />
            </div>
            <div className="flex-1">
              <h2 className="text-lg font-bold mb-1">Workspace Overview</h2>
              <p className="text-sm text-[var(--fg-muted)]">Basic information about this workspace</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide">Workspace Name</label>
              <p className="mt-1 text-base font-medium">{activeWorkspace.name}</p>
            </div>
            <div>
              <label className="text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide">Workspace Code</label>
              <p className="mt-1 text-base font-mono">{activeWorkspace.code}</p>
            </div>
            <div>
              <label className="text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide">Business Type</label>
              <p className="mt-1 text-base">{activeWorkspace.business_type_code}</p>
            </div>
            <div>
              <label className="text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide">Your Role</label>
              <p className="mt-1 text-base font-medium">{activeWorkspace.role}</p>
            </div>
            <div>
              <label className="text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide">Status</label>
              <div className="mt-1">
                <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                  {activeWorkspace.status || 'Active'}
                </span>
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide">Branches</label>
              <p className="mt-1 text-base font-medium">{activeWorkspace.branch_count} {activeWorkspace.branch_count === 1 ? 'Branch' : 'Branches'}</p>
            </div>
          </div>

          {activeBranch && (
            <div className="mt-6 p-4 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
              <p className="text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide mb-2">Current Branch</p>
              <p className="text-base font-medium">{activeBranch.name}</p>
              <p className="text-sm text-[var(--fg-muted)] mt-1">{activeBranch.address || 'No address set'}</p>
            </div>
          )}
        </section>

        {/* Workspace Preferences */}
        <section className="p-6 rounded-2xl bg-[var(--surface-1)] border border-[var(--border)]">
          <div className="flex items-start gap-4 mb-6">
            <div className="p-3 rounded-xl bg-[var(--surface-2)]">
              <Settings className="w-6 h-6 text-[var(--brand-primary)]" />
            </div>
            <div className="flex-1">
              <h2 className="text-lg font-bold mb-1">Workspace Preferences</h2>
              <p className="text-sm text-[var(--fg-muted)]">Customize workspace behavior and appearance</p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between p-4 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
              <div>
                <p className="font-medium">Set as Default Workspace</p>
                <p className="text-sm text-[var(--fg-muted)] mt-1">This workspace will open automatically when you sign in</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" className="sr-only peer" defaultChecked={activeWorkspace.is_last_used} />
                <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-blue-300 dark:peer-focus:ring-blue-800 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-blue-600"></div>
              </label>
            </div>

            <div className="flex items-center justify-between p-4 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
              <div>
                <p className="font-medium">Workspace Notifications</p>
                <p className="text-sm text-[var(--fg-muted)] mt-1">Receive notifications for workspace activity</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" className="sr-only peer" defaultChecked />
                <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-blue-300 dark:peer-focus:ring-blue-800 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-blue-600"></div>
              </label>
            </div>
          </div>
        </section>

        {/* Workspace Data Summary */}
        <section className="p-6 rounded-2xl bg-[var(--surface-1)] border border-[var(--border)]">
          <div className="flex items-start gap-4 mb-6">
            <div className="p-3 rounded-xl bg-[var(--surface-2)]">
              <Database className="w-6 h-6 text-[var(--brand-primary)]" />
            </div>
            <div className="flex-1">
              <h2 className="text-lg font-bold mb-1">Workspace Data Summary</h2>
              <p className="text-sm text-[var(--fg-muted)]">Overview of data stored in this workspace</p>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
              <Package className="w-5 h-5 text-blue-500 mb-2" />
              <p className="text-2xl font-bold">{summary ? summary.products.toLocaleString('en-IN') : '-'}</p>
              <p className="text-xs text-[var(--fg-muted)] mt-1">Products</p>
            </div>
            <div className="p-4 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
              <ShoppingCart className="w-5 h-5 text-emerald-500 mb-2" />
              <p className="text-2xl font-bold">{summary ? summary.sales.toLocaleString('en-IN') : '-'}</p>
              <p className="text-xs text-[var(--fg-muted)] mt-1">Sales</p>
            </div>
            <div className="p-4 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
              <FileText className="w-5 h-5 text-purple-500 mb-2" />
              <p className="text-2xl font-bold">{summary ? summary.invoices.toLocaleString('en-IN') : '-'}</p>
              <p className="text-xs text-[var(--fg-muted)] mt-1">Invoices</p>
            </div>
            <div className="p-4 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
              <Users className="w-5 h-5 text-amber-500 mb-2" />
              <p className="text-2xl font-bold">{summary ? summary.workers.toLocaleString('en-IN') : '-'}</p>
              <p className="text-xs text-[var(--fg-muted)] mt-1">Workers</p>
            </div>
          </div>

          <p className="text-xs text-[var(--fg-muted)] mt-4">
            {summary
              ? `Live totals synced from your isolated workspace (${summary.customers} customers, ${summary.branches} branches).`
              : 'Live totals load once SQL migration 115 is applied.'}
          </p>
        </section>

        {/* Quick Actions */}
        <section className="p-6 rounded-2xl bg-[var(--surface-1)] border border-[var(--border)]">
          <h2 className="text-lg font-bold mb-4">Quick Actions</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              onClick={() => setActiveView('manage-business')}
              className="p-4 rounded-xl border border-[var(--border)] hover:border-[var(--brand-primary)] cursor-pointer transition-all text-left group"
            >
              <Building2 className="w-5 h-5 text-[var(--brand-primary)] mb-2" />
              <p className="font-semibold">Manage Business</p>
              <p className="text-sm text-[var(--fg-muted)] mt-1">Edit business settings and information</p>
            </button>
            <button
              onClick={() => setActiveView('manage-branches')}
              className="p-4 rounded-xl border border-[var(--border)] hover:border-[var(--brand-primary)] cursor-pointer transition-all text-left group"
            >
              <Building2 className="w-5 h-5 text-[var(--brand-primary)] mb-2" />
              <p className="font-semibold">Manage Branches</p>
              <p className="text-sm text-[var(--fg-muted)] mt-1">View and manage business branches</p>
            </button>
            <button
              onClick={() => {
                exportBusinessDataSnapshot(activeWorkspace);
                setActionSuccess('Workspace configuration exported.');
              }}
              className="p-4 rounded-xl border border-[var(--border)] hover:border-[var(--brand-primary)] cursor-pointer transition-all text-left group"
            >
              <Download className="w-5 h-5 text-[var(--brand-primary)] mb-2" />
              <p className="font-semibold">Export Data</p>
              <p className="text-sm text-[var(--fg-muted)] mt-1">Download workspace backup</p>
            </button>
            <button
              onClick={() => setActiveView('settings')}
              className="p-4 rounded-xl border border-[var(--border)] hover:border-[var(--brand-primary)] cursor-pointer transition-all text-left group"
            >
              <Settings className="w-5 h-5 text-[var(--brand-primary)] mb-2" />
              <p className="font-semibold">All Settings</p>
              <p className="text-sm text-[var(--fg-muted)] mt-1">Advanced workspace configuration</p>
            </button>
          </div>
        </section>

        {/* Danger Zone */}
        <section className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/20 border-2 border-rose-300 dark:border-rose-800">
          <div className="flex items-start gap-4 mb-6">
            <div className="p-3 rounded-xl bg-rose-100 dark:bg-rose-950/50">
              <AlertTriangle className="w-6 h-6 text-rose-600 dark:text-rose-400" />
            </div>
            <div className="flex-1">
              <h2 className="text-lg font-bold text-rose-900 dark:text-rose-200 mb-1">Danger Zone</h2>
              <p className="text-sm text-rose-700 dark:text-rose-300">Irreversible and destructive actions</p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="p-4 rounded-xl bg-white dark:bg-[var(--surface-1)] border border-rose-300 dark:border-rose-800">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold text-rose-900 dark:text-rose-200">Archive Workspace</p>
                  <p className="text-sm text-rose-700 dark:text-rose-300 mt-1">Hide this workspace while preserving all data</p>
                </div>
                <button
                  disabled={!isWorkspaceOwner}
                  onClick={() => {
                    setActionError(null);
                    setShowArchiveConfirm(true);
                  }}
                  className="px-4 py-2 rounded-lg border-2 border-amber-500 text-amber-700 dark:text-amber-400 font-semibold hover:bg-amber-50 dark:hover:bg-amber-950/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  Archive
                </button>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-[var(--surface-1)] border border-rose-300 dark:border-rose-800">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold text-rose-900 dark:text-rose-200">Delete Workspace</p>
                  <p className="text-sm text-rose-700 dark:text-rose-300 mt-1">Permanently delete this workspace and all data</p>
                </div>
                <button
                  disabled={!isWorkspaceOwner}
                  onClick={() => {
                    setActionError(null);
                    setDeleteConfirmCode('');
                    setShowDeleteConfirm(true);
                  }}
                  className="px-4 py-2 rounded-lg border-2 border-rose-600 text-rose-700 dark:text-rose-400 font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  Delete
                </button>
              </div>
              <p className="text-[11px] text-rose-700/80 dark:text-rose-300/80 mt-2">
                Want to delete your entire Quiker ERP login account instead?{' '}
                <button
                  type="button"
                  onClick={() => setActiveView('settings')}
                  className="underline font-semibold cursor-pointer"
                >
                  Go to Settings → Profile → Delete Account
                </button>
                .
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Archive Confirmation Modal */}
      {showArchiveConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-[var(--surface-1)] border border-amber-500 p-6 shadow-xl">
            <div className="flex items-start gap-4 mb-4">
              <div className="p-3 rounded-xl bg-amber-100 dark:bg-amber-950/50">
                <Archive className="w-6 h-6 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-bold">Archive Workspace?</h3>
                <p className="text-sm text-[var(--fg-muted)] mt-1">
                  This will hide "{activeWorkspace.name}" from your workspace list while preserving all data.
                </p>
              </div>
              <button onClick={() => setShowArchiveConfirm(false)} className="p-1 rounded-lg hover:bg-[var(--surface-2)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 mb-4">
              <ul className="text-sm text-amber-800 dark:text-amber-200 space-y-1">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>All data will be preserved</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>You can restore it later</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Workers will lose access temporarily</span>
                </li>
              </ul>
            </div>

            <div className="flex gap-3">
              <button
                disabled={isArchiving}
                onClick={() => setShowArchiveConfirm(false)}
                className="flex-1 px-4 py-2 rounded-lg border border-[var(--border)] font-semibold hover:bg-[var(--surface-2)] disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={isArchiving}
                onClick={() => void handleArchiveWorkspace()}
                className="flex-1 px-4 py-2 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {isArchiving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isArchiving ? 'Archiving...' : 'Archive Workspace'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-[var(--surface-1)] border-2 border-rose-600 p-6 shadow-xl">
            <div className="flex items-start gap-4 mb-4">
              <div className="p-3 rounded-xl bg-rose-100 dark:bg-rose-950/50">
                <Trash2 className="w-6 h-6 text-rose-600 dark:text-rose-400" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-bold text-rose-900 dark:text-rose-200">Delete Workspace Permanently?</h3>
                <p className="text-sm text-rose-700 dark:text-rose-300 mt-1">
                  This action cannot be undone. All data will be permanently deleted.
                </p>
              </div>
              <button onClick={() => {
                setShowDeleteConfirm(false);
                setDeleteConfirmCode('');
              }} className="p-1 rounded-lg hover:bg-[var(--surface-2)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900 mb-4">
              <p className="text-sm font-semibold text-rose-800 dark:text-rose-200 mb-2">This will permanently delete:</p>
              <ul className="text-sm text-rose-700 dark:text-rose-300 space-y-1 ml-4 list-disc">
                <li>All products and inventory</li>
                <li>All sales and invoices</li>
                <li>All customers and transactions</li>
                <li>All workers and permissions</li>
                <li>All branches and locations</li>
              </ul>
            </div>

            <div className="mb-4">
              <label className="block text-sm font-semibold text-[var(--fg)] mb-2">
                Type <code className="px-2 py-1 rounded bg-rose-100 dark:bg-rose-950/50 font-mono text-rose-600 dark:text-rose-400">{activeWorkspace.code}</code> to confirm:
              </label>
              <input
                type="text"
                value={deleteConfirmCode}
                onChange={(e) => setDeleteConfirmCode(e.target.value)}
                placeholder={activeWorkspace.code}
                className="w-full px-4 py-2 rounded-lg border-2 border-rose-300 dark:border-rose-800 bg-[var(--bg)] font-mono focus:border-rose-500 focus:outline-none"
              />
            </div>

            {actionError && (
              <div role="alert" className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 font-medium">
                {actionError}
              </div>
            )}

            <div className="flex gap-3">
              <button
                disabled={isDeleting}
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeleteConfirmCode('');
                  setActionError(null);
                }}
                className="flex-1 px-4 py-2 rounded-lg border border-[var(--border)] font-semibold hover:bg-[var(--surface-2)] disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleDeleteWorkspace()}
                disabled={!codesMatch || isDeleting}
                className="flex-1 px-4 py-2 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {isDeleting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isDeleting ? 'Deleting...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
