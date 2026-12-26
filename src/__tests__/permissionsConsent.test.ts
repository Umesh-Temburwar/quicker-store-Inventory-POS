import { beforeEach, describe, expect, it } from 'vitest';
import { PERMISSION_DISCLOSURES } from '../components/Legal/playStoreLegalContent';
import {
  PERMISSIONS_CONSENT_STORAGE_KEY,
  PERMISSIONS_CONSENT_VERSION,
  getStoredPermissionsConsent,
} from '../components/Legal/legalModalsBridge';
import { savePermissionsConsent } from '../components/Legal/PermissionsConsentModal';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mock = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mock,
    configurable: true,
    writable: true,
  });
}

describe('Camera & Microphone Permissions Consent', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
  });

  it('includes both Camera Access and Microphone Access in permission disclosures', () => {
    const ids = PERMISSION_DISCLOSURES.map((d) => d.id);
    expect(ids).toContain('camera');
    expect(ids).toContain('microphone');

    const cam = PERMISSION_DISCLOSURES.find((d) => d.id === 'camera');
    const mic = PERMISSION_DISCLOSURES.find((d) => d.id === 'microphone');
    expect(cam?.androidPermission).toContain('CAMERA');
    expect(mic?.androidPermission).toContain('RECORD_AUDIO');
  });

  it('prompts legacy v1 users again when microphone consent version is introduced', () => {
    localStorage.setItem(
      PERMISSIONS_CONSENT_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        acceptedLegal: true,
        cameraOptIn: true,
        notificationsOptIn: true,
        essentialOnly: false,
        consentedAt: '2026-01-01T00:00:00.000Z',
      })
    );
    expect(getStoredPermissionsConsent()).toBeNull();
  });

  it('persists v2 camera, microphone, and notification consent selections', () => {
    savePermissionsConsent({
      version: PERMISSIONS_CONSENT_VERSION,
      acceptedLegal: true,
      cameraOptIn: true,
      microphoneOptIn: true,
      notificationsOptIn: false,
      essentialOnly: false,
      consentedAt: '2026-12-27T00:00:00.000Z',
    });

    const loaded = getStoredPermissionsConsent();
    expect(loaded).not.toBeNull();
    expect(loaded?.version).toBe(PERMISSIONS_CONSENT_VERSION);
    expect(loaded?.cameraOptIn).toBe(true);
    expect(loaded?.microphoneOptIn).toBe(true);
    expect(loaded?.notificationsOptIn).toBe(false);
  });
});
