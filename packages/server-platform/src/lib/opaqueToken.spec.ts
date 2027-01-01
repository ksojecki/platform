import { describe, expect, it } from 'vitest';
import { generateOpaqueToken, hashOpaqueToken } from './opaqueToken';

describe('opaqueToken', () => {
  it('generates 32 random base64url bytes with an optional prefix', () => {
    const unprefixed = generateOpaqueToken();
    expect(unprefixed).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const prefixed = generateOpaqueToken('rmpat_');
    expect(prefixed).toMatch(/^rmpat_[A-Za-z0-9_-]{43}$/);
    expect(generateOpaqueToken('rmpat_')).not.toBe(prefixed);
  });

  it('hashes tokens with SHA-256 hex deterministically', () => {
    // NIST FIPS 180-4 SHA-256 test vector for "abc"
    expect(hashOpaqueToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(hashOpaqueToken('printer-token-compatibility-vector-0123456789')).toBe(
      '06895cc3fdb58a7f396d929bca54db9b9c01d0de330eac7daa270db952810026',
    );
  });
});
