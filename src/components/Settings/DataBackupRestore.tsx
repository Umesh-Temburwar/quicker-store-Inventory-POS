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

const BACKUP_TAG = 'quiker-inventory-backup';
const BACKUP_VERSION = 1;

/** localStorage suffixes used by StoreContext for the per-user offline cache. */
const CACHE_KEYS = [
  'products',
  'batches',
  'sales',
  'purchases',
  'damages',
  'customers',
  'udhar_transactions',
  'expenses',
  'returns',
  'supplier_returns',
] as const;

type CacheKey = (typeof CACHE_KEYS)[number];

interface BackupPayload {
  app: string;
  version: number;
  exportedAt: string;
  counts: Record<CacheKey, number>;
  data: Record<CacheKey, unknown[]>;
}

interface RestorePreview {
  fileName: string;
  exportedAt: string;
  counts: Record<CacheKey, number>;
  payload: BackupPayload;
}

const EMPTY_COUNTS = (): Record<CacheKey, number> =>
  CACHE_KEYS.reduce((acc, key) => ({ ...acc, [key]: 0 }), {} as Record<CacheKey, number>);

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

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [preview, setPreview] = useState<RestorePreview | null>(null);

  const liveData = useMemo<Record<CacheKey, unknown[]>>(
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
      const counts = EMPTY_COUNTS();
      CACHE_KEYS.forEach((key) => {
        counts[key] = Array.isArray(liveData[key]) ? liveData[key].length : 0;
      });

      const payload: BackupPayload = {
        app: BACKUP_TAG,
        version: BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        counts,
        data: liveData,
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `quiker-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setFeedback({
        type: 'success',
        message: `Backup downloaded — ${Object.values(counts).reduce((a, b) => a + b, 0)} records included.`,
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
      const parsed = JSON.parse(raw) as BackupPayload;

      if (!parsed || parsed.app !== BACKUP_TAG || !parsed.data || typeof parsed.data !== 'object') {
        setFeedback({ type: 'error', message: 'This is not a valid Quiker backup file.' });
        setPreview(null);
        return;
      }

      const counts = EMPTY_COUNTS();
      CACHE_KEYS.forEach((key) => {
        const value = (parsed.data as Record<string, unknown>)[key];
        counts[key] = Array.isArray(value) ? value.length : 0;
      });

      setPreview({
        fileName: file.name,
        exportedAt: parsed.exportedAt || 'unknown date',
        counts,
        payload: parsed,
      });
    } catch {
      setFeedback({ type: 'error', message: 'Backup file could not be read (invalid JSON).' });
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

    try {
      const prefix = `yd_u_${user.id}_`;
      CACHE_KEYS.forEach((key) => {
        const value = (preview.payload.data as Record<string, unknown>)[key];
        localStorage.setItem(`${prefix}${key}`, JSON.stringify(Array.isArray(value) ? value : []));
      });
      setFeedback({ type: 'success', message: 'Backup restored on this device. Reloading...' });
      setTimeout(() => window.location.reload(), 900);
    } catch {
      setFeedback({
        type: 'error',
        message: 'Restore failed — device storage may be full. Free up space and try again.',
      });
    }
  };

  const totalInPreview = preview
    ? Object.values(preview.counts).reduce((a, b) => a + b, 0)
    : 0;

  return (
    <div className="p-4 bg-white dark:bg-[#131F1B] space-y-3">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
          <Database className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-800 dark:text-[#E7F0EC]">
            Backup &amp; Restore
          </p>
          <p className="text-xs text-slate-500 dark:text-[#8FA69C] leading-relaxed">
            Download a full JSON copy of this device's shop data, or restore it back from a saved
            backup file.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleBackup}
          className="inline-flex items-center gap-2 h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Download backup
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-2 h-9 px-3.5 rounded-xl border border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] text-slate-700 dark:text-[#C6D6CF] hover:bg-slate-50 dark:hover:bg-[#1A2A25] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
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
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 text-xs text-amber-800 dark:text-amber-300">
              <p className="font-semibold">Restore this backup?</p>
              <p className="mt-0.5 break-all">
                {preview.fileName} • exported {preview.exportedAt}
              </p>
              <p className="mt-1">
                {totalInPreview} records will replace this device's local data ({preview.counts.products} products,{' '}
                {preview.counts.sales} sales, {preview.counts.customers} customers).
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={confirmRestore}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Yes, restore
            </button>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-[#24352F] text-slate-600 dark:text-[#8FA69C] text-xs font-semibold transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Cancel
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <p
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
