import { describe, expect, it } from 'vitest';
import { formatCount } from '../src/format/number';

// Quantities and counts with Indian digit grouping, as money is (ADR-0018).

describe('[NFR-FE-08] formatCount', () => {
  it('[NFR-FE-08] groups in lakhs and crores', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(999)).toBe('999');
    expect(formatCount(1000)).toBe('1,000');
    expect(formatCount(100000)).toBe('1,00,000');
    expect(formatCount(12345678)).toBe('1,23,45,678');
  });
});
