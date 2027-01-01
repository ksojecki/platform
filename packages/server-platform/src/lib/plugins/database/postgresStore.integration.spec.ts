import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { applyPostgresMigrations } from './migrations';
import { platformPostgresMigrations } from './platformPostgresMigrations';
import { registerPostgresTestDatabase } from './postgres-test-helper.test-utils';

const baseUrl = process.env.SERVER_PLATFORM_POSTGRES_TEST_URL;

function createPool(): Pool {
  return new Pool({
    connectionString: baseUrl,
    connectionTimeoutMillis: 2_000,
    query_timeout: 2_000,
    statement_timeout: 2_000,
  });
}

describe.skipIf(!baseUrl)('PostgreSQL auth store', () => {
  it('stores and finds emails case-insensitively and rejects case-only duplicates', async () => {
    const server = Fastify();
    await registerPostgresTestDatabase(server, 'platform-store-test', false);

    const user = await server.authStore.createUser(
      '  Mixed.Case@Example.COM ',
      'Mixed',
      'Case',
      'secret123',
    );

    expect(user.email).toBe('mixed.case@example.com');
    expect((await server.authStore.findUserByEmail('MIXED.case@example.com'))?.id).toBe(user.id);
    await expect(
      server.authStore.createUser('mixed.case@example.com', 'Duplicate', '', 'secret123'),
    ).rejects.toThrow('A user with this email already exists.');

    await server.close();
  });

  it('links an OAuth identity to an existing account by email only when the provider verified it', async () => {
    const server = Fastify();
    await registerPostgresTestDatabase(server, 'platform-store-test', false);
    const owner = await server.authStore.createUser('owner@example.com', 'Owner', '', 'secret123');

    await expect(
      server.authStore.findOrCreateUserByOAuth(
        'google',
        'google-subject-1',
        'OWNER@example.com',
        '',
        '',
        false,
      ),
    ).rejects.toThrow('OAuth email must be verified to link an existing account.');
    expect(
      await server.authStore.findUserByOAuthProvider('google', 'google-subject-1'),
    ).toBeUndefined();

    const linked = await server.authStore.findOrCreateUserByOAuth(
      'google',
      'google-subject-1',
      'OWNER@example.com',
      '',
      '',
      true,
    );
    expect(linked.id).toBe(owner.id);

    const relogin = await server.authStore.findOrCreateUserByOAuth(
      'google',
      'google-subject-1',
      'owner@example.com',
      '',
      '',
      false,
    );
    expect(relogin.id).toBe(owner.id);

    await server.close();
  });

  it('refuses to create an account from an unverified provider email', async () => {
    const server = Fastify();
    await registerPostgresTestDatabase(server, 'platform-store-test', false);

    await expect(
      server.authStore.findOrCreateUserByOAuth(
        'facebook',
        'facebook-subject-1',
        'victim@example.com',
        '',
        '',
        false,
      ),
    ).rejects.toThrow('OAuth email must be verified to create an account.');
    expect(await server.authStore.findUserByEmail('victim@example.com')).toBeUndefined();

    await server.close();
  });

  it('consumes each OAuth state exactly once and never returns an expired one', async () => {
    const server = Fastify();
    await registerPostgresTestDatabase(server, 'platform-store-test', false);
    const base = {
      provider: 'google' as const,
      codeVerifier: 'verifier',
      intent: 'login' as const,
      redirectTo: '/account',
      userId: undefined,
    };

    await server.authStore.createOAuthState({
      ...base,
      state: 'state-live',
      expiresAt: Date.now() + 60_000,
    });
    const [first, second] = await Promise.all([
      server.authStore.consumeOAuthState('state-live', Date.now()),
      server.authStore.consumeOAuthState('state-live', Date.now()),
    ]);
    expect([first, second].filter((value) => value !== undefined)).toHaveLength(1);
    expect(first ?? second).toMatchObject({
      state: 'state-live',
      codeVerifier: 'verifier',
      intent: 'login',
      redirectTo: '/account',
      userId: undefined,
    });

    await server.authStore.createOAuthState({
      ...base,
      state: 'state-expired',
      expiresAt: Date.now() - 1,
    });
    expect(await server.authStore.consumeOAuthState('state-expired', Date.now())).toBeUndefined();

    await server.close();
  });

  it('deletes other sessions of the user and keeps the current one', async () => {
    const server = Fastify();
    await registerPostgresTestDatabase(server, 'platform-store-test', false);
    const user = await server.authStore.createUser(
      'other-sessions@example.com',
      'Other',
      '',
      'secret123',
    );
    const otherUser = await server.authStore.createUser(
      'bystander-sessions@example.com',
      'Bystander',
      '',
      'secret123',
    );

    const currentToken = await server.authStore.createSession(user.id);
    const otherToken = await server.authStore.createSession(user.id);
    const bystanderToken = await server.authStore.createSession(otherUser.id);

    await server.authStore.deleteOtherSessions(user.id, currentToken);

    expect(await server.authStore.findSession(currentToken)).toBeDefined();
    expect(await server.authStore.findSession(otherToken)).toBeUndefined();
    expect(await server.authStore.findSession(bystanderToken)).toBeDefined();
    await server.close();
  });

  it('removes expired sessions when a new session is created', async () => {
    const server = Fastify();
    await registerPostgresTestDatabase(server, 'platform-store-test', false);
    const user = await server.authStore.createUser(
      'sessions@example.com',
      'Session',
      '',
      'secret123',
    );

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    try {
      const expiredToken = await server.authStore.createSession(user.id);
      nowSpy.mockReturnValue(10_000_000_000_000);
      const liveToken = await server.authStore.createSession(user.id);

      expect(await server.authStore.findSession(expiredToken)).toBeUndefined();
      expect(await server.authStore.findSession(liveToken)).toBeDefined();
    } finally {
      nowSpy.mockRestore();
      await server.close();
    }
  });

  it('fails the email normalization migration instead of merging case-only duplicates', async () => {
    const schema = `platform_email_${randomUUID().replaceAll('-', '')}`;
    const pool = createPool();
    try {
      await pool.query(`CREATE SCHEMA "${schema}"`);
      await applyPostgresMigrations(baseUrl!, platformPostgresMigrations.slice(0, 1), { schema });
      await pool.query(
        `INSERT INTO "${schema}".users (id,email,password_hash,display_name) VALUES ('a','Dup@Example.com','hash','A'), ('b','dup@example.com','hash','B')`,
      );

      await expect(
        applyPostgresMigrations(baseUrl!, platformPostgresMigrations, { schema }),
      ).rejects.toThrow('PostgreSQL migration');

      const rows = await pool.query<{ email: string }>(
        `SELECT email FROM "${schema}".users ORDER BY id`,
      );
      expect(rows.rows.map((row) => row.email)).toEqual(['Dup@Example.com', 'dup@example.com']);
    } finally {
      await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
      await pool.end();
    }
  });
});
