/**
 * Strict URL safety helpers blocking javascript:, data:, vbscript:, whitespace, and control chars.
 */
function hasUnsafeChars(raw: string): boolean {
  return /[\s\u0000-\u001F\u007F]/.test(raw);
}

export function sanitizeHttpsUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || hasUnsafeChars(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    if (!parsed.hostname || parsed.hostname.length > 253) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function isSafeHttpsOrEmpty(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  return sanitizeHttpsUrl(trimmed) !== '';
}

export function sanitizeHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || hasUnsafeChars(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (!parsed.hostname || parsed.hostname.length > 253) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function isSafeHttpUrl(raw: string): boolean {
  return sanitizeHttpUrl(raw) !== '';
}
