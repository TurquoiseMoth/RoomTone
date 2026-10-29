/** Runtime text validation for persisted records, labels and exports. */

// eslint-disable-next-line no-control-regex -- Intentionally matching ASCII control characters to sanitize persisted and displayed text
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

export function cleanDisplayText(
  value: unknown,
  fallback: string,
  maxLength = 120
): string {
  if (typeof value !== 'string') return fallback
  const cleaned = value
    .replace(CONTROL_CHARACTERS, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLength)
  return cleaned || fallback
}
