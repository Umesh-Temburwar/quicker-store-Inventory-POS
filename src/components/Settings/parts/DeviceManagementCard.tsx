import React, { useCallback, useEffect, useState } from 'react';
import { MonitorSmartphone, RefreshCw, Trash2, CheckCircle2, AlertCircle } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { getOrCreateDeviceId, getCurrentDeviceLabel } from '../../../lib/security';
import { SettingsScopeBadge } from '../components/SettingsScopeBadge';

interface DeviceRow {
  device_id: string;
  device_label: string;
  device_type: string;
  master_lock_enabled: boolean;
  master_unlock_method: string;
  last_active_at: string;
}

export const DeviceManagementCard: React.FC = () => {
  const currentDeviceId = getOrCreateDeviceId();
  const currentLabel = getCurrentDeviceLabel();

  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [cloudSupported, setCloudSupported] = useState(true);

  const loadDevices = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setFeedback(null);
    try {
      const { data, error } = await supabase.rpc('fn_list_my_devices');
      if (error) {
        if (/could not find the function|does not exist/i.test(error.message || '')) {
          setCloudSupported(false);
          setDevices([]);
          return;
        }
        setFeedback({ type: 'error', text: error.message || 'Could not load devices.' });
        return;
      }
      setCloudSupported(true);
      setDevices(Array.isArray(data) ? (data as DeviceRow[]) : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const handleRevoke = async (deviceId: string, label: string) => {
    if (!supabase || deviceId === currentDeviceId) return;
    setRevokingId(deviceId);
    setFeedback(null);
    try {
      const { error } = await supabase.rpc('fn_revoke_my_device', { p_device_id: deviceId });
      if (error) {
        setFeedback({ type: 'error', text: error.message || 'Could not remove device.' });
        return;
      }
      setFeedback({ type: 'success', text: `Removed saved settings for "${label}".` });
      await loadDevices();
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <section
      aria-label="Registered Devices"
      className="rounded-2xl border shadow-sm p-4 space-y-3"
      style={{ backgroundColor: 'var(--surface-1)', borderColor: 'var(--border)' }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold flex items-center gap-2" style={{ color: 'var(--fg)' }}>
            <MonitorSmartphone className="w-4 h-4 opacity-80" aria-hidden="true" />
            <span>Registered Devices</span>
          </h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--fg-muted)' }}>
            View or remove per-device security records linked to your account (no tokens shown)
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <SettingsScopeBadge scope="per_device_synced" />
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadDevices()}
            aria-label="Refresh devices"
            className="p-1.5 rounded-lg border cursor-pointer disabled:opacity-50"
            style={{ borderColor: 'var(--border)', color: 'var(--fg-muted)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {!cloudSupported ? (
        <div className="p-3 rounded-xl border text-xs space-y-1" style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)' }}>
          <p className="font-semibold" style={{ color: 'var(--fg)' }}>
            This device: {currentLabel}
          </p>
          <p style={{ color: 'var(--fg-muted)' }}>
            Run SQL migration 121 to list and manage all synced devices across your account.
          </p>
        </div>
      ) : devices.length === 0 ? (
        <div className="p-3 rounded-xl border text-xs" style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)', color: 'var(--fg-muted)' }}>
          Current device: <strong style={{ color: 'var(--fg)' }}>{currentLabel}</strong>. Device records sync automatically once you save a device lock setting.
        </div>
      ) : (
        <ul className="space-y-2">
          {devices.map((d) => {
            const isCurrent = d.device_id === currentDeviceId;
            return (
              <li
                key={d.device_id}
                className="p-3 rounded-xl border flex items-center justify-between gap-3"
                style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)' }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold truncate" style={{ color: 'var(--fg)' }}>
                      {d.device_label}
                    </span>
                    {isCurrent && (
                      <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        This device
                      </span>
                    )}
                    <span className="text-[10px] font-mono" style={{ color: 'var(--fg-muted)' }}>
                      {d.master_lock_enabled ? `Lock ON (${d.master_unlock_method})` : 'Lock OFF'}
                    </span>
                  </div>
                  <p className="text-[10px] mt-0.5" style={{ color: 'var(--fg-muted)' }}>
                    Last active:{' '}
                    {d.last_active_at
                      ? new Date(d.last_active_at).toLocaleString('en-IN')
                      : '—'}
                  </p>
                </div>
                {!isCurrent && (
                  <button
                    type="button"
                    disabled={revokingId === d.device_id}
                    onClick={() => void handleRevoke(d.device_id, d.device_label)}
                    className="min-h-[34px] px-2.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
