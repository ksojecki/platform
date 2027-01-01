import { describe, expect, it } from 'vitest';
import { hasExactKeys, isRecord } from './recordShape';

describe('isRecord', () => {
  it('accepts plain objects and rejects null, arrays and primitives', () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(Object.create(null))).toBe(true);
    for (const value of [null, undefined, [], [1], 'text', 1, true]) {
      expect(isRecord(value)).toBe(false);
    }
  });
});

describe('hasExactKeys', () => {
  it('requires every listed key and no others', () => {
    expect(hasExactKeys({ field: 'a', value: 1 }, ['field', 'value'])).toBe(true);
    expect(hasExactKeys({ field: 'a' }, ['field', 'value'])).toBe(false);
    expect(hasExactKeys({ field: 'a', value: 1, extra: true }, ['field', 'value'])).toBe(false);
    expect(hasExactKeys({ field: 'a', other: 1 }, ['field', 'value'])).toBe(false);
  });
});
