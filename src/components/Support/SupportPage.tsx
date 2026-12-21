import React from 'react';
import { Headset, Store, ShieldCheck, Smartphone } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useActiveStoreProfile } from '../../services/storeProfileService';
import { getEffectiveUserAccess } from '../../lib/permissions';
import { SupportFormPanel } from '../Common/SupportSection';

interface SupportPageProps {
  onOpenAppDownload?: () => void;
}

export const SupportPage: React.FC<SupportPageProps> = ({ onOpenAppDownload }) => {
  const { user, role, workerProfile } = useAuth();
  const activeStore = useActiveStoreProfile();
  const userAccess = getEffectiveUserAccess(role, workerProfile);

  const defaultName =
    typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
      ? user.user_metadata.full_name.trim()
      : workerProfile?.username || (userAccess.isOwnerAccount ? 'Shop Owner' : 'Store Staff');

  return (
    <div className="max-w-5xl mx-auto p-3 sm:p-6 space-y-5 animate-view-enter">
      {/* Header Banner */}
      <div className="rounded-2xl bg-brand-surface border border-brand-border p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-brand-primary/15 text-brand-primary flex items-center justify-center shrink-0">
            <Headset className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-brand-fg tracking-tight">
              Counter &amp; Inventory Support
            </h1>
            <p className="text-xs sm:text-sm text-brand-muted mt-0.5">
              Submit a support ticket directly from your store workspace for POS, Stock, FEFO, or Worker ID assistance.
            </p>
          </div>
        </div>

        {onOpenAppDownload && (
          <button
            type="button"
            onClick={onOpenAppDownload}
            className="self-start sm:self-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-brand-border bg-brand-bg hover:border-brand-primary/60 text-xs font-bold text-brand-fg transition cursor-pointer shrink-0"
          >
            <Smartphone className="w-4 h-4 text-brand-primary" />
            <span>Play Store &amp; App</span>
          </button>
        )}
      </div>

      {/* Store Context Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="p-4 rounded-2xl bg-brand-surface border border-brand-border flex items-center gap-3">
          <Store className="w-5 h-5 text-brand-primary shrink-0" />
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-brand-muted">
              Active Workspace
            </div>
            <div className="text-sm font-extrabold text-brand-fg truncate">
              {activeStore.name} ({activeStore.code})
            </div>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-brand-surface border border-brand-border flex items-center gap-3">
          <ShieldCheck className="w-5 h-5 text-brand-primary shrink-0" />
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-brand-muted">
              Signed-in Account
            </div>
            <div className="text-sm font-extrabold text-brand-fg truncate">
              {defaultName} {workerProfile?.workerCode && workerProfile?.staffRole !== 'Owner' ? `(${workerProfile.workerCode})` : ''}
            </div>
          </div>
        </div>
      </div>

      {/* Full Support Form */}
      <div className="rounded-2xl bg-brand-surface border border-brand-border p-5 sm:p-6 shadow-xs">
        <SupportFormPanel
          contextMode="inventory"
          defaultName={defaultName}
          defaultStoreName={activeStore.name || ''}
          defaultEmail={user?.email || ''}
        />
      </div>
    </div>
  );
};
