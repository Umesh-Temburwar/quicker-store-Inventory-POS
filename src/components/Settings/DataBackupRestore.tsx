import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  BACKUP_CACHE_KEYS,
  BACKUP_TAG,
  BACKUP_VERSION,
  emptyBackupCounts,
  stripSensitiveFieldsDeep,
  validateBackupJson,
  type BackupCacheKey,
  type BackupPayload,
} from '../../lib/backupValidation';
import { SettingsScopeBadge } from './components/SettingsScopeBadge';

interface RestorePreview {
  fileName: string;
  exportedAt: string;
  counts: Record<BackupCacheKey, number>;
  payload: BackupPayload;
}

export const DataBackupRestore: React.FC = () => {
  const {
    products,
    batches,
    sales,
    purchases,
    damages,
    customers,
    udharTransactions,
    expenses,
    returns,
    supplierReturns,
  } = useStore();
  const { user } = useAuth();
  const { activeWorkspace } = useWorkspace();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [preview, setPreview] = useState<RestorePreview | null>(null);

  const liveData = useMemo<Record<BackupCacheKey, unknown[]>>(
    () => ({
      products,
      batches,
      sales,
      purchases,
      damages,
      customers,
      udhar_transactions: udharTransactions,
      expenses,
      returns,
      supplier_returns: supplierReturns,
    }),
    [
      products,
      batches,
      sales,
      purchases,
      damages,
      customers,
      udharTransactions,
      expenses,
      returns,
      supplierReturns,
    ]
  );

  const handleBackup = () => {
    try {
      setFeedback(null);
      const counts = emptyBackupCounts();
      const sanitized = {} as Record<BackupCacheKey, unknown[]>;
      BACKUP_CACHE_KEYS.forEach((key) => {
        const arr = Array.isArray(liveData[key]) ? stripSensitiveFieldsDeep(liveData[key]) : [];
        counts[key] = arr.length;
        sanitized[key] = arr;
      });

      const payload: BackupPayload = {
        app: BACKUP_TAG,
        version: BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        storeId: activeWorkspace?.store_id ?? null,
        storeCode: activeWorkspace?.code ?? null,
        counts,
        data: sanitized,
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `quiker-backup-${activeWorkspace?.code ? `${activeWorkspace.code.toLowerCase()}-` : ''}${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setFeedback({
        type: 'success',
        message: `Local backup downloaded — ${Object.values(counts).reduce((a, b) => a + b, 0)} records included (no tokens or secrets exported).`,
      });
    } catch {
      setFeedback({ type: 'error', message: 'Could not create the backup file. Please try again.' });
    }
  };

  const handleFilePicked: React.ChangeEventHandler<HTMLInputElement> = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setBusy(true);
    setFeedback(null);
    try {
      const raw = await file.text();
      const validation = validateBackupJson(raw, activeWorkspace?.store_id ?? null);
      if (!validation.valid || !validation.payload || !validation.counts) {
        setFeedback({ type: 'error', message: validation.error || 'Invalid backup file.' });
        setPreview(null);
        return;
      }

      setPreview({
        fileName: file.name,
        exportedAt: validation.exportedAt || 'unknown date',
        counts: validation.counts,
        payload: validation.payload,
      });
    } catch {
      setFeedback({ type: 'error', message: 'Backup file could not be read. Please choose a valid JSON backup.' });
      setPreview(null);
    } finally {
      setBusy(false);
    }
  };

  const confirmRestore = () => {
    if (!preview) return;
    if (!user?.id) {
      setFeedback({ type: 'error', message: 'Please sign in again before restoring a backup.' });
      return;
    }
    if (
      preview.payload.storeId &&
      activeWorkspace?.store_id &&
      preview.payload.storeId !== activeWorkspace.store_id
    ) {
      setFeedback({
        type: 'error',
        message: 'Cross-workspace restore blocked. Switch to the matching business first.',
      });
      setPreview(null);
      return;
    }

    try {
      const prefix = `yd_u_${user.id}_`;
      BACKUP_CACHE_KEYS.forEach((key) => {
        const value = preview.payload.data[key];
        localStorage.setItem(`${prefix}${key}`, JSON.stringify(Array.isArray(value) ? value : []));
      });
      setFeedback({
        type: 'success',
        message: 'Local cache restored on this device only (Supabase cloud database was NOT changed). Reloading...',
      });
      setTimeout(() => window.location.reload(), 900);
    } catch {
      setFeedback({
        type: 'error',
        message: 'Restore failed — device storage may be full. Existing records were not intentionally wiped.',
      });
    }
  };

  const totalInPreview = preview
    ? Object.values(preview.counts).reduce((a, b) => a + b, 0)
    : 0;

  return (
    <div className="p-4 bg-white dark:bg-[#131F1B] space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Database className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-800 dark:text-[#E7F0EC]">
              Backup &amp; Restore (JSON)
            </p>
            <p className="text-xs text-slate-500 dark:text-[#8FA69C] leading-relaxed">
              Download or restore a local copy of this device’s offline shop cache.
            </p>
          </div>
        </div>
        <SettingsScopeBadge scope="this_device" />
      </div>

      <div
        role="note"
        className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed"
      >
        <strong>This device only:</strong> Restoring a JSON file <strong>replaces</strong> this browser’s local offline cache (<code className="font-mono">yd_u_*</code>). It does <strong>not</strong> modify or restore the Supabase cloud database or other devices. Credentials and tokens are never exported.
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleBackup}
          className="inline-flex items-center gap-2 min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Download backup
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-2 min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] text-slate-700 dark:text-[#C6D6CF] hover:bg-slate-50 dark:hover:bg-[#1A2A25] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          Restore from file
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={handleFilePicked}
        />
      </div>

      {preview && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/35 p-3 space-y-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 text-xs text-amber-900 dark:text-amber-200 space-y-0.5">
              <p className="font-semibold">Replace this device’s local cache?</p>
              <p className="break-all">
                {preview.fileName} • exported {preview.exportedAt}
              </p>
              <p>
                {totalInPreview} records will <strong>replace</strong> (not merge) local data on this device ({preview.counts.products} products, {preview.counts.sales} sales, {preview.counts.customers} customers). Supabase cloud data is untouched.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={confirmRestore}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Yes, replace local cache
            </button>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-[#24352F] text-slate-700 dark:text-[#C6D6CF] text-xs font-semibold transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Cancel
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <p
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`text-xs font-medium ${
            feedback.type === 'success'
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-red-600 dark:text-red-400'
          }`}
        >
          {feedback.message}
        </p>
      )}
    </div>
  );
};

export default DataBackupRestore;
