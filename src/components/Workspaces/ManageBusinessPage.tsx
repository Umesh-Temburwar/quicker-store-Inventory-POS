import React from 'react';
import { Building2, ArrowLeft, Settings, MapPin, FileText, Image, Receipt, Globe, CreditCard, Shield, Archive, AlertTriangle } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useWorkspace } from '../../context/WorkspaceContext';

export const ManageBusinessPage: React.FC = () => {
  const { setActiveView } = useStore();
  const { activeWorkspace } = useWorkspace();

  if (!activeWorkspace) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center">
        <p className="text-[var(--fg-muted)]">No active business selected</p>
      </div>
    );
  }

  const sections = [
    { id: 'general', title: 'General Information', icon: Building2, description: 'Business name, logo, description' },
    { id: 'contact', title: 'Owner & Contact', icon: Settings, description: 'Owner details, contact information' },
    { id: 'location', title: 'Address & Location', icon: MapPin, description: 'Complete business address' },
    { id: 'categories', title: 'Business Type & Categories', icon: FileText, description: 'Business type, product categories' },
    { id: 'branding', title: 'Business Branding', icon: Image, description: 'Logo, invoice header, receipt design' },
    { id: 'billing', title: 'Tax & Billing Settings', icon: Receipt, description: 'GST, invoice configuration' },
    { id: 'regional', title: 'Regional Settings', icon: Globe, description: 'Language, currency, timezone' },
    { id: 'subscription', title: 'Subscription & Usage', icon: CreditCard, description: 'Current plan, features, limits' },
    { id: 'security', title: 'Security & Permissions', icon: Shield, description: 'Members, roles, permissions' },
    { id: 'data', title: 'Workspace Data', icon: Archive, description: 'Export, backup, archive' },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-[var(--surface-1)]/95 backdrop-blur-md border-b border-[var(--border)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <button
                onClick={() => setActiveView('dashboard')}
                className="p-2 rounded-lg hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div>
                <h1 className="text-2xl font-bold">Manage Business</h1>
                <p className="text-sm text-[var(--fg-muted)] mt-0.5">{activeWorkspace.name}</p>
              </div>
            </div>
            <button
              onClick={() => setActiveView('settings')}
              className="px-4 py-2 rounded-lg border border-[var(--border)] text-sm font-medium hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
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
              <img src={activeWorkspace.logo_url} alt={activeWorkspace.name} className="w-16 h-16 rounded-xl object-cover" />
            ) : (
              <div className="w-16 h-16 rounded-xl bg-[var(--surface-2)] flex items-center justify-center">
                <Building2 className="w-8 h-8 text-[var(--brand-primary)]" />
              </div>
            )}
            <div className="flex-1">
              <h2 className="text-xl font-bold">{activeWorkspace.name}</h2>
              <p className="text-sm text-[var(--fg-muted)] mt-1">Code: {activeWorkspace.code}</p>
              {activeWorkspace.city && activeWorkspace.state && (
                <p className="text-sm text-[var(--fg-muted)] mt-1">
                  {activeWorkspace.city}, {activeWorkspace.state}
                </p>
              )}
            </div>
            <div className="text-right">
              <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                Active
              </span>
            </div>
          </div>
        </div>

        {/* Settings Sections Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
          {sections.map((section) => (
            <button
              key={section.id}
              onClick={() => {
                // TODO: Navigate to specific section
                console.log('Navigate to:', section.id);
              }}
              className="p-5 rounded-xl bg-[var(--surface-1)] border border-[var(--border)] hover:border-[var(--brand-primary)] cursor-pointer transition-all text-left group"
            >
              <div className="flex items-start gap-4">
                <div className="p-3 rounded-lg bg-[var(--surface-2)] group-hover:bg-[var(--brand-primary)]/10 transition-colors">
                  <section.icon className="w-5 h-5 text-[var(--brand-primary)]" />
                </div>
                <div className="flex-1">
                  <h3 className="font-semibold text-[var(--fg)] mb-1">{section.title}</h3>
                  <p className="text-sm text-[var(--fg-muted)]">{section.description}</p>
                </div>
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
            <button className="px-4 py-2.5 rounded-lg border-2 border-rose-300 dark:border-rose-700 text-sm font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/30 cursor-pointer transition-colors">
              Archive Workspace
            </button>
            <button className="px-4 py-2.5 rounded-lg border-2 border-rose-500 dark:border-rose-600 bg-rose-500 text-sm font-semibold text-white hover:bg-rose-600 cursor-pointer transition-colors">
              Delete Workspace
            </button>
          </div>
        </div>

        {/* Coming Soon Notice */}
        <div className="mt-6 p-4 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800">
          <p className="text-sm text-amber-800 dark:text-amber-200 text-center">
            🚧 <strong>Under Development:</strong> Full business management interface coming soon. Currently redirects to Settings page.
          </p>
        </div>
      </div>
    </div>
  );
};