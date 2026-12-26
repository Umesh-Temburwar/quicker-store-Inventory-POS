/**
 * Sanitized Settings Audit Event Logger (Phase 11)
 * Never transmits passwords, passcodes, tokens, hashes, or API keys.
 */
import { supabase } from './supabase';

const SENSITIVE_META_KEY = /(password|passcode|token|secret|api_?key|service_?role|hash)/i;

export const sanitizeAuditMetadata = (
  meta?: Record<string, unknown>
): Record<string, unknown> => {
  if (!meta || typeof meta !== 'object') return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (SENSITIVE_META_KEY.test(key)) continue;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = sanitizeAuditMetadata(value as Record<string, unknown>);
    } else {
      out[key] = value;
    }
  }
  return out;
};

export const recordSettingsAuditEvent = async (input: {
  storeId: string | null | undefined;
  action: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
}): Promise<boolean> => {
  if (!supabase || !input.storeId) return false;
  try {
    const safeMeta = sanitizeAuditMetadata(input.metadata);
    const { error } = await supabase.rpc('fn_record_settings_audit_event', {
      p_store_id: input.storeId,
      p_action: input.action,
      p_entity_type: input.entityType || 'settings',
      p_entity_id: input.entityId || null,
      p_metadata: safeMeta,
    });
    return !error;
  } catch {
    return false;
  }
};
