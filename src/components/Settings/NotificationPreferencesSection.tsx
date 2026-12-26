import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  CalendarClock,
  Mail,
  MessageCircle,
  PackageOpen,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { SettingRow, SettingSection, ToggleSwitch } from './SettingsPrimitives';
import { SettingsScopeBadge } from './components/SettingsScopeBadge';
import { QLoader } from '../brand/QLoader';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  fetchNotificationPreferences,
  saveNotificationPreferences,
  type NotificationPreferences,
} from '../../services/subscriptionService';
import type { SettingRowTone } from './SettingsPrimitives';

interface PrefRow {
  key: keyof NotificationPreferences;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: SettingRowTone;
}

const ALERT_ROWS: PrefRow[] = [
  {
    key: 'lowStockAlerts',
    title: 'Low stock alerts',
    subtitle: 'Warn me when a product drops below its reorder level',
    icon: PackageOpen,
    tone: 'amber',
  },
  {
    key: 'expiryAlerts',
    title: 'Expiry & FEFO alerts',
    subtitle: 'Alert me before batches expire so stock can be sold first',
    icon: CalendarClock,
    tone: 'rose',
  },
  {
    key: 'dailySalesSummary',
    title: 'Daily sales summary',
    subtitle: 'A once-a-day recap of sales, cash and UPI collections',
    icon: TrendingUp,
    tone: 'emerald',
  },
  {
    key: 'paymentReminders',
    title: 'Payment reminders',
    subtitle: 'Remind me about pending Udhaar and supplier payments',
    icon: Wallet,
    tone: 'teal',
  },
  {
    key: 'subscriptionRenewals',
    title: 'Subscription renewal reminders',
    subtitle: 'Notify me before my Quiker plan renews',
    icon: Sparkles,
    tone: 'emerald',
  },
];

const CHANNEL_ROWS: PrefRow[] = [
  { key: 'channelEmail', title: 'Email', subtitle: 'Send alerts to my registered email', icon: Mail, tone: 'emerald' },
  { key: 'channelWhatsapp', title: 'WhatsApp', subtitle: 'Send alerts on WhatsApp (when enabled)', icon: MessageCircle, tone: 'teal' },
];

/**
 * Settings → Notifications & Reminders (owner-only).
 *
 * Lets the Shop Owner choose which alerts/reminders Quiker sends for the store.
 * Preferences persist per store (Phase 94 RPC) with a local fallback.
 */
export const NotificationPreferencesSection: React.FC = () => {
  const { role, workerProfile, user } = useAuth();
  const isOwner = workerProfile ? workerProfile.isStoreOwner : role === 'Owner';

  const [prefs, setPrefs] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [isLoading, setIsLoading] = useState(false);
  const [savingKey, setSavingKey] = useState<keyof NotificationPreferences | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const identity = { storeId: workerProfile?.storeId ?? null, userId: user?.id ?? null };

  useEffect(() => {
    if (!isOwner) return;
    let cancelled = false;
    setIsLoading(true);
    void fetchNotificationPreferences(identity)
      .then((next) => {
        if (!cancelled) setPrefs(next);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load notification preferences.');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwner, workerProfile?.storeId, user?.id]);

  const toggle = useCallback(
    async (key: keyof NotificationPreferences) => {
      if (workerProfile && !workerProfile.isStoreOwner && role !== 'Owner') return;
      const nextValue = !prefs[key];
      setPrefs((prev) => ({ ...prev, [key]: nextValue }));
      setSavingKey(key);
      setError(null);
      try {
        const persisted = await saveNotificationPreferences(identity, { [key]: nextValue });
        setPrefs(persisted);
        setSavedAt(Date.now());
      } catch {
        setPrefs((prev) => ({ ...prev, [key]: !nextValue }));
        setError('Could not save that change. Please retry.');
      } finally {
        setSavingKey(null);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prefs, role, workerProfile?.isStoreOwner, workerProfile?.storeId, user?.id]
  );

  if (!isOwner) return null;

  const renderRow = (row: PrefRow) => (
    <SettingRow
      key={row.key}
      icon={<row.icon className="w-5 h-5" />}
      tone={row.tone}
      title={row.title}
      subtitle={row.subtitle}
      rightContent={
        savingKey === row.key ? (
          <QLoader variant="inline" size="xs" label="Saving" />
        ) : (
          <ToggleSwitch
            checked={prefs[row.key]}
            onChange={() => void toggle(row.key)}
            ariaLabel={row.title}
          />
        )
      }
    />
  );

  return (
    <SettingSection title="NOTIFICATIONS & REMINDERS">
      <div className="px-4 pt-3 flex items-center justify-between gap-2 text-xs text-slate-400 dark:text-[#6B847A]">
        <span className="inline-flex items-center gap-2 min-w-0">
          <Bell className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Choose what Quiker notifies you about (owner alerts).</span>
        </span>
        <SettingsScopeBadge scope="whole_store" />
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-6">
          <QLoader variant="inline" label="Loading preferences" />
        </div>
      ) : (
        <>
          {ALERT_ROWS.map(renderRow)}
          <div className="px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-slate-400 dark:text-[#6B847A]">
            Delivery channels
          </div>
          {CHANNEL_ROWS.map(renderRow)}
        </>
      )}

      {error && <p className="px-4 pb-3 text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}
      {!error && savedAt && (
        <p className="px-4 pb-3 text-xs font-medium text-emerald-600 dark:text-emerald-400">Preferences saved.</p>
      )}
    </SettingSection>
  );
};

export default NotificationPreferencesSection;
