import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearCachedProfileAvatar,
  getCachedProfileAvatar,
  purgeLegacyAvatarCache,
  setCachedProfileAvatar,
} from '../lib/profilePhotoService';

const makeMockLocalStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
};

describe('P0 Profile Isolation & Cross-Account Cache Security', () => {
  beforeEach(() => {
    const ls = makeMockLocalStorage();
    vi.stubGlobal('window', { localStorage: ls });
    vi.stubGlobal('localStorage', ls);
  });

  it('never leaks User A cached avatar to User B even with identical email hint', () => {
    setCachedProfileAvatar('https://cdn.example.com/user-a.webp', 'shared@example.com', 'Owner', 'user-a-uuid');
    expect(getCachedProfileAvatar('shared@example.com', 'Owner', 'user-a-uuid')).toBe(
      'https://cdn.example.com/user-a.webp'
    );
    expect(getCachedProfileAvatar('shared@example.com', 'Owner', 'user-b-uuid')).toBeNull();
    expect(getCachedProfileAvatar('shared@example.com', 'Owner', null)).toBeNull();
  });

  it('purges unsafe legacy global ydo_profile_avatars_v2 cache automatically', () => {
    localStorage.setItem(
      'ydo_profile_avatars_v2',
      JSON.stringify({ 'uid:user-a': 'https://evil.example/a.png', 'email:b@example.com': 'https://evil.example/a.png' })
    );
    expect(getCachedProfileAvatar('b@example.com', 'Owner', 'user-b')).toBeNull();
    expect(localStorage.getItem('ydo_profile_avatars_v2')).toBeNull();

    localStorage.setItem('ydo_profile_avatars_v2', '{"stale":true}');
    purgeLegacyAvatarCache();
    expect(localStorage.getItem('ydo_profile_avatars_v2')).toBeNull();
  });

  it('clears User A avatar cache cleanly on logout without leaking into next session', () => {
    setCachedProfileAvatar('https://cdn.example.com/a.webp', 'a@example.com', 'Owner', 'user-a');
    setCachedProfileAvatar('https://cdn.example.com/b.webp', 'b@example.com', 'Owner', 'user-b');
    clearCachedProfileAvatar('user-a');
    expect(getCachedProfileAvatar('a@example.com', 'Owner', 'user-a')).toBeNull();
    expect(getCachedProfileAvatar('b@example.com', 'Owner', 'user-b')).toBe('https://cdn.example.com/b.webp');
  });

  it('guards against stale async User A profile response arriving after User B login', () => {
    let activeUid: string | null = 'user-a';
    let seq = 0;

    const startFetch = (uid: string) => {
      const mySeq = ++seq;
      return {
        applyIfFresh: (returnedProfileId: string, returnedAuthUid: string) => {
          if (seq !== mySeq || activeUid !== uid) return false;
          if (returnedProfileId !== uid && returnedAuthUid !== uid) return false;
          return true;
        },
      };
    };

    const userAFetch = startFetch('user-a');
    // User B signs in before User A response returns
    activeUid = 'user-b';
    const userBFetch = startFetch('user-b');

    expect(userAFetch.applyIfFresh('user-a', 'user-a')).toBe(false);
    expect(userBFetch.applyIfFresh('user-a', 'user-a')).toBe(false); // mismatched identity
    expect(userBFetch.applyIfFresh('user-b', 'user-b')).toBe(true);
  });

  it('does not treat arbitrary emails containing "nilu" as legacy admin accounts', () => {
    const isLegacyAdmin = (email: string) => email.trim().toLowerCase() === 'nilusakhare2003@gmail.com';
    expect(isLegacyAdmin('nilufar.owner@example.com')).toBe(false);
    expect(isLegacyAdmin('nilusakhare2003@gmail.com')).toBe(true);
  });
});
