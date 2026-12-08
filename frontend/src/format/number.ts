// Whole numbers (quantities, counts, list totals) with Indian digit grouping, as money is
// (ADR-0018): 1,00,000. One formatter, so every screen groups the same way.

const COUNT = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** A quantity or count: 1234567 → "12,34,567". */
export function formatCount(value: number): string {
  return COUNT.format(value);
}
