import { describe, expect, it } from 'vitest';
import { hasChanged } from '../src/forms/changed';

// The one "has this form changed?" check behind each edit form's Save button and its
// unsaved-changes guard.

describe('[NFR-FE-09] hasChanged', () => {
  it('[NFR-FE-09] compares strings trimmed, so spaces alone are no change', () => {
    expect(hasChanged(' Acme ', 'Acme')).toBe(false);
    expect(hasChanged('Acme Ltd', 'Acme')).toBe(true);
  });

  it('[NFR-FE-09] compares objects and arrays field by field; an undone edit is no change', () => {
    const loaded = { name: 'Acme', terms: { type: 'NET', netDays: '30' }, lines: [{ q: '1' }] };
    expect(hasChanged({ ...loaded }, loaded)).toBe(false);
    expect(hasChanged({ ...loaded, terms: { type: 'NET', netDays: '45' } }, loaded)).toBe(true);
    expect(hasChanged({ ...loaded, terms: { type: 'NET', netDays: '30' } }, loaded)).toBe(false);
    expect(hasChanged({ ...loaded, lines: [{ q: '1' }, { q: '2' }] }, loaded)).toBe(true);
    expect(hasChanged({ ...loaded, extra: 'x' }, loaded)).toBe(true);
  });

  it('[NFR-FE-09] leaves out ignored keys at every level, such as a row key', () => {
    const loaded = [{ key: 1, description: 'Bolts' }];
    expect(hasChanged([{ key: 7, description: 'Bolts' }], loaded, { ignore: ['key'] })).toBe(false);
    expect(hasChanged([{ key: 7, description: 'Bolts' }], loaded)).toBe(true);
  });

  it('[NFR-FE-09] tells undefined, null and empty text apart', () => {
    expect(hasChanged(undefined, 'x')).toBe(true);
    expect(hasChanged(null, undefined)).toBe(true);
    expect(hasChanged('', '  ')).toBe(false);
  });
});
