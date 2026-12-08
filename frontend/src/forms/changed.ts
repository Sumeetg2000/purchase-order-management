/**
 * Whether a form's values differ from those it loaded: the one check behind both an edit
 * form's Save button and its unsaved-changes guard, so the two never disagree. Strings are
 * compared trimmed; arrays and plain objects field by field; anything else by identity.
 * Keys named in `ignore` (a row's local React key, say) are left out at every level.
 * An unchanged reference returns at once, so a long, mostly untouched list stays cheap.
 */
export function hasChanged(
  value: unknown,
  initial: unknown,
  { ignore = [] }: { ignore?: readonly string[] } = {},
): boolean {
  return !same(value, initial, ignore);
}

function same(a: unknown, b: unknown, ignore: readonly string[]): boolean {
  if (a === b) return true;
  if (typeof a === 'string' && typeof b === 'string') return a.trim() === b.trim();
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => same(item, b[i], ignore));
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of ignore) keys.delete(key);
    return [...keys].every((key) => same(a[key], b[key], ignore));
  }
  return Object.is(a, b);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
