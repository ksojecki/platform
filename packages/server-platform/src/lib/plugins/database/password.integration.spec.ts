import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServerPlatform } from '../../createServerPlatform';
import { SESSION_COOKIE_NAME } from '../session/types';
import { applyPostgresMigrations } from './migrations';
import { platformPostgresMigrations } from './platformPostgresMigrations';

const baseUrl = process.env.SERVER_PLATFORM_POSTGRES_TEST_URL;
let schema = '';
let scopedUrl = '';
let controlPool: Pool | undefined;

describe.skipIf(!baseUrl)('PostgreSQL password change integration', () => {
  beforeAll(async () => {
    if (!baseUrl) {
      throw new Error('Set SERVER_PLATFORM_POSTGRES_TEST_URL to run PostgreSQL integration tests.');
    }
    schema = `server_platform_password_${randomUUID().replaceAll('-', '')}`;
    controlPool = new Pool({
      connectionString: baseUrl,
      connectionTimeoutMillis: 2_000,
      query_timeout: 2_000,
      statement_timeout: 2_000,
    });
    await controlPool.query(`CREATE SCHEMA "${schema}"`);
    await applyPostgresMigrations(baseUrl, platformPostgresMigrations, { schema });
    const url = new URL(baseUrl);
    url.searchParams.set('options', `-c search_path=${schema}`);
    scopedUrl = url.toString();
  }, 15_000);

  afterAll(async () => {
    if (controlPool) {
      try {
        await controlPool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await controlPool.end();
      }
    }
  });

  it('persists a password change and accepts the new password on login', async () => {
    const previousSecret = process.env.SESSION_COOKIE_SECRET;
    process.env.SESSION_COOKIE_SECRET = 'postgres-integration-session-secret-000000';
    const server = Fastify();
    try {
      await createServerPlatform(server, {
        project: {
          projectId: 'postgres-password-integration',
          database: { backend: 'postgres', connectionString: scopedUrl, seedInitialUser: false },
        },
      });
      const email = 'pg-password-test@example.invalid';
      const registration = await server.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email, name: 'Password', surname: 'Test', password: 'original-password' },
      });
      expect(registration.statusCode).toBe(201);
      const cookie = registration.cookies.find((entry) => entry.name === SESSION_COOKIE_NAME);
      expect(cookie).toBeDefined();

      const changed = await server.inject({
        method: 'POST',
        url: '/api/auth/password',
        cookies: { [SESSION_COOKIE_NAME]: cookie!.value },
        payload: { currentPassword: 'original-password', newPassword: 'replacement-password' },
      });
      expect(changed.statusCode).toBe(204);

      const oldLogin = await server.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email, password: 'original-password' },
      });
      expect(oldLogin.statusCode).toBe(401);
      const newLogin = await server.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email, password: 'replacement-password' },
      });
      expect(newLogin.statusCode).toBe(200);
    } finally {
      await server.close();
      if (previousSecret === undefined) {
        delete process.env.SESSION_COOKIE_SECRET;
      } else {
        process.env.SESSION_COOKIE_SECRET = previousSecret;
      }
    }
  }, 20_000);
});
