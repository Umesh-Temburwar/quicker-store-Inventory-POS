/**
 * Centralized backend input sanitization helpers.
 * Prevents PostgREST `.or()` filter injection and malformed UUID interpolation.
 */

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Strips PostgREST filter syntax characters and control chars before embedding
 * a user search query inside `.or('col.ilike.%...%')`.
 */
export function sanitizePostgrestSearch(raw: unknown, maxLength = 80): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[,()"'\\;%*_\x00-\x1F\x7F:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}
