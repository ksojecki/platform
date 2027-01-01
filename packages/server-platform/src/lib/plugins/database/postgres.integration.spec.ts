import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServerPlatform } from '../../createServerPlatform';
import { POSTGRES_QUERY_TIMEOUT_MS, PostgresDatabase } from './postgres';
import { SESSION_COOKIE_NAME } from '../session/types';
import { registerReadinessRoute } from '../../serverRuntime';
import databasePlugin from './index';
import { applyPostgresMigrations } from './migrations';
import { platformPostgresMigrations } from './platformPostgresMigrations';

const baseUrl = process.env.SERVER_PLATFORM_POSTGRES_TEST_URL;
let schema = '';
let schemaCreated = false;
let scopedUrl = '';
let controlPool: Pool | undefined;

describe.skipIf(!baseUrl)(
  'PostgreSQL runtime integration (SERVER_PLATFORM_POSTGRES_TEST_URL)',
  () => {
    beforeAll(async () => {
      if (!baseUrl) {
        throw new Error(
          'Set SERVER_PLATFORM_POSTGRES_TEST_URL to run PostgreSQL integration tests.',
        );
      }
      schema = `server_platform_test_${randomUUID().replaceAll('-', '')}`;
      controlPool = new Pool({
        connectionString: baseUrl,
        connectionTimeoutMillis: 2_000,
        query_timeout: 2_000,
        statement_timeout: 2_000,
      });
      await controlPool.query(`CREATE SCHEMA "${schema}"`);
      schemaCreated = true;
      await applyPostgresMigrations(baseUrl!, platformPostgresMigrations, {
        schema,
      });
      const url = new URL(baseUrl);
      url.searchParams.set('options', `-c search_path=${schema}`);
      scopedUrl = url.toString();
    }, 15_000);

    afterAll(async () => {
      if (controlPool) {
        try {
          if (schemaCreated) {
            await controlPool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
          }
        } finally {
          await controlPool.end();
        }
      }
    });

    it('serves registration, session, settings, and linked OAuth provider routes from isolated fixture schema', async () => {
      const previousSecret = process.env.SESSION_COOKIE_SECRET;
      process.env.SESSION_COOKIE_SECRET = 'postgres-integration-session-secret-000000';
      const server = Fastify();
      try {
        await createServerPlatform(server, {
          project: {
            projectId: 'postgres-integration',
            database: {
              backend: 'postgres',
              connectionString: scopedUrl,
              seedInitialUser: false,
            },
          },
        });
        registerReadinessRoute(server);
        expect((await server.inject('/health-check')).statusCode).toBe(200);
        const registration = await server.inject({
          method: 'POST',
          url: '/api/auth/register',
          payload: {
            email: 'pg-test@example.invalid',
            name: 'Postgres',
            surname: 'Test',
            password: 'integration-password',
          },
        });
        expect(registration.statusCode).toBe(201);
        const userId = registration.json().user.id as string;
        const login = await server.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: {
            email: 'pg-test@example.invalid',
            password: 'integration-password',
          },
        });
        expect(login.statusCode).toBe(200);
        const cookie = login.cookies.find((entry) => entry.name === SESSION_COOKIE_NAME);
        expect(cookie).toBeDefined();

        const session = await server.inject({
          method: 'GET',
          url: '/api/auth/session',
          cookies: { [SESSION_COOKIE_NAME]: cookie!.value },
        });
        expect(session.statusCode).toBe(200);
        expect(session.json().user.email).toBe('pg-test@example.invalid');

        const language = await server.inject({
          method: 'POST',
          url: '/api/user-settings/language',
          cookies: { [SESSION_COOKIE_NAME]: cookie!.value },
          payload: { language: 'pl' },
        });
        expect(language.statusCode).toBe(204);
        expect(await server.userSettingsStore.getUserPreferredLanguage(userId)).toBe('pl');

        await Promise.all(
          ['google-test-a', 'google-test-a', 'google-test-a'].map((providerUserId) =>
            server.authStore.linkOAuthProvider(userId, 'google', providerUserId),
          ),
        );
        await server.authStore.unlinkOAuthProvider(userId, 'google');
        const distinctLinks = await Promise.allSettled([
          server.authStore.linkOAuthProvider(userId, 'google', 'google-test-b'),
          server.authStore.linkOAuthProvider(userId, 'google', 'google-test-c'),
        ]);
        expect(distinctLinks.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        expect(distinctLinks.filter((result) => result.status === 'rejected')).toHaveLength(1);
        const providerRows = await controlPool!.query(
          `SELECT count(*)::int AS count FROM "${schema}".oauth_providers WHERE user_id=$1 AND provider='google'`,
          [userId],
        );
        expect(providerRows.rows[0].count).toBe(1);
        const providers = await server.inject({
          method: 'GET',
          url: '/api/auth/oauth/providers',
          cookies: { [SESSION_COOKIE_NAME]: cookie!.value },
        });
        expect(providers.statusCode).toBe(200);
        expect(
          providers
            .json()
            .providers.find((provider: { provider: string }) => provider.provider === 'google')
            .linked,
        ).toBe(true);
        expect((await server.authStore.getOAuthProvider(userId, 'google'))?.providerUserId).toMatch(
          /^google-test-[bc]$/,
        );

        const logout = await server.inject({
          method: 'POST',
          url: '/api/auth/logout',
          cookies: { [SESSION_COOKIE_NAME]: cookie!.value },
        });
        expect(logout.statusCode).toBe(204);
        expect(
          (
            await server.inject({
              method: 'GET',
              url: '/api/auth/session',
              cookies: { [SESSION_COOKIE_NAME]: cookie!.value },
            })
          ).statusCode,
        ).toBe(401);

        const secondLogin = await server.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: {
            email: 'pg-test@example.invalid',
            password: 'integration-password',
          },
        });
        const secondCookie = secondLogin.cookies.find(
          (entry) => entry.name === SESSION_COOKIE_NAME,
        );
        expect(secondLogin.statusCode).toBe(200);
        await controlPool!.query(`UPDATE "${schema}".sessions SET expires_at=0 WHERE user_id=$1`, [
          userId,
        ]);
        expect(
          (
            await server.inject({
              method: 'GET',
              url: '/api/auth/session',
              cookies: { [SESSION_COOKIE_NAME]: secondCookie!.value },
            })
          ).statusCode,
        ).toBe(401);

        const expiredToken = await server.authStore.createSession(userId);
        await controlPool!.query(`UPDATE "${schema}".sessions SET expires_at=0 WHERE token=$1`, [
          expiredToken,
        ]);
        await expect(server.authStore.findSession(expiredToken)).resolves.toMatchObject({
          token: expiredToken,
        });
        const unsafeToken = await server.authStore.createSession(userId);
        await controlPool!.query(
          `UPDATE "${schema}".sessions SET expires_at='9007199254740992' WHERE token=$1`,
          [unsafeToken],
        );
        await expect(server.authStore.findSession(unsafeToken)).rejects.toThrow(
          'Invalid PostgreSQL expires_at value.',
        );

        if (server.databaseBackend.backend !== 'postgres') {
          throw new Error('PostgreSQL fixture did not resolve.');
        }
        const backend = server.databaseBackend;
        const probe = backend.probe;
        backend.probe = async () => {
          throw new Error('synthetic probe failure');
        };
        expect((await server.inject('/health-check')).statusCode).toBe(503);
        backend.probe = probe;
      } finally {
        await server.close();
        if (previousSecret === undefined) {
          delete process.env.SESSION_COOKIE_SECRET;
        } else {
          process.env.SESSION_COOKIE_SECRET = previousSecret;
        }
      }
    }, 20_000);

    it('bounds pool size, times out pg_sleep, destroys the timed-out connection, and recovers', async () => {
      const database = new PostgresDatabase(scopedUrl, 1);
      try {
        await expect(database.query('SELECT pg_sleep(3)')).rejects.toThrow(/timeout/i);
        await expect(database.probe()).resolves.toBeUndefined();
        expect(database.pool.options.max).toBe(1);
        expect(POSTGRES_QUERY_TIMEOUT_MS).toBeLessThan(3_000);
      } finally {
        await database.close();
      }
      await expect(database.probe()).rejects.toThrow('PostgreSQL database is closed.');
    }, 10_000);

    it('closes the pool after a failed startup probe and permits Fastify teardown', async () => {
      const invalidUrl = new URL(scopedUrl);
      invalidUrl.username = 'invalid_phase2_user';
      invalidUrl.password = 'invalid_phase2_password';
      const server = Fastify();
      server.register(databasePlugin, {
        project: {
          projectId: 'postgres-startup-failure',
          database: {
            backend: 'postgres',
            connectionString: invalidUrl.toString(),
            seedInitialUser: false,
          },
        },
      });
      await expect(server.ready()).rejects.toThrow('PostgreSQL database startup probe failed.');
      await expect(server.close()).resolves.toBeUndefined();
    }, 8_000);

    it('times out pool acquisition while all configured connections are checked out', async () => {
      const database = new PostgresDatabase(scopedUrl, 1);
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const occupying = database.withClient(async () => held);
      try {
        await new Promise((resolve) => setTimeout(resolve, 100));
        await expect(database.probe()).rejects.toThrow(/timeout/i);
      } finally {
        release();
        await occupying;
        await database.close();
      }
    }, 8_000);
  },
);
