import React from 'react';
import { AlertCircle, CheckCircle2, Loader2, RotateCcw, Save } from 'lucide-react';

interface StickySaveBarProps {
  isDirty: boolean;
  modifiedCount?: number;
  isSaving: boolean;
  isValid?: boolean;
  statusMessage?: { type: 'success' | 'error'; text: string } | null;
  onSave: () => void;
  onDiscard: () => void;
  saveLabel?: string;
  sectionLabel?: string;
}

/**
 * Reusable Sticky Save / Discard bar for editable Settings forms.
 * Visible only when the form has unsaved edits or immediate post-save feedback.
 */
export const StickySaveBar: React.FC<StickySaveBarProps> = ({
  isDirty,
  modifiedCount = 0,
  isSaving,
  isValid = true,
  statusMessage = null,
  onSave,
  onDiscard,
  saveLabel = 'Save Changes',
  sectionLabel,
}) => {
  if (!isDirty && !statusMessage) return null;

  return (
    <div
      role="region"
      aria-label={sectionLabel ? `${sectionLabel} actions` : 'Form actions'}
      aria-live="polite"
      className="sticky bottom-3 z-30 mt-3 rounded-2xl border shadow-lg backdrop-blur-md px-3.5 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--surface-1) 96%, transparent)',
        borderColor:
          statusMessage?.type === 'error'
            ? 'rgb(225 29 72 / 0.5)'
            : isDirty
            ? 'var(--brand-primary)'
            : 'var(--border)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0 flex items-center gap-2 text-xs font-semibold">
          {isDirty ? (
            <>
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: 'var(--brand-primary)' }}
                aria-hidden="true"
              />
              <span style={{ color: 'var(--fg)' }}>
                Unsaved changes
                {modifiedCount > 0 ? ` (${modifiedCount} field${modifiedCount === 1 ? '' : 's'})` : ''}
              </span>
            </>
          ) : statusMessage?.type === 'success' ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="text-emerald-800 dark:text-emerald-300 truncate">
                {statusMessage.text}
              </span>
            </>
          ) : statusMessage?.type === 'error' ? (
            <>
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span className="text-rose-700 dark:text-rose-300 truncate">
                {statusMessage.text}
              </span>
            </>
          ) : null}
        </div>

        {isDirty && (
          <div className="flex items-center gap-2 ml-auto shrink-0">
            <button
              type="button"
              disabled={isSaving}
              onClick={onDiscard}
              className="min-h-[38px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50 cursor-pointer"
              style={{
                borderColor: 'var(--border)',
                backgroundColor: 'var(--surface-2)',
                color: 'var(--fg)',
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Discard</span>
            </button>
            <button
              type="button"
              disabled={isSaving || !isValid}
              onClick={onSave}
              className="min-h-[38px] px-3.5 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-xs"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {isSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{isSaving ? 'Saving...' : saveLabel}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
