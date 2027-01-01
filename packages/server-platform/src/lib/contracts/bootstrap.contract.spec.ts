import { describe, expect, it } from 'vitest';
import { resolveDatabaseConfig } from './bootstrap.contract';

const postgres = {
  backend: 'postgres' as const,
  connectionString: undefined,
  seedInitialUser: false,
};

describe('resolveDatabaseConfig', () => {
  it('requires a valid PostgreSQL URL', () => {
    expect(
      resolveDatabaseConfig(postgres, { DATABASE_URL: 'postgres://user:secret@db/app' }),
    ).toEqual({
      backend: 'postgres',
      url: 'postgres://user:secret@db/app',
      seedInitialUser: false,
    });
  });

  it('requires a URL for PostgreSQL and never falls back to SQLite', () => {
    expect(() => resolveDatabaseConfig(postgres, {})).toThrow('DATABASE_URL is required.');
  });

  it('rejects unsupported selectors and non-PostgreSQL URLs without echoing credentials', () => {
    expect(() => resolveDatabaseConfig(postgres, { DATABASE_BACKEND: 'sqlite' })).toThrow(
      'DATABASE_BACKEND must be postgres.',
    );
    expect(() =>
      resolveDatabaseConfig(postgres, {
        DATABASE_BACKEND: 'postgres',
        DATABASE_URL: 'mysql://private-user:private-password@db.invalid/app',
      }),
    ).toThrow('DATABASE_URL must be a valid PostgreSQL connection URL.');
  });

  it('rejects a non-PostgreSQL project config without echoing its contents', () => {
    expect(() =>
      resolveDatabaseConfig(
        { backend: 'sqlite', path: '/private/data.sqlite', seedInitialUser: false } as never,
        { DATABASE_URL: 'postgres://user:secret@db/app' },
      ),
    ).toThrow('Project database backend must be postgres.');
  });
});
