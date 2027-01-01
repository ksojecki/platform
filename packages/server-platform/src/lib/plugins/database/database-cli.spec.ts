import { beforeEach, describe, expect, it, vi } from 'vitest';

const pgMocks = vi.hoisted(() => ({
  connect: vi.fn<() => Promise<void>>(),
  end: vi.fn<() => Promise<void>>(),
  query: vi.fn<(text: string) => Promise<{ rows: unknown[] }>>(),
}));

vi.mock('pg', () => ({
  Client: class {
    on() {
      return this;
    }
    connect = pgMocks.connect;
    end = pgMocks.end;
    query = pgMocks.query;
  },
}));

import {
  findSafeDatabaseErrorCode,
  formatDatabaseCommandError,
  parseDatabaseCommand,
  requireDatabaseEnvironment,
} from './database-cli';
import { applyPostgresMigrations } from './migrations';
import type { PostgresMigration } from './migrations-state';
import { validateAdministratorEmail, validateAdministratorPassword } from './postgresAdmin';

const migration: PostgresMigration = {
  scope: 'platform',
  version: 1,
  name: 'create_example',
  sql: 'CREATE TABLE example (id integer PRIMARY KEY)',
};

function postgresError(message: string, code: string) {
  return Object.assign(new Error(message), { code });
}

async function captureMigrationFailure(): Promise<unknown> {
  try {
    await applyPostgresMigrations('postgresql://user:secret@host/db', [migration]);
  } catch (error) {
    return error;
  }
  throw new Error('Expected migration failure.');
}

beforeEach(() => {
  vi.clearAllMocks();
  pgMocks.connect.mockResolvedValue(undefined);
  pgMocks.end.mockResolvedValue(undefined);
  pgMocks.query.mockImplementation(async (text) => {
    if (text.includes('pg_namespace')) {
      return { rows: [{ exists: true }] };
    }
    if (text.includes('pg_try_advisory_lock')) {
      return { rows: [{ locked: true }] };
    }
    if (text.includes('to_regclass')) {
      return { rows: [{ table_name: null }] };
    }
    return { rows: [] };
  });
});

describe('database CLI helpers', () => {
  it('parses commands and optional schema arguments', () => {
    expect(
      parseDatabaseCommand(['status', '--schema', 'demo_ops'], ['status'], 'Usage', true),
    ).toEqual({
      command: 'status',
      schema: 'demo_ops',
    });
    expect(() => parseDatabaseCommand(['status', '--unsafe'], ['status'], 'Usage')).toThrow(
      'Usage',
    );
  });

  it('requires an explicit PostgreSQL environment', () => {
    expect(() => requireDatabaseEnvironment({})).toThrow('DATABASE_BACKEND=postgres');
    expect(() => requireDatabaseEnvironment({ DATABASE_BACKEND: 'postgres' })).toThrow(
      'DATABASE_URL',
    );
    expect(
      requireDatabaseEnvironment({
        DATABASE_BACKEND: 'postgres',
        DATABASE_URL: 'postgresql://user:pass@host/db',
      }),
    ).toContain('postgresql://');
  });

  it('exports the shared administrator validators and finds only safe nested codes', () => {
    expect(validateAdministratorEmail(' OWNER@example.com ')).toBe('owner@example.com');
    expect(() => validateAdministratorEmail('bad', 'owner message')).toThrow('owner message');
    expect(() => validateAdministratorPassword('short')).toThrow('at least 12 characters');
    expect(
      findSafeDatabaseErrorCode(new Error('no code', { cause: postgresError('inner', '23514') })),
    ).toBe('23514');
    expect(
      findSafeDatabaseErrorCode(Object.assign(new Error('unsafe'), { code: 'secret detail' })),
    ).toBe(undefined);
  });

  it('reports a safe connect stage and PostgreSQL code without leaking the connection error', async () => {
    pgMocks.connect.mockRejectedValue(
      postgresError('connect failed for postgresql://user:secret@host/db', 'ECONNREFUSED'),
    );

    const output = formatDatabaseCommandError(await captureMigrationFailure());
    expect(output).toBe('PostgreSQL migration runner failed during connect. (code ECONNREFUSED)');
    expect(output).not.toContain('secret');
    expect(output).not.toContain('postgresql://');
  });

  it('reports a safe migration stage and SQLSTATE without leaking SQL or server details', async () => {
    pgMocks.query.mockImplementation(async (text) => {
      if (text.includes('pg_namespace')) {
        return { rows: [{ exists: true }] };
      }
      if (text.includes('pg_try_advisory_lock')) {
        return { rows: [{ locked: true }] };
      }
      if (text.includes('to_regclass')) {
        return { rows: [{ table_name: null }] };
      }
      if (text === migration.sql) {
        throw postgresError(
          'constraint failed; query=CREATE TABLE private_data; password=secret',
          '23514',
        );
      }
      return { rows: [] };
    });

    const output = formatDatabaseCommandError(await captureMigrationFailure());
    expect(output).toBe('PostgreSQL migration platform:1 failed. (code 23514)');
    expect(output).not.toContain('secret');
    expect(output).not.toContain('CREATE TABLE');
    expect(output).not.toContain('constraint failed');
  });

  it('preserves an existing safe schema diagnostic', async () => {
    pgMocks.query.mockResolvedValue({ rows: [{ exists: false }] });

    const output = formatDatabaseCommandError(await captureMigrationFailure());
    expect(output).toBe('PostgreSQL migration schema does not exist.');
  });
});
