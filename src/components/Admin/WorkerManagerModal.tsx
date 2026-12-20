import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  X,
  Users,
  UserPlus,
  Search,
  KeyRound,
  Copy,
  Check,
  Pencil,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  RefreshCw,
  UserCheck,
  UserX,
  Sparkles,
  BadgeCheck,
  Lock,
  Trash2,
  MessageCircle
} from 'lucide-react';
import {
  StoreWorkerRecord,
  WorkerPermissions,
  WorkerRoleOption,
  DEFAULT_PERMISSIONS_BY_ROLE,
  listStoreWorkers,
  createStoreWorker,
  updateStoreWorkerCredentials,
  deleteStoreWorker,
  isMissingPhase87SchemaError,
  extractSupabaseErrorMessage
} from '../../services/workerService';
import { useActiveStoreProfile } from '../../services/storeProfileService';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';

interface WorkerManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ROLE_OPTIONS: { value: WorkerRoleOption; label: string; hint: string }[] = [
  { value: 'Cashier', label: 'Counter Cashier', hint: 'POS billing & online orders' },
  { value: 'Manager', label: 'Store Manager', hint: 'Full store ops, stock & reports' },
  { value: 'Admin', label: 'Shop Admin', hint: 'POS, stock, khata & orders' },
  { value: 'inventory_staff', label: 'Inventory Staff', hint: 'Stock inward, batches & expiry' },
  { value: 'packer', label: 'Order Packer', hint: 'Online order picking & packing' },
  { value: 'delivery_boy', label: 'Delivery Rider', hint: 'Assigned online deliveries' },
];

const PERMISSION_META: { key: keyof WorkerPermissions; label: string }[] = [
  { key: 'pos', label: 'POS Billing' },
  { key: 'inventory_view', label: 'View Stock' },
  { key: 'inventory_edit', label: 'Add / Edit Stock' },
  { key: 'online_orders', label: 'Online Orders' },
  { key: 'khata', label: 'Udhar Khata' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'reports', label: 'Profit & Reports' },
];

const generateSecureTempPassword = (): string => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let result = '';
  for (let i = 0; i < 8; i += 1) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
};

const generateSecureMasterPin = (): string => {
  return String(Math.floor(100000 + Math.random() * 900000));
};

const formatWhatsAppPhone = (rawPhone?: string | null): string | null => {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits || digits.length < 10) return null;
  if (digits.length === 10) return `91${digits}`;
  return digits;
};

interface WorkerSharePayload {
  storeName: string;
  storeCode: string;
  fullName: string;
  workerCode: string;
  username: string;
  loginEmail?: string | null;
  role: string;
  counterName?: string | null;
  password?: string;
  masterPin?: string;
  masterPinConfigured?: boolean;
  permissions?: WorkerPermissions;
}

const buildWorkerWhatsAppMessage = (payload: WorkerSharePayload): string => {
  const portalUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://quicker-store.vercel.app';
  const enabledModules = payload.permissions
    ? PERMISSION_META.filter((m) => payload.permissions?.[m.key]).map((m) => m.label)
    : [];

  const roleLine = `${payload.role}${payload.counterName ? ` (${payload.counterName})` : ''}`;
  const passwordLine = payload.password ? payload.password : 'Use your assigned password';
  const masterPinLine = payload.masterPin
    ? payload.masterPin
    : payload.masterPinConfigured
    ? 'Required at lock screen (contact Shop Owner if forgotten)'
    : 'Set up on first login when prompted';

  const lines = [
    `*${payload.storeName}* (${payload.storeCode})`,
    `_Staff Counter Login & Access Credentials_`,
    ``,
    `Hello ${payload.fullName},`,
    `Your authorized portal access is ready. Please find the details below.`,
    ``,
    `*Login Details*`,
    `• Portal Link: ${portalUrl}`,
    `• Worker ID: ${payload.workerCode}`,
    `• Username: ${payload.username}`,
    ...(payload.loginEmail ? [`• Login Email: ${payload.loginEmail}`] : []),
    `• Assigned Role: ${roleLine}`,
    `• Login Password: ${passwordLine}`,
    `• Master PIN: ${masterPinLine}`,
    ...(enabledModules.length > 0
      ? [``, `*Authorized Modules*`, `${enabledModules.join(', ')}`]
      : []),
    ``,
    `*How to Sign In*`,
    `1. Open ${portalUrl}`,
    `2. Sign in with Worker ID (${payload.workerCode}) or Username (${payload.username}) and your Login Password.`,
    `3. Enter your Master Security PIN to unlock the counter.`,
    ``,
    `_Please keep these credentials confidential and do not share them._`,
  ];

  return lines.join('\n');
};

const slugifyUsername = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);

export const WorkerManagerModal: React.FC<WorkerManagerModalProps> = ({ isOpen, onClose }) => {
  const activeStore = useActiveStoreProfile();
  const { session } = useAuth();
  const hasCloudSession = Boolean(session?.access_token);

  const [workers, setWorkers] = useState<StoreWorkerRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [copiedWorkerId, setCopiedWorkerId] = useState<string | null>(null);
  const [sessionSecretsMap, setSessionSecretsMap] = useState<
    Record<string, { password?: string; masterPin?: string }>
  >({});
  const [createdSummary, setCreatedSummary] = useState<{
    fullName: string;
    workerCode: string;
    username: string;
    password?: string;
    masterPin?: string;
    masterPinConfigured?: boolean;
    phone?: string;
    role: string;
    counterName?: string;
    permissions?: WorkerPermissions;
    storeCode: string;
    loginEmail: string;
    isEdit?: boolean;
  } | null>(null);

  // Add / Edit form state
  const [formMode, setFormMode] = useState<'list' | 'create' | 'edit'>('list');
  const [editingWorker, setEditingWorker] = useState<StoreWorkerRecord | null>(null);
  const [fullName, setFullName] = useState('');
  const [workerCode, setWorkerCode] = useState('');
  const [username, setUsername] = useState('');
  const [usernameEditedManually, setUsernameEditedManually] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(true);
  const [masterPin, setMasterPin] = useState('');
  const [showMasterPin, setShowMasterPin] = useState(true);
  const [role, setRole] = useState<WorkerRoleOption>('Cashier');
  const [counterName, setCounterName] = useState('Counter 1');
  const [phone, setPhone] = useState('');
  const [optionalEmail, setOptionalEmail] = useState('');
  const [permissions, setPermissions] = useState<WorkerPermissions>({
    ...DEFAULT_PERMISSIONS_BY_ROLE.Cashier,
  });
  const [isActive, setIsActive] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmDeleteWorkerId, setConfirmDeleteWorkerId] = useState<string | null>(null);
  const [isDeletingWorkerId, setIsDeletingWorkerId] = useState<string | null>(null);

  const loadWorkers = useCallback(async () => {
    setIsLoading(true);
    setSchemaMissing(false);
    try {
      const list = await listStoreWorkers();
      setWorkers(list);
    } catch (err) {
      if (isMissingPhase87SchemaError(err)) {
        setSchemaMissing(true);
      } else {
        setStatusBanner({
          type: 'error',
          message: extractSupabaseErrorMessage(err, 'Could not load workers list.'),
        });
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setStatusBanner(null);
      setCreatedSummary(null);
      setFormMode('list');
      void loadWorkers();
    }
  }, [isOpen, loadWorkers]);

  const filteredWorkers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return workers;
    return workers.filter(
      (w) =>
        w.full_name.toLowerCase().includes(q) ||
        w.worker_code.toLowerCase().includes(q) ||
        w.username.toLowerCase().includes(q) ||
        w.role.toLowerCase().includes(q)
    );
  }, [workers, searchQuery]);

  const openCreateForm = () => {
    const nextIdx = workers.length + 1;
    const suggestedCode = `WRK-${String(nextIdx).padStart(2, '0')}`;
    setEditingWorker(null);
    setFullName('');
    setWorkerCode(suggestedCode);
    setUsername('');
    setUsernameEditedManually(false);
    setPassword('');
    setShowPassword(true);
    setMasterPin(generateSecureMasterPin());
    setShowMasterPin(true);
    setRole('Cashier');
    setCounterName(`Counter ${nextIdx}`);
    setPhone('');
    setOptionalEmail('');
    setPermissions({ ...DEFAULT_PERMISSIONS_BY_ROLE.Cashier });
    setIsActive(true);
    setStatusBanner(null);
    setCreatedSummary(null);
    setFormMode('create');
  };

  const openEditForm = (w: StoreWorkerRecord) => {
    const safeRole: WorkerRoleOption =
      w.role in DEFAULT_PERMISSIONS_BY_ROLE ? (w.role as WorkerRoleOption) : 'Cashier';
    setEditingWorker(w);
    setFullName(w.full_name);
    setWorkerCode(w.worker_code);
    setUsername(w.username);
    setUsernameEditedManually(true);
    setPassword('');
    setShowPassword(false);
    setMasterPin('');
    setShowMasterPin(false);
    setRole(safeRole);
    setCounterName(w.counter_name || 'Counter 1');
    setPhone(w.phone || '');
    setOptionalEmail(w.login_email);
    setPermissions({ ...w.permissions });
    setIsActive(w.is_active);
    setStatusBanner(null);
    setCreatedSummary(null);
    setFormMode('edit');
  };

  const handleFullNameChange = (val: string) => {
    setFullName(val);
    if (formMode === 'create' && !usernameEditedManually) {
      setUsername(slugifyUsername(val));
    }
  };

  const handleRoleChange = (nextRole: WorkerRoleOption) => {
    setRole(nextRole);
    if (formMode === 'create') {
      setPermissions({ ...DEFAULT_PERMISSIONS_BY_ROLE[nextRole] });
    }
  };

  const togglePermission = (key: keyof WorkerPermissions) => {
    setPermissions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleShareWhatsApp = (payload: WorkerSharePayload, rawPhone?: string | null) => {
    const text = buildWorkerWhatsAppMessage(payload);
    const waPhone = formatWhatsAppPhone(rawPhone);
    const encoded = encodeURIComponent(text);
    const url = waPhone
      ? `https://wa.me/${waPhone}?text=${encoded}`
      : `https://wa.me/?text=${encoded}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleCopyCredentials = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWorkerId(id);
      setTimeout(() => setCopiedWorkerId(null), 2000);
    } catch {
      setStatusBanner({ type: 'error', message: 'Clipboard copy failed.' });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusBanner(null);

    if (!fullName.trim()) {
      setStatusBanner({ type: 'error', message: 'Worker full name is required.' });
      return;
    }
    if (workerCode.trim().length < 2) {
      setStatusBanner({ type: 'error', message: 'Worker ID must be at least 2 characters (e.g. WRK-01).' });
      return;
    }
    if (username.trim().length < 3) {
      setStatusBanner({ type: 'error', message: 'Username must be at least 3 characters (letters/numbers/_).' });
      return;
    }
    if (formMode === 'create' && password.length < 6) {
      setStatusBanner({ type: 'error', message: 'Password must be at least 6 characters.' });
      return;
    }
    if (formMode === 'edit' && password.length > 0 && password.length < 6) {
      setStatusBanner({ type: 'error', message: 'New password must be at least 6 characters.' });
      return;
    }
    const cleanMasterPin = masterPin.replace(/\D/g, '');
    if (formMode === 'create' && (cleanMasterPin.length < 4 || cleanMasterPin.length > 16)) {
      setStatusBanner({
        type: 'error',
        message: 'Master Security PIN must be 4 to 16 numeric digits (required to unlock worker ID).',
      });
      return;
    }
    if (formMode === 'edit' && cleanMasterPin.length > 0 && (cleanMasterPin.length < 4 || cleanMasterPin.length > 16)) {
      setStatusBanner({
        type: 'error',
        message: 'New Master Security PIN must be 4 to 16 numeric digits.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      if (supabase) {
        const { data: sessionData } = await supabase.auth.getSession();
        if (!sessionData?.session?.access_token) {
          setStatusBanner({
            type: 'error',
            message:
              'You are currently signed in via local/offline mode (no active Supabase cloud token). Please Sign Out and Sign In again online with your Shop Owner Email or Google account.',
          });
          setIsSubmitting(false);
          return;
        }
      }

      if (formMode === 'create') {
        const created = await createStoreWorker({
          fullName,
          workerCode,
          username,
          password,
          role,
          phone,
          email: optionalEmail || undefined,
          counterName,
          permissions,
          mustChangePassword: false,
          masterPasscodePin: cleanMasterPin,
        });
        setSessionSecretsMap((prev) => ({
          ...prev,
          [created.worker_id]: { password, masterPin: cleanMasterPin },
        }));
        setCreatedSummary({
          fullName: fullName.trim(),
          workerCode: created.worker_code,
          username: created.username,
          password,
          masterPin: cleanMasterPin,
          masterPinConfigured: true,
          phone: phone.trim() || undefined,
          role,
          counterName,
          permissions: { ...permissions },
          storeCode: created.store_code || activeStore.code,
          loginEmail: created.login_email,
          isEdit: false,
        });
        setStatusBanner({
          type: 'success',
          message: `Worker ${created.worker_code} (${created.username}) created with Master Security PIN and linked to ${activeStore.name}.`,
        });
      } else if (editingWorker) {
        const prevSecrets = sessionSecretsMap[editingWorker.id] || {};
        const nextPassword = password || prevSecrets.password;
        const nextPin = cleanMasterPin || prevSecrets.masterPin;
        await updateStoreWorkerCredentials({
          workerId: editingWorker.id,
          fullName,
          workerCode,
          username,
          newPassword: password || undefined,
          phone,
          role,
          counterName,
          permissions,
          isActive,
          newMasterPasscodePin: cleanMasterPin || undefined,
        });
        setSessionSecretsMap((prev) => ({
          ...prev,
          [editingWorker.id]: { password: nextPassword, masterPin: nextPin },
        }));
        setCreatedSummary({
          fullName: fullName.trim(),
          workerCode: workerCode.trim().toUpperCase(),
          username: username.trim().toLowerCase(),
          password: nextPassword,
          masterPin: nextPin,
          masterPinConfigured: Boolean(cleanMasterPin || editingWorker.master_passcode_configured),
          phone: phone.trim() || undefined,
          role,
          counterName,
          permissions: { ...permissions },
          storeCode: activeStore.code,
          loginEmail: editingWorker.login_email,
          isEdit: true,
        });
        setStatusBanner({
          type: 'success',
          message: `Updated credentials for ${workerCode.trim().toUpperCase()}${password ? ' (password changed)' : ''}${cleanMasterPin ? ' (Master PIN updated)' : ''}.`,
        });
      }

      setFormMode('list');
      await loadWorkers();
    } catch (err) {
      if (isMissingPhase87SchemaError(err)) {
        setSchemaMissing(true);
      }
      const rawMsg = extractSupabaseErrorMessage(err, 'Failed to save worker account.');
      const friendlyMsg = rawMsg.includes('is already registered')
        ? `${rawMsg} Leave "Worker Email" blank so the system auto-generates a unique worker login email (Worker still logs in with Worker ID or Username).`
        : rawMsg;
      setStatusBanner({
        type: 'error',
        message: friendlyMsg,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickToggleActive = async (worker: StoreWorkerRecord) => {
    setStatusBanner(null);
    try {
      await updateStoreWorkerCredentials({
        workerId: worker.id,
        isActive: !worker.is_active,
      });
      await loadWorkers();
      setStatusBanner({
        type: 'success',
        message: `${worker.full_name} (${worker.worker_code}) is now ${!worker.is_active ? 'Active' : 'Disabled'}.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: extractSupabaseErrorMessage(err, 'Failed to update worker status.'),
      });
    }
  };

  const handleDeleteWorker = async (worker: StoreWorkerRecord) => {
    setStatusBanner(null);
    setIsDeletingWorkerId(worker.id);
    try {
      await deleteStoreWorker(worker.id);
      setConfirmDeleteWorkerId(null);
      if (createdSummary?.workerCode === worker.worker_code) {
        setCreatedSummary(null);
      }
      await loadWorkers();
      setStatusBanner({
        type: 'success',
        message: `Worker ID ${worker.worker_code} (${worker.full_name}) permanently deleted. Historical bills remain preserved.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: extractSupabaseErrorMessage(err, 'Failed to delete worker account.'),
      });
    } finally {
      setIsDeletingWorkerId(null);
    }
  };

  if (!isOpen) return null;

  const activeCount = workers.filter((w) => w.is_active).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="worker-manager-title"
    >
      <div className="w-full sm:max-w-3xl max-h-[92vh] bg-white dark:bg-[#131F1B] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#24352F] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#24352F] flex items-center justify-between gap-3 bg-slate-50/80 dark:bg-[#0B1210]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="worker-manager-title"
                className="text-base font-extrabold text-slate-900 dark:text-white truncate"
              >
                Workers, IDs &amp; Passwords
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8FA69C] truncate">
                {activeStore.name} &bull;{' '}
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  {activeStore.code}
                </span>{' '}
                &bull; {activeCount}/{workers.length} active
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {formMode === 'list' && !schemaMissing && (
              <button
                type="button"
                onClick={openCreateForm}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 transition active:scale-95 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>Create Worker ID</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close worker manager"
              className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1A2A25] dark:hover:bg-[#24352F] text-slate-600 dark:text-slate-300 flex items-center justify-center transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {!hasCloudSession && !schemaMissing && (
            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                <strong>Local / Offline Session Detected:</strong> Creating or updating Worker IDs requires an online Supabase cloud session. If saving fails, please Sign Out and Sign In online with your Shop Owner Email or Google account.
              </span>
            </div>
          )}

          {schemaMissing && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 space-y-2 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-2 font-bold text-sm">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Database Setup Needed (Phase 87 SQL)</span>
              </div>
              <p className="leading-relaxed">
                Run <code className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 font-mono">supabase/87_phase87_store_scoping_and_worker_accounts.sql</code> in your Supabase SQL Editor first to enable store-isolated inventory and custom Worker ID accounts.
              </p>
              <button
                type="button"
                onClick={() => void loadWorkers()}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Check</span>
              </button>
            </div>
          )}

          {statusBanner && (
            <div
              role="alert"
              className={`p-3 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
                statusBanner.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              }`}
            >
              {statusBanner.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{statusBanner.message}</span>
            </div>
          )}

          {/* Shareable credentials slip immediately after create / edit */}
          {createdSummary && formMode === 'list' && (
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-900 dark:text-emerald-300">
                  <BadgeCheck className="w-4 h-4 text-emerald-600" />
                  <span>
                    {createdSummary.isEdit
                      ? 'Updated Worker Details Ready — Share with Worker'
                      : 'Worker Login Credentials Ready — Share with Worker'}
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() =>
                      handleShareWhatsApp(
                        {
                          storeName: activeStore.name,
                          storeCode: createdSummary.storeCode,
                          fullName: createdSummary.fullName,
                          workerCode: createdSummary.workerCode,
                          username: createdSummary.username,
                          loginEmail: createdSummary.loginEmail,
                          role: createdSummary.role,
                          counterName: createdSummary.counterName,
                          password: createdSummary.password,
                          masterPin: createdSummary.masterPin,
                          masterPinConfigured: createdSummary.masterPinConfigured,
                          permissions: createdSummary.permissions,
                        },
                        createdSummary.phone
                      )
                    }
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{createdSummary.phone ? 'Share on WhatsApp' : 'WhatsApp'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyCredentials(
                        buildWorkerWhatsAppMessage({
                          storeName: activeStore.name,
                          storeCode: createdSummary.storeCode,
                          fullName: createdSummary.fullName,
                          workerCode: createdSummary.workerCode,
                          username: createdSummary.username,
                          loginEmail: createdSummary.loginEmail,
                          role: createdSummary.role,
                          counterName: createdSummary.counterName,
                          password: createdSummary.password,
                          masterPin: createdSummary.masterPin,
                          masterPinConfigured: createdSummary.masterPinConfigured,
                          permissions: createdSummary.permissions,
                        }),
                        'created-summary'
                      )
                    }
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedWorkerId === 'created-summary' ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy All Details</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                <div className="p-2 rounded-xl bg-white dark:bg-[#131F1B] border border-emerald-100 dark:border-[#24352F]">
                  <span className="block text-[10px] text-slate-500 uppercase font-bold">Worker ID</span>
                  <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                    {createdSummary.workerCode}
                  </span>
                </div>
                <div className="p-2 rounded-xl bg-white dark:bg-[#131F1B] border border-emerald-100 dark:border-[#24352F]">
                  <span className="block text-[10px] text-slate-500 uppercase font-bold">Username</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {createdSummary.username}
                  </span>
                </div>
                <div className="p-2 rounded-xl bg-white dark:bg-[#131F1B] border border-emerald-100 dark:border-[#24352F]">
                  <span className="block text-[10px] text-slate-500 uppercase font-bold">Login Password</span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {createdSummary.password || 'Existing'}
                  </span>
                </div>
                <div className="p-2 rounded-xl bg-white dark:bg-[#131F1B] border border-emerald-200 dark:border-emerald-800/60">
                  <span className="block text-[10px] text-emerald-700 dark:text-emerald-400 uppercase font-bold">Master PIN</span>
                  <span className="font-mono font-extrabold text-emerald-800 dark:text-emerald-300">
                    {createdSummary.masterPin || (createdSummary.masterPinConfigured ? 'Configured' : 'Unset')}
                  </span>
                </div>
                <div className="p-2 rounded-xl bg-white dark:bg-[#131F1B] border border-emerald-100 dark:border-[#24352F] col-span-2 sm:col-span-1">
                  <span className="block text-[10px] text-slate-500 uppercase font-bold">Shop Code</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {createdSummary.storeCode}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* CREATE / EDIT FORM */}
          {(formMode === 'create' || formMode === 'edit') && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>
                    {formMode === 'create'
                      ? 'Create New Worker ID (Same Shop Inventory)'
                      : `Edit Credentials — ${editingWorker?.worker_code}`}
                  </span>
                </h3>
                <button
                  type="button"
                  onClick={() => setFormMode('list')}
                  className="text-xs font-bold text-slate-500 hover:text-slate-900 dark:text-[#8FA69C] dark:hover:text-white cursor-pointer"
                >
                  &larr; Back to Workers
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC] mb-1">
                    Worker Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => handleFullNameChange(e.target.value)}
                    placeholder="e.g. Rahul Patil"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-base sm:text-sm text-slate-900 dark:text-white font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC] mb-1">
                    Custom Worker ID *
                  </label>
                  <input
                    type="text"
                    required
                    value={workerCode}
                    onChange={(e) => setWorkerCode(e.target.value.toUpperCase())}
                    placeholder="e.g. WRK-01 or COUNTER-2"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-base sm:text-sm font-mono uppercase text-slate-900 dark:text-white font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC] mb-1">
                    Custom Username *
                  </label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => {
                      setUsernameEditedManually(true);
                      setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, ''));
                    }}
                    placeholder="e.g. rahul_pos"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-base sm:text-sm font-mono text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC]">
                      {formMode === 'create' ? 'Password * (min 6 chars)' : 'New Password (leave blank to keep)'}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setPassword(generateSecureTempPassword());
                        setShowPassword(true);
                      }}
                      className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Generate</span>
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required={formMode === 'create'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={formMode === 'create' ? 'Enter custom password' : 'Enter new password to reset'}
                      className="w-full min-h-[44px] pl-10 pr-10 py-2 rounded-xl bg-slate-50 dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-base sm:text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC]">
                      {formMode === 'create'
                        ? 'Master Security PIN * (4–16 digits)'
                        : 'Reset Master Security PIN (Optional)'}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMasterPin(generateSecureMasterPin());
                        setShowMasterPin(true);
                      }}
                      className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Generate PIN</span>
                    </button>
                  </div>
                  <div className="relative">
                    <ShieldCheck className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-600 dark:text-emerald-400 pointer-events-none" />
                    <input
                      type={showMasterPin ? 'text' : 'password'}
                      inputMode="numeric"
                      maxLength={16}
                      required={formMode === 'create'}
                      value={masterPin}
                      onChange={(e) => setMasterPin(e.target.value.replace(/\D/g, '').slice(0, 16))}
                      placeholder={formMode === 'create' ? '4 to 16 digit PIN' : 'Enter new PIN to reset'}
                      className="w-full min-h-[44px] pl-10 pr-10 py-2 rounded-xl bg-slate-50 dark:bg-[#1A2A25] border border-emerald-200 dark:border-emerald-900/60 text-base sm:text-sm font-mono tracking-widest text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"
                    />
                    <button
                      type="button"
                      onClick={() => setShowMasterPin((prev) => !prev)}
                      aria-label={showMasterPin ? 'Hide Master PIN' : 'Show Master PIN'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      {showMasterPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-[#8FA69C]">
                    Worker must enter this Master PIN immediately after login to open their counter.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC] mb-1">
                    Worker Role
                  </label>
                  <select
                    value={role}
                    onChange={(e) => handleRoleChange(e.target.value as WorkerRoleOption)}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-base sm:text-sm text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {ROLE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label} ({opt.hint})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC] mb-1">
                    Counter / Desk Label
                  </label>
                  <input
                    type="text"
                    value={counterName}
                    onChange={(e) => setCounterName(e.target.value)}
                    placeholder="e.g. Counter 1"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC] mb-1">
                    Phone Number (Optional)
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {formMode === 'create' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC] mb-1">
                      Worker Email (Optional — leave blank to avoid email conflict)
                    </label>
                    <input
                      type="email"
                      value={optionalEmail}
                      onChange={(e) => setOptionalEmail(e.target.value)}
                      placeholder={
                        username
                          ? `${username}.${activeStore.code.toLowerCase().replace(/[^a-z0-9]/g, '')}@worker.quicker.local`
                          : 'Leave empty to use Username + Worker ID'
                      }
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                )}

                {formMode === 'edit' && (
                  <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F]">
                    <div>
                      <span className="block text-xs font-bold text-slate-900 dark:text-white">
                        Account Status
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-[#8FA69C]">
                        {isActive ? 'Worker can sign in' : 'Login blocked by Shop Owner'}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isActive}
                      onClick={() => setIsActive((prev) => !prev)}
                      className={`min-h-[36px] px-3 rounded-xl text-xs font-bold transition cursor-pointer ${
                        isActive
                          ? 'bg-emerald-700 text-white'
                          : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                      }`}
                    >
                      {isActive ? 'Active' : 'Disabled'}
                    </button>
                  </div>
                )}
              </div>

              {/* Permissions Grid */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0F1916] border border-slate-200 dark:border-[#24352F] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-800 dark:text-white uppercase tracking-wide">
                    Module Access Permissions (Same Store Inventory)
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {PERMISSION_META.map((perm) => {
                    const enabled = permissions[perm.key];
                    return (
                      <button
                        key={perm.key}
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        onClick={() => togglePermission(perm.key)}
                        className={`min-h-[38px] px-3 py-1.5 rounded-full text-xs font-bold border transition active:scale-95 cursor-pointer flex items-center gap-1.5 ${
                          enabled
                            ? 'bg-emerald-700 border-emerald-700 text-white shadow-xs'
                            : 'bg-white dark:bg-[#1A2A25] border-slate-200 dark:border-[#24352F] text-slate-600 dark:text-[#8FA69C]'
                        }`}
                      >
                        {enabled && <Check className="w-3.5 h-3.5" />}
                        <span>{perm.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
                {formMode === 'edit' && editingWorker ? (
                  <button
                    type="button"
                    onClick={() => {
                      const prevSecrets = sessionSecretsMap[editingWorker.id] || {};
                      const cleanPin = masterPin.replace(/\D/g, '');
                      handleShareWhatsApp(
                        {
                          storeName: activeStore.name,
                          storeCode: activeStore.code,
                          fullName: fullName.trim() || editingWorker.full_name,
                          workerCode: workerCode.trim().toUpperCase() || editingWorker.worker_code,
                          username: username.trim().toLowerCase() || editingWorker.username,
                          loginEmail: editingWorker.login_email,
                          role,
                          counterName,
                          password: password || prevSecrets.password,
                          masterPin: cleanPin || prevSecrets.masterPin,
                          masterPinConfigured: Boolean(cleanPin || editingWorker.master_passcode_configured),
                          permissions,
                        },
                        phone || editingWorker.phone
                      );
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold flex items-center gap-2 transition active:scale-95 cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Share Info on WhatsApp</span>
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2.5 ml-auto">
                  <button
                    type="button"
                    onClick={() => setFormMode('list')}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1A2A25] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-2 transition active:scale-95 disabled:opacity-60 cursor-pointer"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Saving...</span>
                      </>
                    ) : (
                      <>
                        <KeyRound className="w-4 h-4" />
                        <span>
                          {formMode === 'create' ? 'Create Worker & Save Password' : 'Save Worker Changes'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* WORKER DIRECTORY LIST */}
          {formMode === 'list' && !schemaMissing && (
            <>
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search workers by name, Worker ID, username, or role..."
                  className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl bg-slate-100 dark:bg-[#1A2A25] border border-transparent focus:border-emerald-500 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none"
                />
              </div>

              {isLoading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-[#8FA69C]">
                  <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
                  <span>Loading shop workers...</span>
                </div>
              ) : filteredWorkers.length === 0 ? (
                <div className="py-10 px-4 text-center rounded-2xl border border-dashed border-slate-200 dark:border-[#24352F] space-y-3">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                    <Users className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {workers.length === 0 ? 'No worker accounts yet' : 'No matching workers found'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-[#8FA69C] mt-1 max-w-sm mx-auto">
                      Create custom Worker IDs, usernames, and passwords so your counter staff can operate the same shop inventory.
                    </p>
                  </div>
                  {workers.length === 0 && (
                    <button
                      type="button"
                      onClick={openCreateForm}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Create First Worker ID</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredWorkers.map((worker) => (
                    <div
                      key={worker.id}
                      className={`p-4 rounded-2xl border transition ${
                        worker.is_active
                          ? 'bg-white dark:bg-[#172621] border-slate-200 dark:border-[#24352F]'
                          : 'bg-slate-50 dark:bg-[#101916] border-slate-200/70 dark:border-[#1E2B26] opacity-75'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                              {worker.worker_code}
                            </span>
                            <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                              {worker.full_name}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                worker.is_active
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                              }`}
                            >
                              {worker.is_active ? 'Active' : 'Disabled'}
                            </span>
                            {worker.master_passcode_configured && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/50">
                                <ShieldCheck className="w-3 h-3" />
                                <span>Master PIN Active</span>
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-[#8FA69C]">
                            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                              @{worker.username}
                            </span>
                            <span>&bull; {worker.role}</span>
                            {worker.counter_name && <span>&bull; {worker.counter_name}</span>}
                            {worker.phone && <span>&bull; {worker.phone}</span>}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const secrets = sessionSecretsMap[worker.id] || {};
                              handleShareWhatsApp(
                                {
                                  storeName: activeStore.name,
                                  storeCode: activeStore.code,
                                  fullName: worker.full_name,
                                  workerCode: worker.worker_code,
                                  username: worker.username,
                                  loginEmail: worker.login_email,
                                  role: worker.role,
                                  counterName: worker.counter_name,
                                  password: secrets.password,
                                  masterPin: secrets.masterPin,
                                  masterPinConfigured: worker.master_passcode_configured,
                                  permissions: worker.permissions,
                                },
                                worker.phone
                              );
                            }}
                            aria-label={`Share login info on WhatsApp to ${worker.full_name}`}
                            title={
                              worker.phone
                                ? `Share all login details to WhatsApp (${worker.phone})`
                                : 'Share all login details via WhatsApp'
                            }
                            className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold flex items-center gap-1 cursor-pointer transition shadow-2xs"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">WhatsApp</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const secrets = sessionSecretsMap[worker.id] || {};
                              void handleCopyCredentials(
                                buildWorkerWhatsAppMessage({
                                  storeName: activeStore.name,
                                  storeCode: activeStore.code,
                                  fullName: worker.full_name,
                                  workerCode: worker.worker_code,
                                  username: worker.username,
                                  loginEmail: worker.login_email,
                                  role: worker.role,
                                  counterName: worker.counter_name,
                                  password: secrets.password,
                                  masterPin: secrets.masterPin,
                                  masterPinConfigured: worker.master_passcode_configured,
                                  permissions: worker.permissions,
                                }),
                                worker.id
                              );
                            }}
                            aria-label={`Copy credentials for ${worker.full_name}`}
                            className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-[#24352F] text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1F312B] flex items-center gap-1 cursor-pointer"
                          >
                            {copiedWorkerId === worker.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span className="hidden sm:inline">Copy</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditForm(worker)}
                            aria-label={`Edit or reset password for ${worker.full_name}`}
                            className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit / Password</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleQuickToggleActive(worker)}
                            aria-label={worker.is_active ? `Disable ${worker.full_name}` : `Activate ${worker.full_name}`}
                            title={worker.is_active ? 'Disable worker login' : 'Enable worker login'}
                            className={`min-h-[38px] w-9 rounded-xl border flex items-center justify-center cursor-pointer transition ${
                              worker.is_active
                                ? 'border-amber-200 dark:border-amber-900/60 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                                : 'border-emerald-200 dark:border-emerald-800 text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                            }`}
                          >
                            {worker.is_active ? <UserX className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setStatusBanner(null);
                              setConfirmDeleteWorkerId((prev) => (prev === worker.id ? null : worker.id));
                            }}
                            aria-label={`Delete Worker ID ${worker.worker_code}`}
                            title="Delete Worker ID permanently"
                            className="min-h-[38px] w-9 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center cursor-pointer transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {confirmDeleteWorkerId === worker.id && (
                        <div className="mt-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                            Permanently delete Worker ID <strong className="font-mono">{worker.worker_code}</strong> ({worker.full_name})? This removes their login permanently.
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={isDeletingWorkerId === worker.id}
                              onClick={() => setConfirmDeleteWorkerId(null)}
                              className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={isDeletingWorkerId === worker.id}
                              onClick={() => void handleDeleteWorker(worker)}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                            >
                              {isDeletingWorkerId === worker.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                              <span>Delete Permanently</span>
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {PERMISSION_META.filter((p) => worker.permissions[p.key]).map((p) => (
                          <span
                            key={p.key}
                            className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#111C18] text-slate-600 dark:text-[#9DB2A9] border border-slate-200/70 dark:border-[#24352F]"
                          >
                            {p.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
