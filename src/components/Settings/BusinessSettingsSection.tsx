import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowRight,
  Building2,
  CheckCircle2,
  Copy,
  GitBranch,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Settings,
  UserPlus,
} from 'lucide-react';
import { SettingSection } from './SettingsPrimitives';
import { JoinWorkspaceCard } from './parts/JoinWorkspaceCard';
import { SettingsScopeBadge } from './components/SettingsScopeBadge';
import { useStore } from '../../context/StoreContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  BUSINESS_MODULES,
  BUSINESS_TYPES,
  INVENTORY_MODULES,
  getBusinessTypeByCode,
} from '../../config/businessCatalog';
import {
  addBusinessCategory,
  archiveBusinessCategory,
  changeBusinessType,
  createBusinessInvitation,
  previewBusinessTypeChange,
  updateBusinessSettings,
} from '../../services/workspaceService';

export const BusinessSettingsSection: React.FC = () => {
  const { setActiveView } = useStore();
  const { activeWorkspace, workspaces, refreshWorkspaces, openWorkspacesPage, openOnboardingWizard } =
    useWorkspace();

  const [nextTypeCode, setNextTypeCode] = useState(activeWorkspace?.business_type_code || 'dairy_shop');
  const [customTypeName, setCustomTypeName] = useState(activeWorkspace?.custom_business_type || '');
  const [showTypePreview, setShowTypePreview] = useState(false);

  const [newCatName, setNewCatName] = useState('');

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'Manager' | 'Cashier' | 'inventory_staff'>('Cashier');
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);

  const [invModules, setInvModules] = useState<Record<string, boolean>>(
    () => activeWorkspace?.settings?.inventory_modules || {}
  );
  const [bizModules, setBizModules] = useState<Record<string, boolean>>(
    () => activeWorkspace?.settings?.business_modules || {}
  );

  const [status, setStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const typePreview = useMemo(() => {
    if (!activeWorkspace) return null;
    return previewBusinessTypeChange(activeWorkspace.business_type_code, nextTypeCode);
  }, [activeWorkspace, nextTypeCode]);

  if (!activeWorkspace) return null;

  const currentTypeLabel =
    activeWorkspace.business_type_code === 'custom'
      ? activeWorkspace.custom_business_type || 'Custom Business'
      : getBusinessTypeByCode(activeWorkspace.business_type_code)?.name ||
        activeWorkspace.business_type_code;

  const jumpToSettingsAnchor = (anchorId: string) => {
    if (typeof window === 'undefined') return;
    try {
      window.history.pushState(null, '', `#${anchorId}`);
    } catch {
      // ignore restricted webview history errors
    }
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };

  const handleConfirmTypeChange = async () => {
    setBusy(true);
    setStatus(null);
    const res = await changeBusinessType(
      activeWorkspace.store_id,
      nextTypeCode,
      nextTypeCode === 'custom' ? customTypeName : undefined
    );
    setBusy(false);
    setShowTypePreview(false);
    if (!res.success) {
      setStatus({ type: 'error', message: res.error || 'Could not change business type.' });
      return;
    }
    await refreshWorkspaces(true);
    setStatus({
      type: 'success',
      message: 'Business type updated. All products, stock, batches, invoices, customers, and suppliers were preserved.',
    });
  };

  const handleSaveModules = async () => {
    setBusy(true);
    setStatus(null);
    const res = await updateBusinessSettings(activeWorkspace.store_id, {
      inventoryModules: invModules,
      businessModules: bizModules,
    });
    setBusy(false);
    if (!res.success) {
      setStatus({ type: 'error', message: res.error || 'Could not save modules.' });
      return;
    }
    await refreshWorkspaces(true);
    setStatus({ type: 'success', message: 'Module configuration saved.' });
  };

  const handleAddCategory = async () => {
    const clean = newCatName.trim();
    if (clean.length < 2) return;
    setBusy(true);
    setStatus(null);
    const key = `custom_${clean.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40)}`;
    const res = await addBusinessCategory(activeWorkspace.store_id, {
      key,
      name: clean,
      isCustom: true,
    });
    setBusy(false);
    if (!res.success) {
      setStatus({ type: 'error', message: res.error || 'Could not add category.' });
      return;
    }
    setNewCatName('');
    await refreshWorkspaces(true);
    setStatus({ type: 'success', message: `Added category "${clean}".` });
  };

  const handleArchiveCategory = async (categoryId: string, name: string) => {
    setBusy(true);
    setStatus(null);
    const res = await archiveBusinessCategory(activeWorkspace.store_id, categoryId, true);
    setBusy(false);
    if (!res.success) {
      setStatus({ type: 'error', message: res.error || 'Could not archive category.' });
      return;
    }
    await refreshWorkspaces(true);
    setStatus({ type: 'success', message: `Archived category "${name}". Existing products remain untouched.` });
  };

  const handleCreateInvite = async () => {
    if (!inviteEmail.includes('@')) {
      setStatus({ type: 'error', message: 'Enter a valid email address for the staff invitation.' });
      return;
    }
    setBusy(true);
    setStatus(null);
    setGeneratedToken(null);
    const res = await createBusinessInvitation({
      storeId: activeWorkspace.store_id,
      email: inviteEmail.trim(),
      role: inviteRole,
    });
    setBusy(false);
    if (!res.success || !res.inviteToken) {
      setStatus({ type: 'error', message: res.error || 'Could not create invitation token.' });
      return;
    }
    setGeneratedToken(res.inviteToken);
    setInviteEmail('');
    setStatus({ type: 'success', message: 'One-time invitation token generated. Share it securely with the invitee.' });
  };

  return (
    <SettingSection
      anchorId="settings-business-workspace"
      indexLabel="Business & Workspace"
      title="Business & Workspace"
    >
      <div className="p-4 space-y-5">
        <div className="flex items-center justify-between gap-2 pb-1">
          <p className="text-xs text-slate-500 dark:text-[#8FA69C]">
            Workspaces, branches, categories, modules &amp; team invitations
          </p>
          <SettingsScopeBadge scope="whole_store" />
        </div>
        {status && (
          <div
            role="status"
            className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
              status.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
            }`}
          >
            {status.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{status.message}</span>
          </div>
        )}

        {/* Manage Business / Manage Branches / Manage Workspace (available even for 1-business owners) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => setActiveView('manage-business')}
            className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#0B1210] hover:border-emerald-500 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 text-left transition cursor-pointer"
          >
            <div className="w-9 h-9 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Settings className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">Manage Business</p>
              <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] truncate">Profile, tax &amp; branding</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('manage-branches')}
            className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#0B1210] hover:border-emerald-500 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 text-left transition cursor-pointer"
          >
            <div className="w-9 h-9 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">Manage Branches</p>
              <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] truncate">
                {activeWorkspace.branches.length} branch{activeWorkspace.branches.length === 1 ? '' : 'es'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('manage-workspace')}
            className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#0B1210] hover:border-rose-400 hover:bg-rose-50/40 dark:hover:bg-rose-950/20 text-left transition cursor-pointer"
          >
            <div className="w-9 h-9 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <MoreHorizontal className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">Manage</p>
              <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] truncate">Export, archive &amp; delete</p>
            </div>
          </button>
        </div>

        {/* Quick Multi-Business Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-[#24352F]">
          <div className="text-xs text-slate-600 dark:text-[#A7C0B5]">
            Active: <strong className="text-slate-900 dark:text-white">{activeWorkspace.name}</strong>{' '}
            <span className="font-mono">({activeWorkspace.code})</span> • {currentTypeLabel} • {workspaces.length} business{workspaces.length === 1 ? '' : 'es'}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={openWorkspacesPage}
              className="h-8 px-3 rounded-lg border border-slate-300 dark:border-[#24352F] text-xs font-semibold hover:border-emerald-500 cursor-pointer"
            >
              Your Businesses
            </button>
            <button
              type="button"
              onClick={() => openOnboardingWizard(false)}
              className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Business
            </button>
          </div>
        </div>

        {/* Canonical Business Name Pointer (edited in Shop Profile to prevent duplicate inputs) */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-50/70 dark:bg-[#0B1210] border border-slate-200 dark:border-[#24352F]">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#8FA69C]">
              Business / Shop Name
            </p>
            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
              {activeWorkspace.name}
            </p>
          </div>
          <button
            type="button"
            onClick={() => jumpToSettingsAnchor('settings-shop-profile')}
            className="h-8 px-3 rounded-lg border border-slate-300 dark:border-[#24352F] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-500 inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <span>Edit in Shop Profile</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Change Primary Business Type (Non-Destructive) */}
        <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-[#24352F]">
          <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" />
            Change Primary Business Type
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              value={nextTypeCode}
              onChange={(e) => {
                setNextTypeCode(e.target.value);
                setShowTypePreview(true);
              }}
              className="flex-1 h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#0B1210] border border-slate-300 dark:border-[#24352F] text-sm"
            >
              {BUSINESS_TYPES.map((bt) => (
                <option key={bt.code} value={bt.code}>
                  {bt.name} ({bt.groupLabel})
                </option>
              ))}
            </select>
            {nextTypeCode === 'custom' && (
              <input
                type="text"
                value={customTypeName}
                onChange={(e) => setCustomTypeName(e.target.value)}
                placeholder="Custom type name"
                className="h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#0B1210] border border-slate-300 dark:border-[#24352F] text-sm"
              />
            )}
            <button
              type="button"
              onClick={() => setShowTypePreview(true)}
              className="h-10 px-3.5 rounded-xl border border-slate-300 dark:border-[#24352F] text-xs font-bold cursor-pointer"
            >
              Preview Impact
            </button>
          </div>

          {showTypePreview && typePreview && nextTypeCode !== activeWorkspace.business_type_code && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-2 text-xs">
              <p className="font-bold text-amber-900 dark:text-amber-200">
                Preview: {typePreview.currentTypeLabel} &rarr; {typePreview.nextTypeLabel}
              </p>
              <p className="text-amber-800 dark:text-amber-300">
                Preserved automatically: {typePreview.preservedGuarantees.join(', ')}.
              </p>
              {typePreview.supportNote && (
                <p className="text-amber-800 dark:text-amber-300">
                  <strong>Note:</strong> {typePreview.supportNote}
                </p>
              )}
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmTypeChange()}
                  className="h-8 px-3 rounded-lg bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  Confirm Change (Non-Destructive)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNextTypeCode(activeWorkspace.business_type_code);
                    setShowTypePreview(false);
                  }}
                  className="h-8 px-3 rounded-lg border border-amber-400 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Product Categories */}
        <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-[#24352F]">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200">Product Categories</div>
          <div className="flex flex-wrap gap-1.5">
            {activeWorkspace.categories.map((cat) => (
              <span
                key={cat.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-xs font-medium"
              >
                {cat.name}
                <button
                  type="button"
                  title="Archive unused category"
                  onClick={() => void handleArchiveCategory(cat.id, cat.name)}
                  className="text-slate-400 hover:text-rose-500 cursor-pointer"
                >
                  <Archive className="w-3 h-3" />
                </button>
              </span>
            ))}
            {activeWorkspace.categories.length === 0 && (
              <span className="text-xs text-slate-500">All default store categories active. Add custom categories below.</span>
            )}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="Add custom category"
              className="flex-1 h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#0B1210] border border-slate-300 dark:border-[#24352F] text-xs"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleAddCategory()}
              className="h-9 px-3 rounded-xl border border-slate-300 dark:border-[#24352F] text-xs font-bold cursor-pointer"
            >
              Add Category
            </button>
          </div>
        </div>

        {/* Enable / Disable Modules */}
        <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-[#24352F]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Inventory &amp; Business Modules</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveModules()}
              className="h-8 px-3 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              Save Modules
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-48 overflow-y-auto pr-1">
            {[...INVENTORY_MODULES, ...BUSINESS_MODULES].map((mod) => {
              const isBiz = BUSINESS_MODULES.some((b) => b.key === mod.key);
              const bag = isBiz ? bizModules : invModules;
              const checked = mod.key in bag ? Boolean(bag[mod.key]) : Boolean(mod.defaultEnabled);
              return (
                <label
                  key={mod.key}
                  className="flex items-center gap-2 text-[11px] px-2 py-1.5 rounded-lg border border-slate-200 dark:border-[#24352F] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      if (isBiz) {
                        setBizModules((prev) => ({ ...prev, [mod.key]: !checked }));
                      } else {
                        setInvModules((prev) => ({ ...prev, [mod.key]: !checked }));
                      }
                    }}
                    className="accent-emerald-600"
                  />
                  <span className="truncate">{mod.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Branch Management (canonical full CRUD lives in Manage Branches) */}
        <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-[#24352F]">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <GitBranch className="w-3.5 h-3.5" />
              Branches ({activeWorkspace.branches.length})
            </div>
            <button
              type="button"
              onClick={() => setActiveView('manage-branches')}
              className="h-8 px-3 rounded-lg border border-slate-300 dark:border-[#24352F] hover:border-emerald-500 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Add / Manage Branches</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-1">
            {activeWorkspace.branches.map((b) => (
              <div key={b.id} className="text-xs flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B1210] border border-slate-200 dark:border-[#24352F]">
                <span className="font-semibold">
                  {b.name}
                  {b.is_default ? ' (Default)' : ''}
                </span>
                <span className="font-mono text-[10px] text-slate-500">{b.branch_code} • {b.branch_type}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Invite Member (Token-Only Authorized Flow) */}
        <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-[#24352F]">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <UserPlus className="w-3.5 h-3.5" />
            Generate Authorized Member Invitation Token
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="member@example.com"
              className="flex-1 h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#0B1210] border border-slate-300 dark:border-[#24352F] text-xs"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as 'Manager' | 'Cashier' | 'inventory_staff')}
              className="h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1210] border border-slate-300 dark:border-[#24352F] text-xs"
            >
              <option value="Manager">Manager</option>
              <option value="Cashier">Cashier</option>
              <option value="inventory_staff">Inventory Worker</option>
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreateInvite()}
              className="h-9 px-3 rounded-xl border border-slate-300 dark:border-[#24352F] text-xs font-bold cursor-pointer"
            >
              Generate Token
            </button>
          </div>
          {generatedToken && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800">
              <code className="flex-1 text-[11px] font-mono break-all text-emerald-900 dark:text-emerald-200">
                {generatedToken}
              </code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(generatedToken);
                }}
                className="p-1.5 rounded-lg bg-white dark:bg-[#131F1B] border border-emerald-300 text-emerald-700 cursor-pointer"
                title="Copy invitation token"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Join another active workspace using a one-time invitation token */}
        <JoinWorkspaceCard />
      </div>
    </SettingSection>
  );
};
