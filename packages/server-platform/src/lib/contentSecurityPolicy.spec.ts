import { afterEach, describe, expect, it, vi } from 'vitest';
import { helmetContentSecurityPolicy } from './contentSecurityPolicy';

describe('helmetContentSecurityPolicy', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('disables CSP outside production', () => {
    vi.stubEnv('NODE_ENV', 'development');

    expect(helmetContentSecurityPolicy()).toBe(false);
  });

  it('defaults script-src and connect-src to self in production', () => {
    vi.stubEnv('NODE_ENV', 'production');

    expect(helmetContentSecurityPolicy()).toEqual({
      directives: {
        'img-src': ["'self'", 'data:', 'blob:'],
        'script-src': ["'self'"],
        'connect-src': ["'self'"],
        'upgrade-insecure-requests': null,
      },
    });
  });

  it('merges configured external script and connect origins in production', () => {
    vi.stubEnv('NODE_ENV', 'production');

    expect(
      helmetContentSecurityPolicy({
        scriptSrc: ['https://js-cdn.dynatracelabs.com'],
        connectSrc: ['https://*.live.example.com'],
      }),
    ).toEqual({
      directives: {
        'img-src': ["'self'", 'data:', 'blob:'],
        'script-src': ["'self'", 'https://js-cdn.dynatracelabs.com'],
        'connect-src': ["'self'", 'https://*.live.example.com'],
        'upgrade-insecure-requests': null,
      },
    });
  });
});
