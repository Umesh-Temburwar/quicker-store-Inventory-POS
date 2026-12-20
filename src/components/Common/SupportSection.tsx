import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Headset,
  Send,
  CheckCircle2,
  MessageCircle,
  Mail,
  Phone,
  Clock,
  X,
  AlertTriangle,
  Ticket,
} from 'lucide-react';

const SUPPORT_TICKETS_STORAGE_KEY = 'quiker_support_tickets';
const SUPPORT_EMAIL = 'yogeshwaridairy9896@gmail.com';
const SUPPORT_WHATSAPP_NUMBER = '918856087984';

export type SupportCategory =
  | 'POS Billing & Receipts'
  | 'Inventory & Barcode'
  | 'FEFO & Expiry Alerts'
  | 'Online Orders & Rider'
  | 'Worker ID & Master PIN'
  | 'App Download & Updates'
  | 'Other';

export interface SupportTicket {
  id: string;
  name: string;
  storeName: string;
  email: string;
  phone: string;
  category: SupportCategory;
  priority: 'Normal' | 'Urgent';
  subject: string;
  message: string;
  createdAt: string;
  contextMode: 'pre-login' | 'inventory';
}

const SUPPORT_CATEGORIES: readonly SupportCategory[] = [
  'POS Billing & Receipts',
  'Inventory & Barcode',
  'FEFO & Expiry Alerts',
  'Online Orders & Rider',
  'Worker ID & Master PIN',
  'App Download & Updates',
  'Other',
];

const loadSavedTickets = (): SupportTicket[] => {
  try {
    const raw = localStorage.getItem(SUPPORT_TICKETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const saveTickets = (tickets: SupportTicket[]) => {
  try {
    localStorage.setItem(SUPPORT_TICKETS_STORAGE_KEY, JSON.stringify(tickets.slice(0, 15)));
  } catch {
    // ignore quota errors
  }
};

const buildWhatsAppSupportUrl = (t: SupportTicket): string => {
  const lines = [
    `Support Request (${t.id})`,
    `Priority: ${t.priority}`,
    `Category: ${t.category}`,
    `Name: ${t.name}`,
    ...(t.storeName ? [`Store: ${t.storeName}`] : []),
    ...(t.email ? [`Email: ${t.email}`] : []),
    ...(t.phone ? [`Phone: ${t.phone}`] : []),
    `Subject: ${t.subject}`,
    `Message: ${t.message}`,
  ];
  return `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join('\n'))}`;
};

const buildEmailSupportUrl = (t: SupportTicket): string => {
  const body = [
    `Ticket ID: ${t.id}`,
    `Priority: ${t.priority}`,
    `Category: ${t.category}`,
    `Name: ${t.name}`,
    `Store: ${t.storeName || 'N/A'}`,
    `Email: ${t.email || 'N/A'}`,
    `Phone: ${t.phone || 'N/A'}`,
    ``,
    t.message,
  ].join('\n');
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`[${t.id}] ${t.subject}`)}&body=${encodeURIComponent(body)}`;
};

interface SupportFormPanelProps {
  contextMode: 'pre-login' | 'inventory';
  defaultName?: string;
  defaultStoreName?: string;
  defaultEmail?: string;
  compact?: boolean;
}

export const SupportFormPanel: React.FC<SupportFormPanelProps> = ({
  contextMode,
  defaultName = '',
  defaultStoreName = '',
  defaultEmail = '',
  compact = false,
}) => {
  const [name, setName] = useState(defaultName);
  const [storeName, setStoreName] = useState(defaultStoreName);
  const [email, setEmail] = useState(defaultEmail);
  const [phone, setPhone] = useState('');
  const [category, setCategory] = useState<SupportCategory>('POS Billing & Receipts');
  const [priority, setPriority] = useState<'Normal' | 'Urgent'>('Normal');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedTicket, setSubmittedTicket] = useState<SupportTicket | null>(null);
  const [tickets, setTickets] = useState<SupportTicket[]>(() => loadSavedTickets());

  const resolvedName = name || defaultName;
  const resolvedStoreName = storeName || defaultStoreName;
  const resolvedEmail = email || defaultEmail;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!resolvedName.trim()) {
      setErrorMsg('Please enter your name.');
      return;
    }
    if (!subject.trim()) {
      setErrorMsg('Please enter a short issue subject.');
      return;
    }
    if (message.trim().length < 8) {
      setErrorMsg('Please describe your issue (at least 8 characters).');
      return;
    }

    const ticket: SupportTicket = {
      id: `SUP-${Math.floor(100000 + Math.random() * 900000)}`,
      name: resolvedName.trim(),
      storeName: resolvedStoreName.trim(),
      email: resolvedEmail.trim(),
      phone: phone.trim(),
      category,
      priority,
      subject: subject.trim(),
      message: message.trim(),
      createdAt: new Date().toISOString(),
      contextMode,
    };

    const next = [ticket, ...tickets];
    setTickets(next);
    saveTickets(next);
    setSubmittedTicket(ticket);
    setSubject('');
    setMessage('');
  };

  return (
    <div className="space-y-5">
      {submittedTicket && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-800/70 space-y-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-extrabold text-emerald-900 dark:text-emerald-200">
                Support Ticket Saved ({submittedTicket.id})
              </div>
              <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-0.5">
                Your support request has been logged. Send it directly on WhatsApp or Email for instant response:
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <a
              href={buildWhatsAppSupportUrl(submittedTicket)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Send on WhatsApp</span>
            </a>
            <a
              href={buildEmailSupportUrl(submittedTicket)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-brand-border bg-brand-surface text-brand-fg hover:border-brand-primary/60 text-xs font-bold transition"
            >
              <Mail className="w-3.5 h-3.5 text-brand-primary" />
              <span>Open in Email</span>
            </a>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 flex items-center gap-2 text-xs font-semibold text-rose-800 dark:text-rose-200">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'md:grid-cols-2'} gap-3`}>
          <div>
            <label className="block text-xs font-bold text-brand-fg mb-1">
              Your Name *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Umesh Temburwar"
              className="w-full h-10 px-3 rounded-xl bg-brand-bg border border-brand-border text-sm text-brand-fg placeholder:text-brand-muted focus:outline-none focus:border-brand-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-brand-fg mb-1">
              Shop / Store Name
            </label>
            <input
              type="text"
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              placeholder="e.g. Shree Dairy & Supermart"
              className="w-full h-10 px-3 rounded-xl bg-brand-bg border border-brand-border text-sm text-brand-fg placeholder:text-brand-muted focus:outline-none focus:border-brand-primary"
            />
          </div>
        </div>

        <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'md:grid-cols-2'} gap-3`}>
          <div>
            <label className="block text-xs font-bold text-brand-fg mb-1">
              Email Address
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@shop.com"
              className="w-full h-10 px-3 rounded-xl bg-brand-bg border border-brand-border text-sm text-brand-fg placeholder:text-brand-muted focus:outline-none focus:border-brand-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-brand-fg mb-1">
              Phone / WhatsApp Number
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98XXXXXXXX"
              className="w-full h-10 px-3 rounded-xl bg-brand-bg border border-brand-border text-sm text-brand-fg placeholder:text-brand-muted focus:outline-none focus:border-brand-primary"
            />
          </div>
        </div>

        <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'md:grid-cols-2'} gap-3`}>
          <div>
            <label className="block text-xs font-bold text-brand-fg mb-1">
              Issue Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as SupportCategory)}
              className="w-full h-10 px-3 rounded-xl bg-brand-bg border border-brand-border text-sm text-brand-fg focus:outline-none focus:border-brand-primary"
            >
              {SUPPORT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-brand-fg mb-1">
              Priority
            </label>
            <div className="grid grid-cols-2 gap-2 h-10">
              {(['Normal', 'Urgent'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setPriority(lvl)}
                  className={`rounded-xl text-xs font-bold border transition cursor-pointer ${
                    priority === lvl
                      ? lvl === 'Urgent'
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-brand-primary text-brand-on-primary border-brand-primary'
                      : 'bg-brand-bg text-brand-muted border-brand-border hover:text-brand-fg'
                  }`}
                >
                  {lvl === 'Urgent' ? 'Urgent (Counter)' : 'Normal'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-brand-fg mb-1">
            Subject *
          </label>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Brief summary of your question or issue"
            className="w-full h-10 px-3 rounded-xl bg-brand-bg border border-brand-border text-sm text-brand-fg placeholder:text-brand-muted focus:outline-none focus:border-brand-primary"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-brand-fg mb-1">
            Describe Your Issue *
          </label>
          <textarea
            rows={compact ? 3 : 4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Share steps, barcode/product name, or login details if needed..."
            className="w-full p-3 rounded-xl bg-brand-bg border border-brand-border text-sm text-brand-fg placeholder:text-brand-muted focus:outline-none focus:border-brand-primary resize-y"
          />
        </div>

        <button
          type="submit"
          className="w-full h-11 px-5 rounded-xl font-bold text-sm inline-flex items-center justify-center gap-2 transition-opacity hover:opacity-95 shadow-xs cursor-pointer"
          style={{
            backgroundColor: 'var(--brand-btn-bg)',
            color: 'var(--brand-btn-fg)',
          }}
        >
          <Send className="w-4 h-4" />
          <span>Submit Support Request</span>
        </button>
      </form>

      {/* Quick Direct Channels */}
      <div className="pt-3 border-t border-brand-border flex flex-wrap items-center justify-between gap-3 text-xs text-brand-muted">
        <span className="inline-flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-brand-primary" />
          <span>Counter Helpdesk: 8:00 AM – 10:00 PM IST</span>
        </span>
        <div className="flex items-center gap-3">
          <a
            href={`https://wa.me/${SUPPORT_WHATSAPP_NUMBER}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-bold text-brand-fg hover:underline"
          >
            <Phone className="w-3.5 h-3.5 text-brand-primary" />
            <span>WhatsApp Support</span>
          </a>
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="inline-flex items-center gap-1 font-bold text-brand-fg hover:underline"
          >
            <Mail className="w-3.5 h-3.5 text-brand-primary" />
            <span>Email</span>
          </a>
        </div>
      </div>

      {/* Recent Logged Tickets */}
      {tickets.length > 0 && (
        <div className="pt-3 border-t border-brand-border space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-brand-muted">
            <Ticket className="w-3.5 h-3.5 text-brand-primary" />
            <span>Recent Support Requests ({tickets.length})</span>
          </div>
          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
            {tickets.slice(0, 4).map((t) => (
              <div
                key={t.id}
                className="p-3 rounded-xl bg-brand-bg border border-brand-border flex items-start justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-brand-primary">{t.id}</span>
                    <span className="font-bold text-brand-fg truncate">{t.subject}</span>
                  </div>
                  <div className="text-[11px] text-brand-muted mt-0.5">
                    {t.category} &bull; {new Date(t.createdAt).toLocaleString()}
                  </div>
                </div>
                <a
                  href={buildWhatsAppSupportUrl(t)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] hover:bg-emerald-600/25 transition"
                >
                  WhatsApp
                </a>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

interface SupportModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultName?: string;
  defaultStoreName?: string;
  defaultEmail?: string;
}

export const SupportModal: React.FC<SupportModalProps> = ({
  isOpen,
  onClose,
  defaultName,
  defaultStoreName,
  defaultEmail,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Help and Support Form"
      className="fixed inset-0 z-[120] bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl my-auto rounded-3xl bg-brand-surface border border-brand-border shadow-soft overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-5 py-4 border-b border-brand-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-brand-primary/15 text-brand-primary flex items-center justify-center">
              <Headset className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-brand-fg leading-tight">
                Help &amp; Support
              </h2>
              <p className="text-[11px] text-brand-muted">
                Get quick assistance for Store Setup, Login, POS &amp; Inventory
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close support dialog"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-brand-muted hover:text-brand-fg hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto">
          <SupportFormPanel
            contextMode="pre-login"
            defaultName={defaultName}
            defaultStoreName={defaultStoreName}
            defaultEmail={defaultEmail}
            compact
          />
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};
