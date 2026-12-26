/**
 * Centralized input sanitization & validation helpers (frontend).
 * Prevents PostgREST filter injection, URL scheme injection (javascript:/data:),
 * and malformed identifiers.
 */

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Sanitizes free-text user search strings before passing into Supabase PostgREST `.or()` filters.
 * Strips filter grammar metacharacters (`,`, `(`, `)`, `"`, `'`, `\`, `;`, `%`, `*`, `_`, `:`, `\0`)
 * so attackers cannot inject arbitrary filter clauses like `a,id.neq.0`.
 */
export function sanitizePostgrestSearch(raw: string, maxLength = 80): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[,()"'\\;%*_\x00-\x1F\x7F:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Validates that a URL uses an explicit safe scheme (`https:` or `http:`).
 */
export function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Normalizes a phone number string entered by a user (keeps digits, removes spaces/dashes/parens).
 */
export function normalizePhoneNumber(raw?: string | null): string {
  if (!raw) return '';
  return raw.replace(/[^0-9]/g, '').slice(0, 15);
}

/**
 * Escapes HTML special characters to prevent XSS in dynamically assembled HTML strings.
 */
export function escapeHtmlStrict(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
