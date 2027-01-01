import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { generatePKCE } from './pkce';

describe('generatePKCE', () => {
  it('creates RFC 7636 verifiers with an S256 challenge', () => {
    for (let attempt = 0; attempt < 1000; attempt += 1) {
      const { codeVerifier, codeChallenge } = generatePKCE();

      expect(codeVerifier.length).toBeGreaterThanOrEqual(43);
      expect(codeVerifier.length).toBeLessThanOrEqual(128);
      expect(codeVerifier).toMatch(/^[A-Za-z0-9._~-]+$/);
      expect(codeChallenge).toBe(createHash('sha256').update(codeVerifier).digest('base64url'));
    }
  });
});
