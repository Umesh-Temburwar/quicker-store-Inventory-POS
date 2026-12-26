import React, { useEffect, useState } from 'react';
import { Trash2, Loader2 } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import {
  deleteMyAccountPermanentlyServer,
  fetchAccountDeletionPreview,
  type AccountDeletionPreview,
} from '../../../services/workspaceService';

interface DeleteAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DeleteAccountModal: React.FC<DeleteAccountModalProps> = ({ isOpen, onClose }) => {
  const { user, signOut } = useAuth();
  const [deleteAccountEmailInput, setDeleteAccountEmailInput] = useState('');
  const [deleteAccountPreview, setDeleteAccountPreview] = useState<AccountDeletionPreview | null>(null);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setDeleteAccountEmailInput('');
    setDeleteAccountError(null);
    void fetchAccountDeletionPreview().then((preview) => {
      if (active && preview) setDeleteAccountPreview(preview);
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const expectedEmail = (deleteAccountPreview?.email || user?.email || '').trim().toLowerCase();

  const handleConfirmDeleteAccount = async () => {
    if (isDeletingAccount) return;
    if (!expectedEmail || deleteAccountEmailInput.trim().toLowerCase() !== expectedEmail) {
      setDeleteAccountError('Please type your exact account email address to confirm.');
      return;
    }
    setIsDeletingAccount(true);
    setDeleteAccountError(null);
    try {
      const res = await deleteMyAccountPermanentlyServer(expectedEmail);
      if (!res.success) {
        setDeleteAccountError(res.error || 'Could not delete account.');
        return;
      }
      onClose();
      await signOut();
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch {
        // ignore storage errors
      }
      window.location.href = '/';
    } finally {
      setIsDeletingAccount(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Delete Quiker ERP account permanently"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131F1B] border-2 border-rose-600 p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 shrink-0">
            <Trash2 className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-extrabold text-rose-900 dark:text-rose-200">
              Delete Account Permanently?
            </h3>
            <p className="text-xs text-rose-700 dark:text-rose-300 mt-1">
              This permanently deletes your Quiker ERP login ({user?.email}), profile, device security settings, and any workspace where you are the only owner. This cannot be undone.
            </p>
          </div>
        </div>

        {deleteAccountPreview && deleteAccountPreview.ownedStores.length > 0 && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-1">
            <p className="text-[11px] font-bold text-rose-800 dark:text-rose-200">
              Owned workspaces affected ({deleteAccountPreview.ownedStores.length}):
            </p>
            <ul className="text-[11px] text-rose-700 dark:text-rose-300 list-disc ml-4 space-y-0.5">
              {deleteAccountPreview.ownedStores.map((s) => (
                <li key={s.store_id}>
                  {s.name} ({s.code})
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-800 dark:text-[#E7F0EC] mb-1.5">
            Type{' '}
            <code className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-mono">
              {user?.email}
            </code>{' '}
            to confirm:
          </label>
          <input
            type="email"
            autoComplete="off"
            value={deleteAccountEmailInput}
            onChange={(e) => setDeleteAccountEmailInput(e.target.value)}
            placeholder={user?.email || 'your@email.com'}
            className="w-full h-10 px-3 rounded-xl border-2 border-rose-300 dark:border-rose-800 bg-white dark:bg-[#0B1210] text-sm font-mono focus:border-rose-500 focus:outline-none"
          />
        </div>

        {deleteAccountError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 font-medium"
          >
            {deleteAccountError}
          </div>
        )}

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            disabled={isDeletingAccount}
            onClick={() => {
              onClose();
              setDeleteAccountEmailInput('');
              setDeleteAccountError(null);
            }}
            className="flex-1 h-10 rounded-xl border border-slate-300 dark:border-[#24352F] text-xs font-bold text-slate-700 dark:text-[#E7F0EC] cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={
              isDeletingAccount ||
              deleteAccountEmailInput.trim().toLowerCase() !== expectedEmail
            }
            onClick={() => void handleConfirmDeleteAccount()}
            className="flex-1 h-10 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {isDeletingAccount && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isDeletingAccount ? 'Deleting...' : 'Delete Permanently'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
