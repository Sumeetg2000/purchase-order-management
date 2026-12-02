import {
  createOrderBody,
  fieldErrors,
  formatInr,
  lineTotal,
  LINE_QUANTITY_MAX,
  sum,
  toMoney,
  UNIT_PRICE_INPUT_PATTERN,
  type FieldCode,
  type Money,
} from '@po/contracts';

// The editor's lines (contracts/ui.md): what the user typed, as text, and what follows from
// it. Amounts stay decimal strings through money.ts (ADR-0010): a price is never a number.

export interface LineDraft {
  /** Stable across moves and removals, for React keys and focus. */
  key: number;
  /** A stored line's id: an edit updates that line. A new line has none. */
  id?: string | undefined;
  description: string;
  quantity: string;
  unitPrice: string;
}

export type LineField = 'description' | 'quantity' | 'unitPrice';
export type LineErrors = Partial<Record<LineField, FieldCode>>;

const WHOLE = /^\d+$/;

/** A whole quantity is sent as a number (a count, not money); anything else as typed. */
function quantityOf(text: string): number | string {
  const trimmed = text.trim();
  return WHOLE.test(trimmed) && trimmed.length <= 16 ? Number(trimmed) : trimmed;
}

/** The line as the API takes it: the price exactly as typed, a string. */
export function lineBodyOf(line: LineDraft) {
  const fields = {
    description: line.description,
    quantity: quantityOf(line.quantity),
    unitPrice: line.unitPrice,
  };
  return line.id === undefined ? fields : { id: line.id, ...fields };
}

const lineSchema = createOrderBody.shape.lines.element;

/**
 * A line's derived values, kept per line object: an edit replaces only the line it
 * changes, so a keystroke in a 500-line order validates and totals one line, not 500
 * (ADR-0012's editor targets). Lines are never mutated in place.
 */
function memoized<T>(derive: (line: LineDraft) => T): (line: LineDraft) => T {
  const cache = new WeakMap<LineDraft, T>();
  return (line) => {
    if (cache.has(line)) return cache.get(line) as T;
    const value = derive(line);
    cache.set(line, value);
    return value;
  };
}

/** Each field's code from the contract's own rule for a line (row-level validation). */
export const lineErrors = memoized(errorsOf);

/** Every valid line's result, one object: a check over 500 lines compares, not counts keys. */
export const NO_LINE_ERRORS: LineErrors = Object.freeze({});

function errorsOf(line: LineDraft): LineErrors {
  // A create line's rule: the id, if any, is the server's to check (LINE_NOT_FOUND).
  const { description, quantity, unitPrice } = lineBodyOf(line);
  const result = lineSchema.safeParse({ description, quantity, unitPrice }, { reportInput: true });
  if (result.success) return NO_LINE_ERRORS;
  const errors: LineErrors = {};
  for (const { path, code } of fieldErrors('line', result.error.issues)) {
    const field = path.split('.')[1];
    if (field === 'description' || field === 'quantity' || field === 'unitPrice') {
      errors[field] ??= code;
    }
  }
  return Object.keys(errors).length === 0 ? NO_LINE_ERRORS : errors;
}

/** The line's exact total, or undefined while its quantity or price isn't valid yet. */
export const lineTotalOf = memoized(totalOf);

function totalOf(line: LineDraft): Money | undefined {
  const quantity = quantityOf(line.quantity);
  if (typeof quantity !== 'number' || quantity < 1 || quantity > LINE_QUANTITY_MAX)
    return undefined;
  if (!UNIT_PRICE_INPUT_PATTERN.test(line.unitPrice)) return undefined;
  return lineTotal(quantity, toMoney(line.unitPrice));
}

/**
 * The exact sum of the lines that have a total so far, for one form. It keeps the line
 * totals its last sum came from: a keystroke that leaves every total as it was (a
 * description) reuses that sum instead of adding 500 decimals again.
 */
export function orderTotals(): (lines: readonly LineDraft[]) => Money {
  let totals: readonly (Money | undefined)[] | undefined;
  let total = sum([]);
  return (lines) => {
    const next = lines.map(lineTotalOf);
    if (totals?.length !== next.length || next.some((value, i) => value !== totals?.[i])) {
      totals = next;
      total = sum(next.filter((value): value is Money => value !== undefined));
    }
    return total;
  };
}

export function rupees(value: Money | undefined): string {
  return value === undefined ? '—' : formatInr(value);
}

const PLAIN_DECIMAL = /^(\d+)(?:\.(\d+))?$/;

/**
 * A price as shown while it isn't being typed: two decimal places, or more when more were
 * entered ("12" → "12.00", "0.1000" → "0.10", "0.0125" as is). Display only: the line keeps
 * the text typed (or stored), so an untouched line is sent exactly as it came.
 */
export function shownPrice(text: string): string {
  const match = PLAIN_DECIMAL.exec(text.trim());
  if (!match) return text;
  const [, whole = '', fraction = ''] = match;
  return `${whole}.${fraction.replace(/0+$/, '').padEnd(2, '0')}`;
}
