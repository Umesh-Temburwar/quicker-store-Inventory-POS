import React from 'react';
import { Building2, ArrowLeft, Plus, MapPin, Settings, User, Archive, Edit, Trash2 } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useWorkspace } from '../../context/WorkspaceContext';

export const ManageBranchesPage: React.FC = () => {
  const { setActiveView } = useStore();
  const { activeWorkspace, workspaces } = useWorkspace();

  if (!activeWorkspace) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center">
        <p className="text-[var(--fg-muted)]">No active business selected</p>
      </div>
    );
  }

  // Get current workspace to access branches
  const currentWorkspace = workspaces.find(w => w.store_id === activeWorkspace.store_id);
  const branches = currentWorkspace?.branches || [];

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
                <h1 className="text-2xl font-bold">Manage Branches</h1>
                <p className="text-sm text-[var(--fg-muted)] mt-0.5">{activeWorkspace.name}</p>
              </div>
            </div>
            <button
              onClick={() => {
                // TODO: Open Add Branch modal
                console.log('Add new branch');
              }}
              className="px-4 py-2 rounded-lg text-sm font-bold cursor-pointer transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
            >
              <Plus className="w-4 h-4 inline mr-2" />
              Add Branch
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        {/* Stats */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
          <div className="p-4 rounded-xl bg-[var(--surface-1)] border border-[var(--border)]">
            <p className="text-sm text-[var(--fg-muted)] mb-1">Total Branches</p>
            <p className="text-2xl font-bold">{branches.length}</p>
          </div>
          <div className="p-4 rounded-xl bg-[var(--surface-1)] border border-[var(--border)]">
            <p className="text-sm text-[var(--fg-muted)] mb-1">Active Branches</p>
            <p className="text-2xl font-bold">{branches.filter(b => b.is_active).length}</p>
          </div>
          <div className="p-4 rounded-xl bg-[var(--surface-1)] border border-[var(--border)]">
            <p className="text-sm text-[var(--fg-muted)] mb-1">Default Branch</p>
            <p className="text-sm font-semibold mt-2">
              {branches.find(b => b.is_default)?.name || 'Not set'}
            </p>
          </div>
        </div>

        {/* Branches List */}
        {branches.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[var(--surface-1)] border-2 border-dashed border-[var(--border)] text-center">
            <Building2 className="w-12 h-12 mx-auto mb-4 text-[var(--fg-muted)]" />
            <h3 className="text-lg font-bold mb-2">No Branches Yet</h3>
            <p className="text-sm text-[var(--fg-muted)] mb-6">
              Add your first branch to start managing multiple locations
            </p>
            <button
              onClick={() => console.log('Add first branch')}
              className="px-6 py-3 rounded-lg text-sm font-bold cursor-pointer"
              style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
            >
              <Plus className="w-4 h-4 inline mr-2" />
              Add First Branch
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {branches.map((branch) => (
              <div
                key={branch.id}
                className="p-5 rounded-xl bg-[var(--surface-1)] border border-[var(--border)] hover:border-[var(--brand-primary)] transition-colors"
              >
                <div className="flex items-start justify-between mb-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <h3 className="font-bold text-lg">{branch.name}</h3>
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
                    <p className="text-xs font-mono text-[var(--fg-muted)] mb-3">
                      Code: {branch.branch_code}
                    </p>
                    {(branch.city || branch.state) && (
                      <div className="flex items-start gap-2 text-sm text-[var(--fg-muted)]">
                        <MapPin className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{[branch.city, branch.state].filter(Boolean).join(', ')}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-2">
                    <button
                      onClick={() => console.log('Edit branch:', branch.id)}
                      className="p-2 rounded-lg hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
                      title="Edit Branch"
                    >
                      <Edit className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => console.log('Archive branch:', branch.id)}
                      className="p-2 rounded-lg hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
                      title="Archive Branch"
                    >
                      <Archive className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-3 border-t border-[var(--border)]">
                  <button
                    onClick={() => console.log('Open branch:', branch.id)}
                    className="flex-1 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-opacity hover:opacity-90"
                    style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
                  >
                    Open Branch
                  </button>
                  <button
                    onClick={() => console.log('Manage branch:', branch.id)}
                    className="px-4 py-2 rounded-lg border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
                  >
                    <Settings className="w-3 h-3 inline mr-1" />
                    Manage
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Coming Soon Notice */}
        <div className="mt-6 p-4 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800">
          <p className="text-sm text-amber-800 dark:text-amber-200 text-center">
            🚧 <strong>Under Development:</strong> Full branch management with stock isolation coming soon. Currently displays existing branches.
          </p>
        </div>
      </div>
    </div>
  );
};