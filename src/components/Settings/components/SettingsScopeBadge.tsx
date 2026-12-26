import React from 'react';
import { MonitorSmartphone, CloudCog, User, Store } from 'lucide-react';

export type SettingScope =
  | 'this_device'
  | 'per_device_synced'
  | 'account'
  | 'whole_store';

const SCOPE_META: Record<
  SettingScope,
  {
    label: string;
    tooltip: string;
    icon: React.ComponentType<{ className?: string }>;
    tint: string;
  }
> = {
  this_device: {
    label: 'This device',
    tooltip: 'Saved in this browser/device only. Does not affect other devices or users.',
    icon: MonitorSmartphone,
    tint: 'rgb(100 116 139 / 0.14)',
  },
  per_device_synced: {
    label: 'Per device (synced)',
    tooltip: 'Configured separately for each device and synced via your account security profile.',
    icon: CloudCog,
    tint: 'rgb(14 165 233 / 0.14)',
  },
  account: {
    label: 'Account',
    tooltip: 'Applies to your authenticated user account across all your devices.',
    icon: User,
    tint: 'rgb(var(--primary-rgb) / 0.14)',
  },
  whole_store: {
    label: 'Whole store',
    tooltip: 'Applies to the currently active business store for all authorized members.',
    icon: Store,
    tint: 'rgb(217 119 6 / 0.16)',
  },
};

interface SettingsScopeBadgeProps {
  scope: SettingScope;
  className?: string;
}

export const SettingsScopeBadge: React.FC<SettingsScopeBadgeProps> = ({ scope, className = '' }) => {
  const meta = SCOPE_META[scope];
  const Icon = meta.icon;

  return (
    <span
      title={meta.tooltip}
      aria-label={`Scope: ${meta.label}. ${meta.tooltip}`}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide whitespace-nowrap border shrink-0 ${className}`}
      style={{
        backgroundColor: meta.tint,
        borderColor: 'var(--border)',
        color: 'var(--fg)',
      }}
    >
      <Icon className="w-3 h-3 shrink-0 opacity-80" aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
};
