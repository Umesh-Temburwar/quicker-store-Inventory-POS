import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  GitBranch,
  KeyRound,
  LogOut,
  Plus,
  Search,
  Settings,
  Store,
  UserPlus,
  X,
  AlertCircle,
  MoreHorizontal,
} from 'lucide-react';
import { Logo } from '../brand/Logo';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useStore } from '../../context/StoreContext';
import { getBusinessTypeByCode } from '../../config/businessCatalog';
import { getLoginLanguagePref, getOnboardingCopy } from '../../i18n/onboardingTranslations';
import { QLoader } from '../brand/QLoader';

export const WorkspacesPage: React.FC = () => {
  const { signOut } = useAuth();
  const { setActiveView } = useStore();
  const {
    workspaces,
    isSwitching,
    switchWorkspace,
    openOnboardingWizard,
    acceptInvitation,
  } = useWorkspace();
  const { brandTheme } = useTheme();
  const copy = getOnboardingCopy(getLoginLanguagePref());

  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isJoinOpen, setIsJoinOpen] = useState(false);
  const [inviteToken, setInviteToken] = useState('');
  const [isJoining, setIsJoining] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workspaces.filter((w) => {
      if (!q) return true;
      const bt = getBusinessTypeByCode(w.business_type_code)?.name || w.business_type_code;
      return (
        w.name.toLowerCase().includes(q) ||
        w.code.toLowerCase().includes(q) ||
        bt.toLowerCase().includes(q)
      );
    });
  }, [workspaces, query]);

  const handleOpen = async (storeId: string) => {
    setError(null);
    const res = await switchWorkspace(storeId);
    if (!res.success) {
      setError(res.error || 'Could not switch workspace.');
      return;
    }
    // The switchWorkspace will set screenMode to 'dashboard', 
    // but we need to navigate to our specific view AFTER workspace is ready
  };

  const handleManageBusiness = async (storeId: string) => {
    setError(null);
    const res = await switchWorkspace(storeId);
    if (!res.success) {
      setError(res.error || 'Could not switch workspace.');
      return;
    }
    // Wait for workspace to fully initialize before navigating
    setTimeout(() => {
      setActiveView('manage-business');
    }, 150);
  };

  const handleManageBranches = async (storeId: string) => {
    setError(null);
    const res = await switchWorkspace(storeId);
    if (!res.success) {
      setError(res.error || 'Could not switch workspace.');
      return;
    }
    // Wait for workspace to fully initialize before navigating
    setTimeout(() => {
      setActiveView('manage-branches');
    }, 150);
  };

  const handleManageWorkspace = async (storeId: string) => {
    setError(null);
    const res = await switchWorkspace(storeId);
    if (!res.success) {
      setError(res.error || 'Could not switch workspace.');
      return;
    }
    // Wait for workspace to fully initialize before navigating
    setTimeout(() => {
      setActiveView('manage-workspace');
    }, 150);
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isJoining || !inviteToken.trim()) return;
    setError(null);
    setIsJoining(true);
    try {
      const res = await acceptInvitation(inviteToken.trim());
      if (!res.success) {
        setError(res.error || 'Invalid invitation token.');
      } else {
        setIsJoinOpen(false);
        setInviteToken('');
      }
    } finally {
      setIsJoining(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[var(--bg)] text-[var(--fg)] flex flex-col">
      <header className="sticky top-0 z-20 h-16 border-b border-[var(--border)] bg-[var(--surface-1)]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          <Logo variant="full" app="store" size={26} mono={brandTheme === 'mono'} />
          <button
            type="button"
            onClick={() => void signOut()}
            className="min-h-[38px] px-3 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--fg-muted)] hover:text-[var(--fg)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{copy.signOut}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--fg)]">
              {copy.workspacesTitle}
            </h1>
            <p className="text-sm text-[var(--fg-muted)]">{copy.workspacesSubtitle}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setIsJoinOpen(true);
              }}
              className="min-h-[42px] px-4 rounded-xl border border-[var(--border)] bg-[var(--surface-1)] text-xs font-bold text-[var(--fg)] hover:border-[var(--brand-primary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>{copy.joinBusinessBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => openOnboardingWizard(false)}
              className="min-h-[42px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
            >
              <Plus className="w-4 h-4" />
              <span>{copy.addNewBusiness}</span>
            </button>
          </div>
        </div>

        <div className="relative max-w-md">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--fg-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={copy.searchBusinessesPlaceholder}
            className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border)] text-sm text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
          />
        </div>

        {error && (
          <div role="alert" className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 flex items-center gap-2 text-xs text-rose-800 dark:text-rose-200 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-8 text-center text-sm text-[var(--fg-muted)]">
            {copy.noBusinessesMatch}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((w) => {
              const typeLabel =
                w.business_type_code === 'custom'
                  ? w.custom_business_type || 'Custom Business'
                  : getBusinessTypeByCode(w.business_type_code)?.name || w.business_type_code;
              const suspended = w.status === 'suspended' || w.membership_status === 'suspended';

              return (
                <div
                  key={w.store_id}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 shadow-sm flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {w.logo_url && w.logo_url !== '/quicker-store-icon.svg' ? (
                          <img src={w.logo_url} alt={w.name} className="w-11 h-11 rounded-xl object-cover border border-[var(--border)] shrink-0" />
                        ) : (
                          <div className="w-11 h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-center shrink-0">
                            <Store className="w-5 h-5 text-[var(--brand-primary)]" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <h2 className="text-base font-bold text-[var(--fg)] truncate">{w.name}</h2>
                          <p className="font-mono text-[11px] text-[var(--fg-muted)] truncate">{w.code}</p>
                        </div>
                      </div>
                      {w.is_last_used && (
                        <span
                          className="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0"
                          style={{ backgroundColor: 'rgb(var(--primary-rgb) / 0.12)', color: 'var(--brand-primary)' }}
                        >
                          {copy.lastUsedBadge}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      <span className="px-2 py-0.5 rounded-md bg-[var(--surface-2)] border border-[var(--border)] font-semibold text-[var(--fg)]">
                        {typeLabel}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-[var(--surface-2)] border border-[var(--border)] font-medium text-[var(--fg-muted)]">
                        {w.role}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold ${
                          suspended
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        }`}
                      >
                        {suspended ? 'Suspended' : 'Active'}
                      </span>
                    </div>

                    <div className="text-xs text-[var(--fg-muted)] space-y-1">
                      <div className="flex items-center gap-1.5">
                        <GitBranch className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {w.branch_count} {copy.branchesLabel}
                        </span>
                      </div>
                      {w.categories.length > 0 && (
                        <p className="line-clamp-1">
                          {w.categories.slice(0, 4).map((c) => c.name).join(', ')}
                          {w.categories.length > 4 ? ` +${w.categories.length - 4}` : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2 pt-3 border-t border-[var(--border)]">
                    <button
                      type="button"
                      disabled={isSwitching || suspended}
                      onClick={() => void handleOpen(w.store_id)}
                      className="w-full min-h-[40px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
                    >
                      {isSwitching ? (
                        <QLoader variant="button" label="Opening" mono={brandTheme === 'mono'} />
                      ) : (
                        <>
                          <span>{copy.openWorkspace}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                    {!suspended && (w.is_primary_owner || w.role.toLowerCase() === 'owner') && (
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleManageBusiness(w.store_id);
                          }}
                          className="min-h-[34px] rounded-lg border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-[var(--brand-primary)] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <Settings className="w-3 h-3" />
                          <span>{copy.manageBusiness}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleManageBranches(w.store_id);
                          }}
                          className="min-h-[34px] rounded-lg border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-[var(--brand-primary)] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <Building2 className="w-3 h-3" />
                          <span>{copy.manageBranches}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleManageWorkspace(w.store_id);
                          }}
                          className="min-h-[34px] rounded-lg border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-[var(--brand-primary)] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <MoreHorizontal className="w-3 h-3" />
                          <span>Manage</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {isJoinOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--fg)]">{copy.joinModalTitle}</h2>
              <button type="button" onClick={() => setIsJoinOpen(false)} className="p-1 text-[var(--fg-muted)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleJoin} className="space-y-3">
              <div className="relative">
                <KeyRound className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--fg-muted)]" />
                <input
                  type="text"
                  value={inviteToken}
                  onChange={(e) => setInviteToken(e.target.value)}
                  placeholder={copy.joinTokenPlaceholder}
                  className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm font-mono text-[var(--fg)]"
                />
              </div>
              <p className="text-[11px] text-[var(--fg-muted)]">{copy.joinSecurityNote}</p>
              <button
                type="submit"
                disabled={isJoining}
                className="w-full min-h-[42px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
              >
                {isJoining ? 'Verifying...' : copy.joinSubmitBtn}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
