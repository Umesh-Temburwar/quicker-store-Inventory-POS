import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Mic,
  Bell,
  Database,
  Fingerprint,
  Wifi,
  ShieldCheck,
  Check,
  Loader2,
  X,
  FileText,
} from 'lucide-react';
import { Logo } from '../brand/Logo';
import { useTheme } from '../../context/ThemeContext';
import { requestNativeCameraPermission } from '../../services/capacitorService';
import {
  PERMISSION_DISCLOSURES,
  PLAY_STORE_APP_META,
  type LegalDocKey,
} from './playStoreLegalContent';
import {
  PERMISSIONS_CONSENT_STORAGE_KEY,
  PERMISSIONS_CONSENT_VERSION,
  getStoredPermissionsConsent,
  type StoredPermissionsConsent,
} from './legalModalsBridge';

export { PERMISSIONS_CONSENT_STORAGE_KEY, getStoredPermissionsConsent, type StoredPermissionsConsent };

export const savePermissionsConsent = (data: StoredPermissionsConsent): void => {
  try {
    localStorage.setItem(PERMISSIONS_CONSENT_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
};

type RuntimePermStatus = 'granted' | 'denied' | 'prompt' | 'insecure_http' | 'unavailable';

const isInsecureLanHttp = (): boolean => {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  return window.isSecureContext === false && !isLocal;
};

const PERM_ICONS = {
  camera: Camera,
  microphone: Mic,
  notifications: Bell,
  storage: Database,
  biometric: Fingerprint,
  network: Wifi,
} as const;

interface PermissionsConsentModalProps {
  isOpen: boolean;
  isFirstRun?: boolean;
  onClose: () => void;
  onOpenLegalDoc: (doc: LegalDocKey) => void;
}

export const PermissionsConsentModal: React.FC<PermissionsConsentModalProps> = ({
  isOpen,
  isFirstRun = true,
  onClose,
  onOpenLegalDoc,
}) => {
  const { brandTheme } = useTheme();
  const saved = getStoredPermissionsConsent();

  const [cameraOptIn, setCameraOptIn] = useState<boolean>(saved ? saved.cameraOptIn : true);
  const [microphoneOptIn, setMicrophoneOptIn] = useState<boolean>(
    saved ? saved.microphoneOptIn : true
  );
  const [notificationsOptIn, setNotificationsOptIn] = useState<boolean>(
    saved ? saved.notificationsOptIn : true
  );
  const [cameraStatus, setCameraStatus] = useState<RuntimePermStatus>('prompt');
  const [micStatus, setMicStatus] = useState<RuntimePermStatus>('prompt');
  const [notifStatus, setNotifStatus] = useState<RuntimePermStatus>('prompt');
  const [isRequesting, setIsRequesting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const inspectPermissions = async () => {
      try {
        if (typeof Notification !== 'undefined') {
          if (Notification.permission === 'granted') setNotifStatus('granted');
          else if (Notification.permission === 'denied') setNotifStatus('denied');
          else setNotifStatus('prompt');
        } else {
          setNotifStatus('unavailable');
        }
      } catch {
        setNotifStatus('unavailable');
      }

      const hasGetUserMedia =
        typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
      if (!hasGetUserMedia) {
        const fallbackStatus: RuntimePermStatus = isInsecureLanHttp() ? 'insecure_http' : 'unavailable';
        setCameraStatus(fallbackStatus);
        setMicStatus(fallbackStatus);
        return;
      }

      if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
        try {
          const camQuery = await navigator.permissions.query({
            name: 'camera' as PermissionName,
          });
          if (camQuery.state === 'granted' || camQuery.state === 'denied' || camQuery.state === 'prompt') {
            setCameraStatus(camQuery.state);
          }
        } catch {
          // Firefox/WebViews throw on 'camera' query — keep default 'prompt'
        }

        try {
          const micQuery = await navigator.permissions.query({
            name: 'microphone' as PermissionName,
          });
          if (micQuery.state === 'granted' || micQuery.state === 'denied' || micQuery.state === 'prompt') {
            setMicStatus(micQuery.state);
          }
        } catch {
          // Firefox/WebViews throw on 'microphone' query — keep default 'prompt'
        }
      }
    };

    void inspectPermissions();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || isFirstRun) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isOpen, isFirstRun, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const mapMediaErrorToStatus = (err: unknown): RuntimePermStatus => {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'unavailable';
    return 'denied';
  };

  const requestCameraOnly = async (): Promise<RuntimePermStatus> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return 'unavailable';
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
      });
      stream.getTracks().forEach((track) => track.stop());
      return 'granted';
    } catch (err) {
      // Desktop webcams may reject facingMode constraints; retry plain { video: true }
      const errName = err instanceof Error ? err.name : '';
      if (errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError') {
        try {
          const fallbackStream = await navigator.mediaDevices.getUserMedia({ video: true });
          fallbackStream.getTracks().forEach((track) => track.stop());
          return 'granted';
        } catch (fallbackErr) {
          return mapMediaErrorToStatus(fallbackErr);
        }
      }
      return mapMediaErrorToStatus(err);
    }
  };

  const requestMicrophoneOnly = async (): Promise<RuntimePermStatus> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return 'unavailable';
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      stream.getTracks().forEach((track) => track.stop());
      return 'granted';
    } catch (err) {
      return mapMediaErrorToStatus(err);
    }
  };

  const handleAllowSelected = async () => {
    setIsRequesting(true);
    try {
      const needsCameraPrompt = cameraOptIn && cameraStatus !== 'granted';
      const needsMicPrompt = microphoneOptIn && micStatus !== 'granted';

      if (needsCameraPrompt) {
        await requestNativeCameraPermission();
      }

      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        if (needsCameraPrompt && needsMicPrompt) {
          try {
            // Single combined browser prompt on Desktop & Mobile when both Camera & Mic are selected
            const combinedStream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: { ideal: 'environment' } },
              audio: true,
            });
            combinedStream.getTracks().forEach((track) => track.stop());
            setCameraStatus('granted');
            setMicStatus('granted');
          } catch {
            // Fall back individually if only camera or only microphone exists / was denied
            const camRes = await requestCameraOnly();
            setCameraStatus(camRes);
            const micRes = await requestMicrophoneOnly();
            setMicStatus(micRes);
          }
        } else if (needsCameraPrompt) {
          setCameraStatus(await requestCameraOnly());
        } else if (needsMicPrompt) {
          setMicStatus(await requestMicrophoneOnly());
        }
      }

      if (
        notificationsOptIn &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'default'
      ) {
        try {
          const perm = await Notification.requestPermission();
          setNotifStatus(perm === 'granted' ? 'granted' : perm === 'denied' ? 'denied' : 'prompt');
        } catch {
          // Ignore unsupported browser promise errors
        }
      }

      savePermissionsConsent({
        version: PERMISSIONS_CONSENT_VERSION,
        acceptedLegal: true,
        cameraOptIn,
        microphoneOptIn,
        notificationsOptIn,
        essentialOnly: false,
        consentedAt: new Date().toISOString(),
      });
      onClose();
    } finally {
      setIsRequesting(false);
    }
  };

  const handleEssentialOnly = () => {
    savePermissionsConsent({
      version: PERMISSIONS_CONSENT_VERSION,
      acceptedLegal: true,
      cameraOptIn: false,
      microphoneOptIn: false,
      notificationsOptIn: false,
      essentialOnly: true,
      consentedAt: new Date().toISOString(),
    });
    onClose();
  };

  const renderStatusPill = (id: string, requiredLabel: 'Optional' | 'Essential') => {
    const status =
      id === 'camera'
        ? cameraStatus
        : id === 'microphone'
          ? micStatus
          : id === 'notifications'
            ? notifStatus
            : 'essential';

    if (status === 'granted') {
      return (
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
          Granted
        </span>
      );
    }
    if (status === 'denied') {
      return (
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
          Blocked in Browser
        </span>
      );
    }
    if (status === 'insecure_http') {
      return (
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
          Needs HTTPS
        </span>
      );
    }
    if (status === 'unavailable') {
      return (
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--fg-muted)] border border-[var(--border)]">
          Unavailable
        </span>
      );
    }
    return (
      <span className="font-mono text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--fg-muted)] border border-[var(--border)]">
        {requiredLabel}
      </span>
    );
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9990] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="permissions-consent-heading"
    >
      <div className="w-full sm:max-w-lg max-h-[92dvh] rounded-t-3xl sm:rounded-2xl bg-[var(--surface-1)] border border-[var(--border)] shadow-2xl flex flex-col overflow-hidden text-[var(--fg)]">
        {/* Header */}
        <div className="shrink-0 px-5 pt-5 pb-4 border-b border-[var(--border)] flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] shrink-0">
              <Logo variant="symbol" app="store" size={28} mono={brandTheme === 'mono'} />
            </div>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-[var(--brand-primary)]">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>App Permissions &amp; Privacy</span>
              </div>
              <h2
                id="permissions-consent-heading"
                className="text-lg font-bold tracking-tight text-[var(--fg)] mt-0.5"
              >
                Welcome to {PLAY_STORE_APP_META.appName}
              </h2>
              <p className="text-xs text-[var(--fg-muted)] mt-0.5 leading-relaxed">
                Please review the device permissions needed for barcode scanning, order alerts, and offline counter billing.
              </p>
            </div>
          </div>

          {!isFirstRun && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close permissions manager"
              className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)] transition cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Scrollable Permissions List */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-2.5">
          {PERMISSION_DISCLOSURES.map((item) => {
            const Icon = PERM_ICONS[item.id];
            const isInteractive =
              item.id === 'camera' || item.id === 'microphone' || item.id === 'notifications';
            const checked =
              item.id === 'camera'
                ? cameraOptIn
                : item.id === 'microphone'
                  ? microphoneOptIn
                  : item.id === 'notifications'
                    ? notificationsOptIn
                    : true;

            return (
              <div
                key={item.id}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 flex items-start gap-3"
              >
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                  style={{
                    backgroundColor: 'rgb(var(--primary-rgb) / 0.12)',
                    color: 'var(--brand-primary)',
                  }}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--fg)]">
                      {item.title}
                    </span>
                    {renderStatusPill(item.id, item.requiredLabel)}
                  </div>
                  <p className="text-xs text-[var(--fg-muted)] leading-relaxed">
                    {item.summary}
                  </p>
                </div>

                {isInteractive ? (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-label={`Toggle ${item.title}`}
                    onClick={() => {
                      if (item.id === 'camera') setCameraOptIn((prev) => !prev);
                      if (item.id === 'microphone') setMicrophoneOptIn((prev) => !prev);
                      if (item.id === 'notifications') setNotificationsOptIn((prev) => !prev);
                    }}
                    className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 mt-0.5 cursor-pointer flex items-center ${
                      checked ? 'justify-end' : 'justify-start bg-[var(--border)]'
                    }`}
                    style={checked ? { backgroundColor: 'var(--primary)' } : undefined}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-xs flex items-center justify-center">
                      {checked && (
                        <Check
                          className="w-3 h-3"
                          style={{ color: 'var(--primary)' }}
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  </button>
                ) : (
                  <span
                    aria-hidden="true"
                    className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 bg-[var(--surface-1)] border border-[var(--border)] text-[var(--brand-primary)]"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </span>
                )}
              </div>
            );
          })}

          {(cameraStatus === 'insecure_http' || micStatus === 'insecure_http') && (
            <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-3 flex items-center justify-between gap-2.5 text-xs">
              <p className="text-amber-900 dark:text-amber-200 leading-snug">
                Browser blocks live Camera &amp; Mic on <code className="font-mono">http://</code> Wi-Fi links. Open the <code className="font-mono">https://</code> URL to allow permissions.
              </p>
              <a
                href={typeof window !== 'undefined' ? window.location.href.replace(/^http:/i, 'https:') : '#'}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold shrink-0 whitespace-nowrap"
              >
                Open HTTPS
              </a>
            </div>
          )}

          {/* Legal Links Strip */}
          <div className="pt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--fg-muted)]">
            <span className="inline-flex items-center gap-1 font-medium text-[var(--fg)]">
              <FileText className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
              <span>By continuing, you agree to our:</span>
            </span>
            <button
              type="button"
              onClick={() => onOpenLegalDoc('privacy')}
              className="font-semibold text-[var(--brand-primary)] underline underline-offset-2 hover:opacity-80 cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => onOpenLegalDoc('terms')}
              className="font-semibold text-[var(--brand-primary)] underline underline-offset-2 hover:opacity-80 cursor-pointer"
            >
              Terms &amp; Conditions
            </button>
            <button
              type="button"
              onClick={() => onOpenLegalDoc('data-deletion')}
              className="font-semibold text-[var(--brand-primary)] underline underline-offset-2 hover:opacity-80 cursor-pointer"
            >
              Data Deletion
            </button>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="shrink-0 px-5 py-4 border-t border-[var(--border)] bg-[var(--surface-1)] flex flex-col sm:flex-row-reverse items-stretch sm:items-center gap-2.5">
          <button
            type="button"
            disabled={isRequesting}
            onClick={() => void handleAllowSelected()}
            className="min-h-[44px] flex-1 px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition hover:opacity-95 disabled:opacity-60 cursor-pointer"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
          >
            {isRequesting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Requesting Permissions...</span>
              </>
            ) : (
              <span>Allow Selected &amp; Continue</span>
            )}
          </button>

          <button
            type="button"
            disabled={isRequesting}
            onClick={handleEssentialOnly}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-[var(--brand-primary)] text-xs sm:text-sm font-semibold transition cursor-pointer"
          >
            Only Essential (Skip)
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
