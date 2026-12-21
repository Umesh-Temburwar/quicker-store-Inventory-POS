import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  KeyRound,
  LogOut,
  PlayCircle,
  ShieldCheck,
  UserPlus,
  X,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { Logo } from '../brand/Logo';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { getLoginLanguagePref, getOnboardingCopy } from '../../i18n/onboardingTranslations';
import { QLoader } from '../brand/QLoader';

export const WelcomeScreen: React.FC = () => {
  const { user, signOut } = useAuth();
  const { draft, pendingInvitations, openOnboardingWizard, acceptInvitation, openWorkspacesPage, workspaces } =
    useWorkspace();
  const { brandTheme } = useTheme();
  const copy = getOnboardingCopy(getLoginLanguagePref());

  const ownerName =
    (typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()) ||
    user?.email?.split('@')[0] ||
    'Owner';

  const [isJoinOpen, setIsJoinOpen] = useState(false);
  const [inviteToken, setInviteToken] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joinSuccess, setJoinSuccess] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isJoining) return;
    setJoinError(null);
    setJoinSuccess(null);
    if (!inviteToken.trim()) {
      setJoinError('Please paste a valid invitation token.');
      return;
    }
    setIsJoining(true);
    try {
      const res = await acceptInvitation(inviteToken.trim());
      if (!res.success) {
        setJoinError(res.error || 'Invitation could not be verified.');
      } else {
        setJoinSuccess('Invitation accepted! Opening workspace...');
        setIsJoinOpen(false);
      }
    } finally {
      setIsJoining(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[var(--bg)] text-[var(--fg)] flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-20 h-16 border-b border-[var(--border)] bg-[var(--surface-1)]/95 backdrop-blur-md">
        <div className="max-w-4xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          <Logo variant="full" app="store" size={26} mono={brandTheme === 'mono'} />
          <div className="flex items-center gap-2">
            {workspaces.length > 0 && (
              <button
                type="button"
                onClick={openWorkspacesPage}
                className="min-h-[38px] px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-xs font-semibold text-[var(--fg)] hover:border-[var(--brand-primary)] transition cursor-pointer"
              >
                {copy.workspacesTitle}
              </button>
            )}
            <button
              type="button"
              onClick={() => void signOut()}
              className="min-h-[38px] px-3 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)] inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{copy.signOut}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-2xl space-y-6">
          <div className="space-y-2">
            <span
              className="inline-flex items-center px-3 py-1 rounded-full border border-[var(--border)] font-mono text-[11px] font-semibold uppercase tracking-widest text-[var(--brand-primary)]"
              style={{ backgroundColor: 'rgb(var(--primary-rgb) / 0.10)' }}
            >
              Quiker Workspace Setup
            </span>
            <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-[var(--fg)]">
              {copy.welcomeHeading.replace('{name}', ownerName)}
            </h1>
            <p className="text-sm sm:text-base text-[var(--fg-muted)]">
              {copy.welcomeSubtitle}
            </p>
          </div>

          {joinSuccess && (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 flex items-center gap-2.5 text-sm text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{joinSuccess}</span>
            </div>
          )}

          {/* Action Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => openOnboardingWizard(false)}
              className="text-left rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 shadow-sm hover:border-[var(--brand-primary)] transition group cursor-pointer flex flex-col justify-between gap-4"
            >
              <div className="w-11 h-11 rounded-xl flex items-center justify-center" style={{ backgroundColor: 'rgb(var(--primary-rgb) / 0.12)' }}>
                <Building2 className="w-5 h-5 text-[var(--brand-primary)]" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-bold text-[var(--fg)]">{copy.createBusinessBtn}</h2>
                <p className="text-xs text-[var(--fg-muted)] leading-relaxed">
                  Launch a new shop, warehouse, or multi-branch workspace with custom categories and POS settings.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--brand-primary)] group-hover:translate-x-0.5 transition-transform">
                <span>Start setup</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setJoinError(null);
                setIsJoinOpen(true);
              }}
              className="text-left rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 shadow-sm hover:border-[var(--brand-primary)] transition group cursor-pointer flex flex-col justify-between gap-4"
            >
              <div className="w-11 h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-center">
                <UserPlus className="w-5 h-5 text-[var(--fg)]" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-bold text-[var(--fg)]">{copy.joinBusinessBtn}</h2>
                <p className="text-xs text-[var(--fg-muted)] leading-relaxed">
                  Accept a valid invitation token sent by your business owner or administrator.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--fg)] group-hover:text-[var(--brand-primary)] transition-colors">
                <span>Enter invitation token</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>
          </div>

          {/* Resume Draft Banner */}
          {draft && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <PlayCircle className="w-5 h-5 text-[var(--brand-primary)] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-[var(--fg)]">
                    {copy.resumeSetupBtn}: {draft.payload?.businessName || 'Untitled Business'}
                  </h3>
                  <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                    Saved at Step {draft.current_step} of 7 • Last saved{' '}
                    {new Date(draft.last_saved_at).toLocaleString()}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openOnboardingWizard(true)}
                className="min-h-[42px] px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-opacity hover:opacity-90"
                style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
              >
                <span>{copy.resumeSetupBtn}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Pending Invitations */}
          {pendingInvitations.length > 0 && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-4 space-y-3">
              <h3 className="text-xs font-mono uppercase tracking-widest font-semibold text-[var(--fg-muted)]">
                {copy.pendingInvitesTitle}
              </h3>
              <div className="space-y-2">
                {pendingInvitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[var(--fg)] truncate">{inv.store_name}</p>
                      <p className="text-xs text-[var(--fg-muted)]">
                        Role: {inv.role} • Expires {new Date(inv.expires_at).toLocaleDateString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsJoinOpen(true)}
                      className="min-h-[36px] px-3 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] text-xs font-semibold text-[var(--brand-primary)] hover:border-[var(--brand-primary)] cursor-pointer shrink-0"
                    >
                      Enter Token
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="flex items-start gap-2 text-xs text-[var(--fg-muted)]">
            <ShieldCheck className="w-4 h-4 text-[var(--brand-primary)] shrink-0 mt-0.5" />
            <span>{copy.joinSecurityNote}</span>
          </p>
        </div>
      </main>

      {/* Join Existing Business Modal */}
      {isJoinOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="join-business-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="join-business-title" className="text-lg font-bold text-[var(--fg)]">
                  {copy.joinModalTitle}
                </h2>
                <p className="text-xs text-[var(--fg-muted)] mt-0.5">{copy.joinModalDesc}</p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setIsJoinOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--fg-muted)] hover:bg-[var(--surface-2)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {joinError && (
              <div role="alert" className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{joinError}</span>
              </div>
            )}

            <form onSubmit={handleJoinSubmit} className="space-y-3">
              <div>
                <label htmlFor="invite-token-input" className="block text-xs font-semibold text-[var(--fg)] mb-1">
                  {copy.joinTokenLabel}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--fg-muted)] pointer-events-none" />
                  <input
                    id="invite-token-input"
                    type="text"
                    value={inviteToken}
                    onChange={(e) => setInviteToken(e.target.value)}
                    placeholder={copy.joinTokenPlaceholder}
                    className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm font-mono text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsJoinOpen(false)}
                  className="min-h-[40px] px-4 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isJoining}
                  className="min-h-[40px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                  style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
                >
                  {isJoining ? (
                    <>
                      <QLoader variant="button" label="Verifying" mono={brandTheme === 'mono'} />
                      <span>Verifying...</span>
                    </>
                  ) : (
                    <span>{copy.joinSubmitBtn}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
