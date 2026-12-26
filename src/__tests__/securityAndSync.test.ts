import { describe, it, expect } from 'vitest';
import { sanitizeAuditMetadata } from '../lib/settingsSyncAudit';
import { detectSettingsConflict } from '../lib/settingsSync';

describe('Phase 9 & 11 — Security, Audit Sanitization & Sync Conflicts', () => {
  it('strips passwords, passcodes, tokens, secrets, hashes, and API keys from audit metadata', () => {
    const clean = sanitizeAuditMetadata({
      gstRegistered: true,
      password: 'secret',
      master_passcode: '1234',
      inviteToken: 'tok_raw',
      apiKey: 'key_123',
      service_role: 'sr_123',
      passcode_hash: 'sha256_x',
      nested: { invoicePrefix: 'INV', auth_token: 'strip_me' },
    });

    expect(clean).toEqual({
      gstRegistered: true,
      nested: { invoicePrefix: 'INV' },
    });
  });

  it('detects stale offline settings writes cleanly', () => {
    expect(detectSettingsConflict(2, 5).hasConflict).toBe(true);
    expect(detectSettingsConflict(5, 5).hasConflict).toBe(false);
    expect(detectSettingsConflict(6, 5).hasConflict).toBe(false);
  });
});
