import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardPaste,
  KeyRound,
  Loader2,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { acceptBusinessInvitation } from '../../../services/workspaceService';
import { SettingsScopeBadge } from '../components/SettingsScopeBadge';
import { useUnsavedChangesContext } from '../hooks/useUnsavedChanges';

const formatInviteError = (raw?: string): string => {
  const msg = raw || '';
  if (/INVITE_EXPIRED/i.test(msg)) return 'This invitation token has expired. Ask the owner for a new invite.';
  if (/INVITE_REVOKED/i.test(msg)) return 'This invitation was revoked by the workspace owner.';
  if (/INVITE_ALREADY_USED|already used/i.test(msg)) return 'This invitation token has already been used.';
  if (/INVITE_EMAIL_MISMATCH|different email/i.test(msg)) return 'This invitation was issued to a different email address.';
  if (/WORKSPACE_INACTIVE/i.test(msg)) return 'This workspace is archived, suspended, or inactive and cannot be joined.';
  if (/ALREADY_MEMBER/i.test(msg)) return 'You are already an active member of this workspace.';
  if (/MEMBERSHIP_SUSPENDED/i.test(msg)) return 'Your membership in this workspace is suspended. Contact the owner.';
  if (/ROLE_ESCALATION_BLOCKED/i.test(msg)) return 'Owner or Admin roles cannot be claimed via invite token.';
  if (/INVITE_NOT_FOUND|Invalid invitation/i.test(msg)) return 'Invalid invitation token. Double-check and try again.';
  return msg || 'Could not validate this invitation token. Please try again.';
};

export const JoinWorkspaceCard: React.FC = () => {
  const { user } = useAuth();
  const { activeWorkspace, refreshWorkspaces, switchWorkspace } = useWorkspace();
  const { guardNavigation } = useUnsavedChangesContext();

  const [token, setToken] = useState('');
  const [isJoining, setIsJoining] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState<{
    storeId: string;
    storeName?: string;
    role?: string;
  } | null>(null);

  const handlePaste = async () => {
    setError(null);
    try {
      const text = await navigator.clipboard?.readText();
      if (text && text.trim()) {
        setToken(text.trim());
      } else {
        setError('Clipboard is empty. Copy the invite token first.');
      }
    } catch {
      setError('Clipboard access blocked. Paste the token manually into the field.');
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isJoining) return;
    if (!user?.id) {
      setError('Please sign in again to join a workspace.');
      return;
    }
    const clean = token.trim();
    if (clean.length < 8) {
      setError('Enter a valid invitation token.');
      return;
    }

    setError(null);
    setJoined(null);
    setIsJoining(true);
    try {
      // Never auto-switch so the caller's active workspace stays untouched until confirmed.
      const res = await acceptBusinessInvitation(user.id, clean, { autoSwitch: false });
      if (!res.success || !res.storeId) {
        setError(formatInviteError(res.error));
        return;
      }
      setToken('');
      setJoined({ storeId: res.storeId, storeName: res.storeName, role: res.role });
      await refreshWorkspaces(true);
    } finally {
      setIsJoining(false);
    }
  };

  const handleSwitchNow = () => {
    if (!joined || isSwitching) return;
    guardNavigation(() => {
      void (async () => {
        setIsSwitching(true);
        const res = await switchWorkspace(joined.storeId);
        setIsSwitching(false);
        if (!res.success) {
          setError(res.error || 'Could not switch to the joined workspace.');
        }
      })();
    });
  };

  return (
    <div
      id="settings-join-workspace"
      className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-[#24352F]"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Join Workspace by Invite Token</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] mt-0.5">
            Accept a one-time invitation to another active business. Your current workspace stays active until you choose to switch.
          </p>
        </div>
        <SettingsScopeBadge scope="account" />
      </div>

      <form onSubmit={(e) => void handleJoin(e)} className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <KeyRound
            className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={token}
            onChange={(e) => {
              setToken(e.target.value);
              if (error) setError(null);
            }}
            aria-label="Workspace invitation token"
            placeholder="Paste one-time invite token"
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-slate-50 dark:bg-[#0B1210] border border-slate-300 dark:border-[#24352F] text-xs font-mono"
          />
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={isJoining}
            onClick={() => void handlePaste()}
            className="h-10 px-3 rounded-xl border border-slate-300 dark:border-[#24352F] text-xs font-semibold inline-flex items-center gap-1.5 hover:border-emerald-500 cursor-pointer disabled:opacity-50"
          >
            <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Paste</span>
          </button>
          <button
            type="submit"
            disabled={isJoining || !token.trim()}
            className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isJoining && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            <span>{isJoining ? 'Validating...' : 'Join Workspace'}</span>
          </button>
        </div>
      </form>

      {error && (
        <div
          role="alert"
          className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {joined && (
        <div
          role="status"
          className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-300 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-start gap-2 text-xs text-emerald-900 dark:text-emerald-200 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>
              Joined <strong>{joined.storeName || 'new workspace'}</strong>
              {joined.role ? ` as ${joined.role}` : ''}. Staying on{' '}
              <strong>{activeWorkspace?.name || 'current workspace'}</strong>.
            </span>
          </div>
          <button
            type="button"
            disabled={isSwitching}
            onClick={handleSwitchNow}
            className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 shrink-0"
          >
            {isSwitching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            <span>Switch Now</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
