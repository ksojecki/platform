import { describe, expect, it, vi } from 'vitest';
import { setupDevCerts } from './setup-dev-certs.ts';

type Spawn = (
  command: string,
  args: string[],
  options: { stdio?: 'inherit'; encoding?: 'utf8' },
) => { status: number | null; stdout?: string | null; stderr?: string | null };

describe('setupDevCerts', () => {
  it.each([
    { NODE_ENV: 'production' },
    { npm_config_production: 'true' },
    { npm_config_omit: 'optional, dev' },
  ])('skips production installs: %o', (env) => {
    const spawn = vi.fn<Spawn>();
    setupDevCerts({ env, spawn });
    expect(spawn).not.toHaveBeenCalled();
  });

  it('leaves an existing key and certificate untouched', () => {
    const spawn = vi.fn<Spawn>();
    setupDevCerts({ exists: () => true, spawn });
    expect(spawn).not.toHaveBeenCalled();
  });

  it('uses configured certificate paths and falls back to OpenSSL after mkcert fails', () => {
    const present = new Set<string>();
    const spawn = vi.fn<Spawn>((command) => {
      if (command === 'openssl') {
        present.add('/custom/key.pem');
        present.add('/custom/cert.pem');
        return { status: 0 };
      }
      return { status: 2 };
    });
    const warn = vi.fn<(message: string) => void>();

    setupDevCerts({
      env: { HTTPS_KEY_PATH: '/custom/key.pem', HTTPS_CERT_PATH: '/custom/cert.pem' },
      exists: (path) => present.has(path),
      mkdir: vi.fn<(path: string, options: { recursive: true }) => void>(),
      resolveMkcertCli: () => '/cli.js',
      spawn,
      warn,
    });

    expect(spawn).toHaveBeenCalledTimes(2);
    expect(spawn.mock.calls[0]?.[1]).toContain('/custom');
    expect(spawn.mock.calls[1]?.[1]).toContain('/custom/key.pem');
    expect(warn).toHaveBeenCalled();
  });

  it('throws when OpenSSL fails after mkcert fails', () => {
    const spawn = vi.fn<Spawn>(() => ({
      status: 1,
      stderr: 'openssl unavailable',
    }));
    expect(() =>
      setupDevCerts({
        resolveMkcertCli: () => '/cli.js',
        spawn,
        warn: vi.fn<(message: string) => void>(),
      }),
    ).toThrow('openssl command failed while generating certificates.');
  });
});
