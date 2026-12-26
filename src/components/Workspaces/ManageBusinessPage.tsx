import React from 'react';
import {
  Building2,
  ArrowLeft,
  ArrowRight,
  Settings,
  MapPin,
  FileText,
  Image,
  Receipt,
  Globe,
  CreditCard,
  Shield,
  Archive,
  AlertTriangle,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useSettingsAccess } from '../Settings/hooks/useSettingsAccess';

type ManageBusinessTarget =
  | { kind: 'settings-anchor'; anchor: string }
  | { kind: 'view'; view: 'billing' | 'manage-workspace' | 'settings' };

interface BusinessSectionCard {
  id: string;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  target: ManageBusinessTarget;
}

const BUSINESS_SECTION_CARDS: readonly BusinessSectionCard[] = [
  {
    id: 'general',
    title: 'General Information',
    description: 'Shop & business name, tagline, logo',
    icon: Building2,
    target: { kind: 'settings-anchor', anchor: 'settings-shop-profile' },
  },
  {
    id: 'contact',
    title: 'Owner & Account Contact',
    description: 'Account photo, identity & login details',
    icon: Settings,
    target: { kind: 'settings-anchor', anchor: 'settings-profile' },
  },
  {
    id: 'location',
    title: 'Address & Location',
    description: 'Street address, city, state & PIN code',
    icon: MapPin,
    target: { kind: 'settings-anchor', anchor: 'settings-shop-profile' },
  },
  {
    id: 'categories',
    title: 'Business Type & Categories',
    description: 'Business type, product categories & modules',
    icon: FileText,
    target: { kind: 'settings-anchor', anchor: 'settings-business-workspace' },
  },
  {
    id: 'branding',
    title: 'Business Branding',
    description: 'Logo, UPI ID, receipt header & footer',
    icon: Image,
    target: { kind: 'settings-anchor', anchor: 'settings-shop-profile' },
  },
  {
    id: 'billing',
    title: 'Tax & Billing Settings',
    description: 'GST, invoice prefix, numbering & sample preview',
    icon: Receipt,
    target: { kind: 'settings-anchor', anchor: 'settings-tax-invoice' },
  },
  {
    id: 'regional',
    title: 'Appearance & Language',
    description: 'Themes & regional language roadmap',
    icon: Globe,
    target: { kind: 'settings-anchor', anchor: 'settings-preferences' },
  },
  {
    id: 'subscription',
    title: 'Subscription & Usage',
    description: 'Current plan, features & limits',
    icon: CreditCard,
    target: { kind: 'view', view: 'billing' },
  },
  {
    id: 'security',
    title: 'Security & Permissions',
    description: 'Workers, invites & audit stream (device lock in Profile)',
    icon: Shield,
    target: { kind: 'settings-anchor', anchor: 'settings-security' },
  },
  {
    id: 'data',
    title: 'Workspace Data',
    description: 'Overview, export config, archive & delete',
    icon: Archive,
    target: { kind: 'view', view: 'manage-workspace' },
  },
];

export const ManageBusinessPage: React.FC = () => {
  const { setActiveView } = useStore();
  const { activeWorkspace } = useWorkspace();
  const { isOwner } = useSettingsAccess();

  const navigateToTarget = (target: ManageBusinessTarget) => {
    if (target.kind === 'view') {
      setActiveView(target.view);
      return;
    }
    if (typeof window !== 'undefined') {
      try {
        window.history.pushState(null, '', `#${target.anchor}`);
      } catch {
        // ignore restricted webview history errors
      }
    }
    setActiveView('settings');
  };

  if (!isOwner) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)] flex items-center justify-center p-6">
        <div className="max-w-sm text-center space-y-3">
          <Shield className="w-10 h-10 mx-auto text-amber-500" />
          <h1 className="text-lg font-bold">Owner Access Required</h1>
          <p className="text-sm text-[var(--fg-muted)]">
            Only the Shop Owner can manage business settings.
          </p>
          <button
            type="button"
            onClick={() => setActiveView('settings')}
            className="px-4 py-2 rounded-lg border border-[var(--border)] text-sm font-semibold hover:bg-[var(--surface-2)] cursor-pointer"
          >
            Back to Settings
          </button>
        </div>
      </div>
    );
  }

  if (!activeWorkspace) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center">
        <p className="text-[var(--fg-muted)]">No active business selected</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-[var(--surface-1)]/95 backdrop-blur-md border-b border-[var(--border)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-4 min-w-0">
              <button
                type="button"
                onClick={() => setActiveView('dashboard')}
                aria-label="Back to dashboard"
                className="p-2 rounded-lg hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-2xl font-bold truncate">Manage Business</h1>
                <p className="text-sm text-[var(--fg-muted)] mt-0.5 truncate">{activeWorkspace.name}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigateToTarget({ kind: 'settings-anchor', anchor: 'group-account' })}
              className="px-4 py-2 rounded-lg border border-[var(--border)] text-sm font-medium hover:bg-[var(--surface-2)] cursor-pointer transition-colors shrink-0"
            >
              <Settings className="w-4 h-4 inline mr-2" />
              All Settings
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        {/* Business Info Card */}
        <div className="mb-8 p-6 rounded-2xl bg-[var(--surface-1)] border border-[var(--border)]">
          <div className="flex items-start gap-4">
            {activeWorkspace.logo_url ? (
              <img
                src={activeWorkspace.logo_url}
                alt={activeWorkspace.name}
                className="w-16 h-16 rounded-xl object-cover"
              />
            ) : (
              <div className="w-16 h-16 rounded-xl bg-[var(--surface-2)] flex items-center justify-center">
                <Building2 className="w-8 h-8 text-[var(--brand-primary)]" />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <h2 className="text-xl font-bold truncate">{activeWorkspace.name}</h2>
              <p className="text-sm text-[var(--fg-muted)] mt-1">Code: {activeWorkspace.code}</p>
              {activeWorkspace.city && activeWorkspace.state && (
                <p className="text-sm text-[var(--fg-muted)] mt-1">
                  {activeWorkspace.city}, {activeWorkspace.state}
                </p>
              )}
            </div>
            <div className="text-right shrink-0">
              <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                Active
              </span>
            </div>
          </div>
        </div>

        {/* Direct Deep-Link Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
          {BUSINESS_SECTION_CARDS.map((section) => (
            <button
              key={section.id}
              type="button"
              onClick={() => navigateToTarget(section.target)}
              className="p-5 rounded-xl bg-[var(--surface-1)] border border-[var(--border)] hover:border-[var(--brand-primary)] cursor-pointer transition-all text-left group focus:outline-none focus:ring-2"
              style={{ ['--tw-ring-color' as string]: 'rgb(var(--primary-rgb) / 0.35)' }}
            >
              <div className="flex items-start gap-4">
                <div className="p-3 rounded-lg bg-[var(--surface-2)] group-hover:bg-[var(--brand-primary)]/10 transition-colors shrink-0">
                  <section.icon className="w-5 h-5 text-[var(--brand-primary)]" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-semibold text-[var(--fg)] mb-1">{section.title}</h3>
                  <p className="text-sm text-[var(--fg-muted)]">{section.description}</p>
                </div>
                <ArrowRight className="w-4 h-4 text-[var(--fg-muted)] shrink-0 mt-1 opacity-60 group-hover:opacity-100 transition-opacity" />
              </div>
            </button>
          ))}
        </div>

        {/* Danger Zone */}
        <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/20 border-2 border-rose-300 dark:border-rose-800">
          <div className="flex items-start gap-3 mb-4">
            <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-rose-900 dark:text-rose-100 mb-1">Danger Zone</h3>
              <p className="text-sm text-rose-800 dark:text-rose-200">
                Irreversible actions that affect your entire business workspace.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
            <button
              type="button"
              onClick={() => navigateToTarget({ kind: 'view', view: 'manage-workspace' })}
              className="px-4 py-2.5 rounded-lg border-2 border-rose-300 dark:border-rose-700 text-sm font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/30 cursor-pointer transition-colors"
            >
              Archive Workspace
            </button>
            <button
              type="button"
              onClick={() => navigateToTarget({ kind: 'view', view: 'manage-workspace' })}
              className="px-4 py-2.5 rounded-lg border-2 border-rose-500 dark:border-rose-600 bg-rose-500 text-sm font-semibold text-white hover:bg-rose-600 cursor-pointer transition-colors"
            >
              Delete Workspace
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
