import React, { useState } from 'react';
import {
  Building2,
  ArrowLeft,
  Plus,
  MapPin,
  Archive,
  Edit,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Star,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  addBusinessBranch,
  archiveBusinessBranchServer,
  setDefaultBranchServer,
  updateBusinessBranchServer,
} from '../../services/workspaceService';
import type { WorkspaceBranch } from '../../types/workspace';

export const ManageBranchesPage: React.FC = () => {
  const { setActiveView } = useStore();
  const { activeWorkspace, workspaces, refreshWorkspaces, switchBranch } = useWorkspace();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<WorkspaceBranch | null>(null);
  const [branchCode, setBranchCode] = useState('');
  const [branchName, setBranchName] = useState('');
  const [branchType, setBranchType] = useState<'main' | 'branch' | 'warehouse' | 'dark_store'>('branch');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [pincode, setPincode] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [busyBranchId, setBusyBranchId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  if (!activeWorkspace) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center">
        <p className="text-[var(--fg-muted)]">No active business selected</p>
      </div>
    );
  }

  const currentWorkspace = workspaces.find((w) => w.store_id === activeWorkspace.store_id);
  const branches = currentWorkspace?.branches || [];

  const openAddModal = () => {
    setEditingBranch(null);
    setBranchCode('');
    setBranchName('');
    setBranchType('branch');
    setCity(activeWorkspace.city || '');
    setStateName(activeWorkspace.state || '');
    setAddress('');
    setPhone('');
    setPincode('');
    setFeedback(null);
    setIsModalOpen(true);
  };

  const openEditModal = (branch: WorkspaceBranch) => {
    setEditingBranch(branch);
    setBranchCode(branch.branch_code);
    setBranchName(branch.name);
    setBranchType(branch.branch_type || 'branch');
    setCity(branch.city || '');
    setStateName(branch.state || '');
    setAddress(branch.address || '');
    setPhone(branch.phone || '');
    setPincode(branch.pincode || '');
    setFeedback(null);
    setIsModalOpen(true);
  };

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (!branchName.trim() || (!editingBranch && !branchCode.trim())) {
      setFeedback({ type: 'error', message: 'Enter branch code and branch name.' });
      return;
    }
    setIsSaving(true);
    setFeedback(null);
    try {
      if (editingBranch) {
        const res = await updateBusinessBranchServer(activeWorkspace.store_id, editingBranch.id, {
          name: branchName.trim(),
          branchType,
          city,
          state: stateName,
          address,
          phone,
          pincode,
        });
        if (!res.success) {
          setFeedback({ type: 'error', message: res.error || 'Could not update branch.' });
          return;
        }
        setFeedback({ type: 'success', message: `Branch "${branchName.trim()}" updated.` });
      } else {
        const res = await addBusinessBranch(activeWorkspace.store_id, {
          branchCode: branchCode.trim(),
          name: branchName.trim(),
          branchType: branchType === 'main' ? 'branch' : branchType,
          city,
          state: stateName,
          address,
          phone,
          pincode,
        });
        if (!res.success) {
          setFeedback({ type: 'error', message: res.error || 'Could not add branch.' });
          return;
        }
        setFeedback({ type: 'success', message: `Branch "${branchName.trim()}" added.` });
      }
      setIsModalOpen(false);
      await refreshWorkspaces(true);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSetDefault = async (branch: WorkspaceBranch) => {
    setBusyBranchId(branch.id);
    setFeedback(null);
    try {
      const res = await setDefaultBranchServer(activeWorkspace.store_id, branch.id);
      if (!res.success) {
        setFeedback({ type: 'error', message: res.error || 'Could not set default branch.' });
        return;
      }
      await refreshWorkspaces(true);
      setFeedback({ type: 'success', message: `"${branch.name}" is now the default branch.` });
    } finally {
      setBusyBranchId(null);
    }
  };

  const handleArchiveBranch = async (branch: WorkspaceBranch) => {
    if (branches.filter((b) => b.is_active).length <= 1) {
      setFeedback({ type: 'error', message: 'Cannot archive the only active branch.' });
      return;
    }
    setBusyBranchId(branch.id);
    setFeedback(null);
    try {
      const res = await archiveBusinessBranchServer(activeWorkspace.store_id, branch.id);
      if (!res.success) {
        setFeedback({ type: 'error', message: res.error || 'Could not archive branch.' });
        return;
      }
      await refreshWorkspaces(true);
      setFeedback({ type: 'success', message: `Archived branch "${branch.name}".` });
    } finally {
      setBusyBranchId(null);
    }
  };

  const handleOpenBranch = async (branch: WorkspaceBranch) => {
    setBusyBranchId(branch.id);
    setFeedback(null);
    try {
      const res = await switchBranch(branch.id);
      if (!res.success) {
        setFeedback({ type: 'error', message: res.error || 'Could not open branch.' });
      }
    } finally {
      setBusyBranchId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <div className="sticky top-0 z-10 bg-[var(--surface-1)]/95 backdrop-blur-md border-b border-[var(--border)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-4 min-w-0">
              <button
                onClick={() => setActiveView('settings')}
                className="p-2 rounded-lg hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
                title="Back to Settings"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-2xl font-bold truncate">Manage Branches</h1>
                <p className="text-sm text-[var(--fg-muted)] mt-0.5 truncate">{activeWorkspace.name}</p>
              </div>
            </div>
            <button
              onClick={openAddModal}
              className="px-4 py-2 rounded-lg text-sm font-bold cursor-pointer transition-opacity hover:opacity-90 shrink-0"
              style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
            >
              <Plus className="w-4 h-4 inline mr-1.5" />
              Add Branch
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {feedback && (
          <div
            role="status"
            className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-[var(--surface-1)] border border-[var(--border)]">
            <p className="text-sm text-[var(--fg-muted)] mb-1">Total Branches</p>
            <p className="text-2xl font-bold">{branches.length}</p>
          </div>
          <div className="p-4 rounded-xl bg-[var(--surface-1)] border border-[var(--border)]">
            <p className="text-sm text-[var(--fg-muted)] mb-1">Active Branches</p>
            <p className="text-2xl font-bold">{branches.filter((b) => b.is_active).length}</p>
          </div>
          <div className="p-4 rounded-xl bg-[var(--surface-1)] border border-[var(--border)]">
            <p className="text-sm text-[var(--fg-muted)] mb-1">Default Branch</p>
            <p className="text-sm font-semibold mt-2 truncate">
              {branches.find((b) => b.is_default)?.name || 'Not set'}
            </p>
          </div>
        </div>

        {branches.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[var(--surface-1)] border-2 border-dashed border-[var(--border)] text-center">
            <Building2 className="w-12 h-12 mx-auto mb-4 text-[var(--fg-muted)]" />
            <h3 className="text-lg font-bold mb-2">No Branches Yet</h3>
            <p className="text-sm text-[var(--fg-muted)] mb-6">
              Add your first branch to start managing multiple locations
            </p>
            <button
              onClick={openAddModal}
              className="px-6 py-3 rounded-lg text-sm font-bold cursor-pointer"
              style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
            >
              <Plus className="w-4 h-4 inline mr-2" />
              Add First Branch
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {branches.map((branch) => {
              const isBusy = busyBranchId === branch.id;
              return (
                <div
                  key={branch.id}
                  className="p-5 rounded-xl bg-[var(--surface-1)] border border-[var(--border)] hover:border-[var(--brand-primary)] transition-colors"
                >
                  <div className="flex items-start justify-between mb-4 gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-2 flex-wrap">
                        <h3 className="font-bold text-lg truncate">{branch.name}</h3>
                        {branch.is_default && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                            DEFAULT
                          </span>
                        )}
                        {!branch.is_active && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            INACTIVE
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-mono text-[var(--fg-muted)] mb-2">
                        Code: {branch.branch_code} • {branch.branch_type}
                      </p>
                      {(branch.city || branch.state) && (
                        <div className="flex items-start gap-2 text-sm text-[var(--fg-muted)]">
                          <MapPin className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{[branch.city, branch.state].filter(Boolean).join(', ')}</span>
                        </div>
                      )}
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        disabled={isBusy}
                        onClick={() => openEditModal(branch)}
                        className="p-2 rounded-lg hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
                        title="Edit Branch"
                      >
                        <Edit className="w-4 h-4" />
                      </button>
                      {!branch.is_default && (
                        <button
                          disabled={isBusy}
                          onClick={() => void handleArchiveBranch(branch)}
                          className="p-2 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 cursor-pointer transition-colors"
                          title="Archive Branch"
                        >
                          <Archive className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t border-[var(--border)]">
                    <button
                      disabled={isBusy}
                      onClick={() => void handleOpenBranch(branch)}
                      className="flex-1 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                      style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
                    >
                      {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Open Branch</span>
                    </button>
                    {!branch.is_default && (
                      <button
                        disabled={isBusy}
                        onClick={() => void handleSetDefault(branch)}
                        className="px-3.5 py-2 rounded-lg border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-2)] cursor-pointer transition-colors inline-flex items-center gap-1"
                      >
                        <Star className="w-3.5 h-3.5" />
                        <span>Set Default</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {isModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-[var(--surface-1)] border border-[var(--border)] p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold">{editingBranch ? 'Edit Branch' : 'Add Branch'}</h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg hover:bg-[var(--surface-2)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveBranch(e)} className="space-y-3">
              {!editingBranch && (
                <div>
                  <label className="block text-xs font-semibold mb-1">Branch Code *</label>
                  <input
                    type="text"
                    required
                    value={branchCode}
                    onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                    placeholder="BR-02"
                    className="w-full h-10 px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm font-mono"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold mb-1">Branch Name *</label>
                <input
                  type="text"
                  required
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  placeholder="Main Market Branch"
                  className="w-full h-10 px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold mb-1">Type</label>
                  <select
                    value={branchType}
                    onChange={(e) => setBranchType(e.target.value as 'main' | 'branch' | 'warehouse' | 'dark_store')}
                    className="w-full h-10 px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm"
                  >
                    <option value="main">Main</option>
                    <option value="branch">Branch</option>
                    <option value="warehouse">Warehouse</option>
                    <option value="dark_store">Dark Store</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Phone</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="9876543210"
                    className="w-full h-10 px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street / Landmark"
                  className="w-full h-10 px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="City"
                  className="h-10 px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm"
                />
                <input
                  type="text"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  placeholder="State"
                  className="h-10 px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm"
                />
                <input
                  type="text"
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                  placeholder="PIN"
                  className="h-10 px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm font-mono"
                />
              </div>
              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 h-10 rounded-xl border border-[var(--border)] text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex-1 h-10 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
                >
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isSaving ? 'Saving...' : editingBranch ? 'Save Changes' : 'Add Branch'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
