import { describe, expect, it } from 'vitest';
import { isLoopbackHostname } from './loopbackHost';

describe('isLoopbackHostname', () => {
  it('accepts loopback hostnames as URL reports them, in any case', () => {
    for (const url of [
      'http://localhost:3000',
      'http://LOCALHOST',
      'http://127.0.0.1',
      'http://[::1]:8080',
    ]) {
      expect(isLoopbackHostname(new URL(url).hostname)).toBe(true);
    }
  });

  it('rejects other hosts', () => {
    for (const url of ['http://example.com', 'http://127.0.0.2', 'http://localhost.example.com']) {
      expect(isLoopbackHostname(new URL(url).hostname)).toBe(false);
    }
  });
});
