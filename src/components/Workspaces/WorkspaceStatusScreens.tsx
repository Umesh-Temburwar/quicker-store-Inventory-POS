import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  GitBranch,
  Headset,
  LogOut,
  Plus,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Logo } from '../brand/Logo';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { getLoginLanguagePref, getOnboardingCopy } from '../../i18n/onboardingTranslations';

export const BranchSelectScreen: React.FC = () => {
  const { activeWorkspace, switchBranch, openWorkspacesPage, workspaces } = useWorkspace();
  const { brandTheme } = useTheme();
  const copy = getOnboardingCopy(getLoginLanguagePref());

  if (!activeWorkspace) return null;

  return (
    <div className="min-h-screen w-full bg-[var(--bg)] text-[var(--fg)] flex flex-col">
      <header className="h-16 border-b border-[var(--border)] bg-[var(--surface-1)] px-4 sm:px-6 flex items-center justify-between">
        <Logo variant="full" app="store" size={24} mono={brandTheme === 'mono'} />
        {workspaces.length > 1 && (
          <button
            type="button"
            onClick={openWorkspacesPage}
            className="text-xs font-semibold text-[var(--brand-primary)] hover:underline cursor-pointer"
          >
            {copy.switchBusiness}
          </button>
        )}
      </header>
      <main className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-lg rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-6 shadow-sm space-y-5">
          <div>
            <h1 className="text-xl font-bold text-[var(--fg)]">{copy.selectBranchTitle}</h1>
            <p className="text-xs text-[var(--fg-muted)] mt-1">
              {activeWorkspace.name} • {copy.selectBranchSubtitle}
            </p>
          </div>
          <div className="space-y-2.5">
            {activeWorkspace.branches.map((branch) => (
              <button
                key={branch.id}
                type="button"
                onClick={() => void switchBranch(branch.id)}
                className="w-full text-left p-4 rounded-xl border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--brand-primary)] flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <GitBranch className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[var(--fg)] truncate">{branch.name}</p>
                    <p className="text-xs text-[var(--fg-muted)]">
                      {branch.branch_code} • {[branch.city, branch.state].filter(Boolean).join(', ') || branch.branch_type}
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
              </button>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
};

export const SuspendedBusinessScreen: React.FC = () => {
  const { signOut } = useAuth();
  const { activeWorkspace, workspaces, openWorkspacesPage } = useWorkspace();
  const { brandTheme } = useTheme();
  const copy = getOnboardingCopy(getLoginLanguagePref());

  return (
    <div className="min-h-screen w-full bg-[var(--bg)] text-[var(--fg)] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-6 shadow-sm space-y-4 text-center">
        <div className="flex justify-center">
          <Logo variant="full" app="store" size={24} mono={brandTheme === 'mono'} />
        </div>
        <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/50 text-rose-600 mx-auto flex items-center justify-center">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-[var(--fg)]">{copy.suspendedTitle}</h1>
          <p className="text-xs text-[var(--fg-muted)]">
            {activeWorkspace?.name ? `${activeWorkspace.name}: ` : ''}
            {activeWorkspace?.suspension_reason || copy.suspendedSubtitle}
          </p>
        </div>
        <div className="flex flex-col gap-2 pt-2">
          <a
            href="mailto:support@quickerstore.app"
            className="min-h-[42px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5"
            style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
          >
            <Headset className="w-4 h-4" />
            <span>{copy.contactSupport}</span>
          </a>
          {workspaces.filter((w) => w.status === 'active').length > 0 && (
            <button
              type="button"
              onClick={openWorkspacesPage}
              className="min-h-[40px] rounded-xl border border-[var(--border)] text-xs font-semibold cursor-pointer"
            >
              {copy.switchBusiness}
            </button>
          )}
          <button
            type="button"
            onClick={() => void signOut()}
            className="min-h-[40px] rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--fg-muted)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{copy.signOut}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export const NoMembershipScreen: React.FC = () => {
  const { signOut } = useAuth();
  const { openOnboardingWizard, setScreenMode } = useWorkspace();
  const { brandTheme } = useTheme();
  const copy = getOnboardingCopy(getLoginLanguagePref());

  return (
    <div className="min-h-screen w-full bg-[var(--bg)] text-[var(--fg)] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-6 shadow-sm space-y-4 text-center">
        <div className="flex justify-center">
          <Logo variant="full" app="store" size={24} mono={brandTheme === 'mono'} />
        </div>
        <div className="w-12 h-12 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--brand-primary)] mx-auto flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-[var(--fg)]">{copy.noMembershipTitle}</h1>
          <p className="text-xs text-[var(--fg-muted)]">{copy.noMembershipSubtitle}</p>
        </div>
        <div className="flex flex-col gap-2 pt-2">
          <button
            type="button"
            onClick={() => openOnboardingWizard(false)}
            className="min-h-[42px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
          >
            <Plus className="w-4 h-4" />
            <span>{copy.createBusinessBtn}</span>
          </button>
          <button
            type="button"
            onClick={() => setScreenMode('onboarding_welcome')}
            className="min-h-[40px] rounded-xl border border-[var(--border)] text-xs font-semibold cursor-pointer"
          >
            {copy.joinBusinessBtn}
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            className="min-h-[40px] rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--fg-muted)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{copy.signOut}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export const SuperAdminNoticeScreen: React.FC = () => {
  const { signOut } = useAuth();
  const { setScreenMode, workspaces } = useWorkspace();
  const { brandTheme } = useTheme();
  const copy = getOnboardingCopy(getLoginLanguagePref());

  return (
    <div className="min-h-screen w-full bg-[var(--bg)] text-[var(--fg)] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-6 shadow-sm space-y-4 text-center">
        <div className="flex justify-center">
          <Logo variant="full" app="control" size={26} mono={brandTheme === 'mono'} />
        </div>
        <div className="w-12 h-12 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--brand-primary)] mx-auto flex items-center justify-center">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-[var(--fg)]">{copy.superAdminTitle}</h1>
          <p className="text-xs text-[var(--fg-muted)]">{copy.superAdminSubtitle}</p>
        </div>
        <div className="flex flex-col gap-2 pt-2">
          {workspaces.length > 0 && (
            <button
              type="button"
              onClick={() => setScreenMode('workspaces')}
              className="min-h-[42px] rounded-xl text-xs font-bold cursor-pointer"
              style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
            >
              {copy.workspacesTitle}
            </button>
          )}
          <button
            type="button"
            onClick={() => void signOut()}
            className="min-h-[40px] rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--fg-muted)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{copy.signOut}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
