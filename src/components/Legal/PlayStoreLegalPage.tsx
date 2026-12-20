import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Camera,
  Bell,
  Database,
  Fingerprint,
  Wifi,
  ShieldCheck,
  FileText,
  Trash2,
  Info,
  Mail,
  Phone,
  X,
  ExternalLink,
} from 'lucide-react';
import { Logo } from '../brand/Logo';
import { useTheme } from '../../context/ThemeContext';
import {
  LEGAL_DOCUMENTS,
  PERMISSION_DISCLOSURES,
  PLAY_STORE_APP_META,
  type LegalDocKey,
} from './playStoreLegalContent';

const DOC_TABS: Array<{ key: LegalDocKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'privacy', label: 'Privacy Policy', icon: ShieldCheck },
  { key: 'terms', label: 'Terms & Conditions', icon: FileText },
  { key: 'data-deletion', label: 'Data Deletion', icon: Trash2 },
  { key: 'about', label: 'About & Permissions', icon: Info },
];

const PERM_ICON_MAP = {
  camera: Camera,
  notifications: Bell,
  storage: Database,
  biometric: Fingerprint,
  network: Wifi,
} as const;

export const getLegalDocFromLocation = (): LegalDocKey | null => {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname.replace(/\/+$/, '').toLowerCase() || '/';
  const hash = window.location.hash.replace(/^#/, '').split('?')[0].replace(/\/+$/, '').toLowerCase();
  const target = path !== '/' && path !== '/index.html' ? path : hash;

  if (target === '/privacy' || target === '/privacy-policy') return 'privacy';
  if (target === '/terms' || target === '/terms-and-conditions') return 'terms';
  if (target === '/data-deletion' || target === '/delete-account' || target === '/account-deletion') {
    return 'data-deletion';
  }
  if (target === '/about' || target === '/permissions') return 'about';
  return null;
};

interface LegalDocumentContentProps {
  docKey: LegalDocKey;
  onSelectDoc: (next: LegalDocKey) => void;
  onOpenPermissionsManager?: () => void;
}

const LegalDocumentBody: React.FC<LegalDocumentContentProps> = ({
  docKey,
  onSelectDoc,
  onOpenPermissionsManager,
}) => {
  const spec = LEGAL_DOCUMENTS[docKey];

  return (
    <div className="space-y-6">
      {/* Tab Strip */}
      <div className="flex flex-wrap gap-2">
        {DOC_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = tab.key === docKey;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onSelectDoc(tab.key)}
              className={`min-h-[40px] px-3.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition cursor-pointer ${
                active
                  ? 'border-[var(--brand-primary)] text-[var(--primary-fg)]'
                  : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-[var(--brand-primary)]'
              }`}
              style={
                active
                  ? { backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }
                  : undefined
              }
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Document Header Card */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-5 md:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono uppercase tracking-widest text-[var(--fg-muted)]">
          <span>Last Updated: {PLAY_STORE_APP_META.lastUpdated}</span>
          <span>Package: {PLAY_STORE_APP_META.packageId}</span>
        </div>
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-[var(--fg)]">
          {spec.title}
        </h1>
        <p className="text-sm md:text-base text-[var(--fg-muted)] leading-relaxed">
          {spec.subtitle}
        </p>
      </div>

      {/* Sections */}
      <div className="space-y-4">
        {spec.sections.map((section) => (
          <section
            key={section.heading}
            className="rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 md:p-6 space-y-3"
          >
            <h2 className="text-base md:text-lg font-semibold text-[var(--fg)]">
              {section.heading}
            </h2>
            {section.body.map((paragraph, i) => (
              <p
                key={i}
                className="text-sm md:text-base text-[var(--fg-muted)] leading-relaxed"
              >
                {paragraph}
              </p>
            ))}
            {section.bullets && section.bullets.length > 0 && (
              <ul className="space-y-2 pt-1 pl-4 list-disc text-sm md:text-base text-[var(--fg-muted)] leading-relaxed">
                {section.bullets.map((bullet, idx) => (
                  <li key={idx}>{bullet}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      {/* Interactive Permission Cards when viewing About & Permissions */}
      {docKey === 'about' && (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-5 md:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base md:text-lg font-semibold text-[var(--fg)]">
                Device Permissions Breakdown
              </h2>
              <p className="text-xs sm:text-sm text-[var(--fg-muted)]">
                Transparent overview of Android &amp; browser permissions requested by Quiker.
              </p>
            </div>
            {onOpenPermissionsManager && (
              <button
                type="button"
                onClick={onOpenPermissionsManager}
                className="min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer transition hover:opacity-90"
                style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
              >
                Review &amp; Manage Permissions
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {PERMISSION_DISCLOSURES.map((perm) => {
              const Icon = PERM_ICON_MAP[perm.id];
              return (
                <div
                  key={perm.id}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--fg)]">
                      <Icon className="w-4 h-4 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                      <span>{perm.title}</span>
                    </div>
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border)] text-[var(--fg-muted)]">
                      {perm.requiredLabel}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--fg-muted)] leading-relaxed">
                    {perm.usage}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Actionable Account Deletion Button for Play Store Data Safety URL */}
      {docKey === 'data-deletion' && (
        <div
          className="rounded-2xl border border-[var(--border)] p-5 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          style={{ backgroundColor: 'rgb(var(--primary-rgb) / 0.08)' }}
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[var(--fg)]">
              Submit Official Account &amp; Data Deletion Email
            </h2>
            <p className="text-xs sm:text-sm text-[var(--fg-muted)]">
              Send from your registered Shop Owner email so our team can verify and wipe your store workspace.
            </p>
          </div>
          <a
            href={`mailto:${PLAY_STORE_APP_META.supportEmail}?subject=${encodeURIComponent('Account & Store Data Deletion Request — Quicker Store')}&body=${encodeURIComponent('Shop Owner Name:\nRegistered Email:\nStore Name:\nStore Code (e.g. QUICKER_MAIN):\nReason (Optional):\n\nPlease permanently delete my store account and associated data.')}`}
            className="min-h-[44px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0 transition hover:opacity-90"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
          >
            <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Email Deletion Request</span>
          </a>
        </div>
      )}

      {/* Contact Footer */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-[var(--fg-muted)]">
        <span>
          {PLAY_STORE_APP_META.developerName} &bull; v{PLAY_STORE_APP_META.versionName}
        </span>
        <div className="flex flex-wrap items-center gap-4">
          <a
            href={`mailto:${PLAY_STORE_APP_META.supportEmail}`}
            className="inline-flex items-center gap-1.5 font-semibold text-[var(--fg)] hover:text-[var(--brand-primary)]"
          >
            <Mail className="w-4 h-4" aria-hidden="true" />
            <span>{PLAY_STORE_APP_META.supportEmail}</span>
          </a>
          <a
            href={`https://wa.me/${PLAY_STORE_APP_META.supportPhone.replace(/\D/g, '')}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-semibold text-[var(--brand-primary)] hover:underline"
          >
            <Phone className="w-4 h-4" aria-hidden="true" />
            <span>{PLAY_STORE_APP_META.supportPhone}</span>
          </a>
        </div>
      </div>
    </div>
  );
};

interface PlayStoreLegalPageProps {
  initialDoc: LegalDocKey;
  onBackHome: () => void;
  onOpenPermissionsManager?: () => void;
}

export const PlayStoreLegalPage: React.FC<PlayStoreLegalPageProps> = ({
  initialDoc,
  onBackHome,
  onOpenPermissionsManager,
}) => {
  const { brandTheme } = useTheme();
  const [docKey, setDocKey] = useState<LegalDocKey>(initialDoc);

  useEffect(() => {
    setDocKey(initialDoc);
  }, [initialDoc]);

  const handleSelectDoc = (next: LegalDocKey) => {
    setDocKey(next);
    if (typeof window !== 'undefined') {
      const targetPath = LEGAL_DOCUMENTS[next].path;
      window.history.replaceState(null, '', targetPath);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div className="min-h-[100dvh] w-full overflow-y-auto bg-[var(--bg)] text-[var(--fg)] transition-colors">
      <header className="sticky top-0 z-30 h-16 w-full bg-[var(--surface-1)]/90 backdrop-blur-md border-b border-[var(--border)]">
        <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 h-full flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackHome}
            className="flex items-center gap-2.5 min-w-0 text-left rounded-lg py-1 hover:opacity-85 transition cursor-pointer"
          >
            <Logo variant="full" app="store" size={24} mono={brandTheme === 'mono'} />
            <span className="hidden sm:inline-block h-4 w-px bg-[var(--border)]" aria-hidden="true" />
            <span className="hidden sm:inline-block text-xs sm:text-sm font-semibold text-[var(--fg)] truncate">
              Inventory &amp; POS Billing
            </span>
          </button>

          <button
            type="button"
            onClick={onBackHome}
            className="min-h-[40px] px-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--brand-primary)] text-xs sm:text-sm font-semibold text-[var(--fg)] inline-flex items-center gap-2 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Back to App</span>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 sm:px-6 py-8 md:py-12">
        <LegalDocumentBody
          docKey={docKey}
          onSelectDoc={handleSelectDoc}
          onOpenPermissionsManager={onOpenPermissionsManager}
        />
      </main>
    </div>
  );
};

interface LegalDocModalProps {
  isOpen: boolean;
  docKey: LegalDocKey;
  onClose: () => void;
  onSelectDoc: (next: LegalDocKey) => void;
  onOpenPermissionsManager?: () => void;
}

export const LegalDocModal: React.FC<LegalDocModalProps> = ({
  isOpen,
  docKey,
  onClose,
  onSelectDoc,
  onOpenPermissionsManager,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const publicHref = LEGAL_DOCUMENTS[docKey].path;

  return createPortal(
    <div
      className="fixed inset-0 z-[9995] flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90dvh] rounded-2xl bg-[var(--bg)] border border-[var(--border)] shadow-2xl flex flex-col overflow-hidden text-[var(--fg)]">
        <div className="shrink-0 px-4 sm:px-6 py-3.5 bg-[var(--surface-1)] border-b border-[var(--border)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-5 h-5 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
            <h2 id="legal-modal-title" className="text-sm sm:text-base font-bold truncate">
              {LEGAL_DOCUMENTS[docKey].title} — {PLAY_STORE_APP_META.appName}
            </h2>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={publicHref}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[36px] px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-xs font-semibold text-[var(--fg-muted)] hover:text-[var(--fg)] inline-flex items-center gap-1"
              title="Open standalone URL"
            >
              <span className="hidden sm:inline">Public URL</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close legal dialog"
              className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)] transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
          <LegalDocumentBody
            docKey={docKey}
            onSelectDoc={onSelectDoc}
            onOpenPermissionsManager={() => {
              onClose();
              onOpenPermissionsManager?.();
            }}
          />
        </div>
      </div>
    </div>,
    document.body
  );
};
