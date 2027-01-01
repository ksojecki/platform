import { beforeEach, describe, expect, it, vi } from 'vitest';

const migrationsMocks = vi.hoisted(() => ({
  applyPostgresMigrations: vi.fn<() => Promise<unknown[]>>(),
  getPostgresMigrationStatus: vi.fn<() => Promise<unknown[]>>(),
}));
const adminMocks = vi.hoisted(() => ({
  provisionPostgresAdministrator: vi.fn<() => Promise<unknown>>(),
}));

vi.mock('./migrations', () => ({
  applyPostgresMigrations: migrationsMocks.applyPostgresMigrations,
  getPostgresMigrationStatus: migrationsMocks.getPostgresMigrationStatus,
}));

vi.mock('./postgresAdmin', () => ({
  provisionPostgresAdministrator: adminMocks.provisionPostgresAdministrator,
  validateAdministratorEmail: (raw: string | undefined, errorMessage?: string) => {
    const email = raw?.trim().toLowerCase();
    if (!email) {
      throw new Error(errorMessage ?? 'Administrator email must be a valid non-local address.');
    }
    return email;
  },
  validateAdministratorPassword: (password: string) => {
    if (password.length < 12 || !password.trim()) {
      throw new Error('Administrator password must contain at least 12 characters.');
    }
  },
}));

import { readAdministratorPassword, runPostgresDatabaseCommand } from './database-cli';
import type { PostgresDatabaseCommandConfig } from './database-cli';

const migrations = [{ scope: 'app', version: 1, name: 'create_example', sql: 'SELECT 1' }];
const owner = {
  emailVar: 'APP_OWNER_EMAIL',
  emailFallbackVar: 'AUTH_INITIAL_USER_EMAIL',
  passwordVar: 'APP_ADMIN_PASSWORD',
  passwordFallbackVar: 'AUTH_INITIAL_USER_PASSWORD',
  missingMessage: 'Set APP_OWNER_EMAIL and APP_ADMIN_PASSWORD to initialize the administrator.',
};
const options: PostgresDatabaseCommandConfig = { migrations, usage: 'Usage: db:*', owner };
const env = {
  DATABASE_BACKEND: 'postgres',
  DATABASE_URL: 'postgresql://user:pass@host/db',
  APP_OWNER_EMAIL: 'owner@example.com',
  APP_ADMIN_PASSWORD: 'long-enough-password',
};

describe('runPostgresDatabaseCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    migrationsMocks.getPostgresMigrationStatus.mockResolvedValue([]);
    migrationsMocks.applyPostgresMigrations.mockResolvedValue([]);
    adminMocks.provisionPostgresAdministrator.mockResolvedValue('created');
  });

  it('reports migration status and passes the optional schema through', async () => {
    await expect(runPostgresDatabaseCommand(['status'], env, options)).resolves.toEqual([]);
    expect(migrationsMocks.getPostgresMigrationStatus).toHaveBeenCalledWith(
      env.DATABASE_URL,
      migrations,
      undefined,
    );

    await expect(
      runPostgresDatabaseCommand(['status', '--schema', 'app_ops'], env, {
        ...options,
        allowSchema: true,
      }),
    ).resolves.toEqual([]);
    expect(migrationsMocks.getPostgresMigrationStatus).toHaveBeenLastCalledWith(
      env.DATABASE_URL,
      migrations,
      { schema: 'app_ops' },
    );
  });

  it('applies migrations for the migrate command', async () => {
    await expect(runPostgresDatabaseCommand(['migrate'], env, options)).resolves.toEqual([]);
    expect(migrationsMocks.applyPostgresMigrations).toHaveBeenCalledWith(
      env.DATABASE_URL,
      migrations,
      undefined,
    );
  });

  it('initializes by migrating before provisioning with the configured owner variables', async () => {
    await expect(runPostgresDatabaseCommand(['initialize'], env, options)).resolves.toBe('created');
    expect(migrationsMocks.applyPostgresMigrations).toHaveBeenCalledOnce();
    expect(adminMocks.provisionPostgresAdministrator).toHaveBeenCalledWith(
      env.DATABASE_URL,
      'owner@example.com',
      'long-enough-password',
      undefined,
    );
    expect(migrationsMocks.applyPostgresMigrations.mock.invocationCallOrder[0]).toBeLessThan(
      adminMocks.provisionPostgresAdministrator.mock.invocationCallOrder[0]!,
    );
  });

  it('provisions with the environment password for the provision-admin command', async () => {
    await expect(
      runPostgresDatabaseCommand(['provision-admin'], env, {
        ...options,
        commands: ['provision-admin'],
      }),
    ).resolves.toBe('created');
    expect(adminMocks.provisionPostgresAdministrator).toHaveBeenCalledWith(
      env.DATABASE_URL,
      'owner@example.com',
      'long-enough-password',
      undefined,
    );
  });

  it('falls back to the shared initial-user variables for owner credentials', async () => {
    await expect(
      runPostgresDatabaseCommand(['initialize'], env, {
        ...options,
        owner: {
          emailVar: 'MISSING_OWNER_EMAIL',
          emailFallbackVar: 'APP_OWNER_EMAIL',
          passwordVar: 'MISSING_ADMIN_PASSWORD',
          passwordFallbackVar: 'APP_ADMIN_PASSWORD',
          missingMessage: owner.missingMessage,
        },
      }),
    ).resolves.toBe('created');
    expect(adminMocks.provisionPostgresAdministrator).toHaveBeenCalledWith(
      env.DATABASE_URL,
      'owner@example.com',
      'long-enough-password',
      undefined,
    );
  });

  it('rejects initialize when the owner credentials are missing entirely', async () => {
    const missingEnv = { DATABASE_BACKEND: 'postgres', DATABASE_URL: env.DATABASE_URL };
    await expect(runPostgresDatabaseCommand(['initialize'], missingEnv, options)).rejects.toThrow(
      'Set APP_OWNER_EMAIL and APP_ADMIN_PASSWORD to initialize the administrator.',
    );
    expect(migrationsMocks.applyPostgresMigrations).not.toHaveBeenCalled();
    expect(adminMocks.provisionPostgresAdministrator).not.toHaveBeenCalled();
  });

  it('validates the owner email message and passes an absent initialize password through', async () => {
    const emailMessage = 'Set APP_OWNER_EMAIL to a valid non-local email address.';
    await expect(
      runPostgresDatabaseCommand(['initialize'], env, {
        ...options,
        owner: { ...owner, emailMessage, passwordFallbackVar: undefined },
      }),
    ).resolves.toBe('created');
    expect(adminMocks.provisionPostgresAdministrator).toHaveBeenCalledWith(
      env.DATABASE_URL,
      'owner@example.com',
      'long-enough-password',
      undefined,
    );

    const noPasswordEnv = {
      DATABASE_BACKEND: 'postgres',
      DATABASE_URL: env.DATABASE_URL,
      APP_OWNER_EMAIL: 'owner@example.com',
    };
    await expect(
      runPostgresDatabaseCommand(['initialize'], noPasswordEnv, {
        ...options,
        owner: { ...owner, emailMessage },
      }),
    ).resolves.toBe('created');
    expect(adminMocks.provisionPostgresAdministrator).toHaveBeenLastCalledWith(
      env.DATABASE_URL,
      'owner@example.com',
      undefined,
      undefined,
    );

    const noOwnerEnv = {
      DATABASE_BACKEND: 'postgres',
      DATABASE_URL: env.DATABASE_URL,
      APP_ADMIN_PASSWORD: 'long-enough-password',
    };
    await expect(
      runPostgresDatabaseCommand(['initialize'], noOwnerEnv, {
        ...options,
        owner: { ...owner, emailMessage },
      }),
    ).rejects.toThrow(emailMessage);
  });

  it('reads the administrator password from the environment variable when present', async () => {
    await expect(readAdministratorPassword(env, 'APP_ADMIN_PASSWORD')).resolves.toBe(
      'long-enough-password',
    );
    await expect(
      readAdministratorPassword({ APP_ADMIN_PASSWORD: 'short' }, 'APP_ADMIN_PASSWORD'),
    ).rejects.toThrow('Administrator password must contain at least 12 characters.');
  });
});
