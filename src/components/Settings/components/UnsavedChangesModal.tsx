import React from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';

interface UnsavedChangesModalProps {
  isOpen: boolean;
  dirtyLabels: string[];
  canSave?: boolean;
  isSaving?: boolean;
  error?: string | null;
  onStay: () => void;
  onDiscardAndContinue: () => void;
  onSaveAndContinue?: () => void;
}

export const UnsavedChangesModal: React.FC<UnsavedChangesModalProps> = ({
  isOpen,
  dirtyLabels,
  canSave = false,
  isSaving = false,
  error = null,
  onStay,
  onDiscardAndContinue,
  onSaveAndContinue,
}) => {
  if (!isOpen) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="unsaved-changes-title"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
    >
      <div
        className="w-full max-w-md rounded-2xl border p-5 sm:p-6 shadow-2xl space-y-4"
        style={{
          backgroundColor: 'var(--surface-1)',
          borderColor: 'var(--border)',
          color: 'var(--fg)',
        }}
      >
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 shrink-0">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="unsaved-changes-title" className="text-base font-bold">
              Unsaved changes
            </h3>
            <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--fg-muted)' }}>
              You have unsaved changes in{' '}
              <strong>{dirtyLabels.length > 0 ? dirtyLabels.join(', ') : 'Settings'}</strong>.
              Save or discard them before leaving.
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 font-medium"
          >
            {error}
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
          <button
            type="button"
            disabled={isSaving}
            onClick={onStay}
            className="flex-1 min-h-[42px] px-3 rounded-xl border text-xs font-bold cursor-pointer disabled:opacity-50"
            style={{
              borderColor: 'var(--border)',
              backgroundColor: 'var(--surface-2)',
              color: 'var(--fg)',
            }}
          >
            Stay on page
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onDiscardAndContinue}
            className="flex-1 min-h-[42px] px-3 rounded-xl border border-rose-400/70 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            Discard &amp; continue
          </button>
          {canSave && onSaveAndContinue && (
            <button
              type="button"
              disabled={isSaving}
              onClick={onSaveAndContinue}
              className="flex-1 min-h-[42px] px-3 rounded-xl text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSaving ? 'Saving...' : 'Save & continue'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
