import type { LegalDocKey } from './playStoreLegalContent';

export const OPEN_LEGAL_DOC_EVENT = 'quiker:open-legal-doc';
export const OPEN_PERMISSIONS_MODAL_EVENT = 'quiker:open-permissions-modal';
export const PERMISSIONS_CONSENT_STORAGE_KEY = 'quiker_permissions_consent_v1';
export const PERMISSIONS_CONSENT_VERSION = 2;

export interface StoredPermissionsConsent {
  version: number;
  acceptedLegal: boolean;
  cameraOptIn: boolean;
  microphoneOptIn: boolean;
  notificationsOptIn: boolean;
  essentialOnly: boolean;
  consentedAt: string;
}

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

export const getStoredPermissionsConsent = (): StoredPermissionsConsent | null => {
  try {
    const raw = localStorage.getItem(PERMISSIONS_CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPermissionsConsent>;
    if (
      typeof parsed.version === 'number' &&
      parsed.version >= PERMISSIONS_CONSENT_VERSION &&
      parsed.acceptedLegal
    ) {
      return {
        version: parsed.version,
        acceptedLegal: Boolean(parsed.acceptedLegal),
        cameraOptIn: Boolean(parsed.cameraOptIn),
        microphoneOptIn: Boolean(parsed.microphoneOptIn),
        notificationsOptIn: Boolean(parsed.notificationsOptIn),
        essentialOnly: Boolean(parsed.essentialOnly),
        consentedAt: parsed.consentedAt || new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
};

export const triggerLegalDocModal = (doc: LegalDocKey): void => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<LegalDocKey>(OPEN_LEGAL_DOC_EVENT, { detail: doc }));
};

export const triggerPermissionsManagerModal = (): void => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_PERMISSIONS_MODAL_EVENT));
};
