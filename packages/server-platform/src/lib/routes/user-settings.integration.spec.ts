import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import sessionPlugin from '../plugins/session';
import { SESSION_COOKIE_NAME } from '../plugins/session/types';
import { registerPostgresTestDatabase } from '../plugins/database/postgres-test-helper.test-utils';
import authRoutes from './auth';
import userSettingsRoutes from './user-settings';

describe.skipIf(!process.env.SERVER_PLATFORM_POSTGRES_TEST_URL)('user settings routes', () => {
  it('persists selected language for authenticated user', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);

    authRoutes(server);
    userSettingsRoutes(server);

    const loginResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        email: 'admin@example.test',
        password: 'admin1234',
      },
    });

    const sessionCookie = loginResponse.cookies.find(
      (cookie) => cookie.name === SESSION_COOKIE_NAME,
    );

    const languageResponse = await server.inject({
      method: 'POST',
      url: '/api/user-settings/language',
      cookies: {
        [SESSION_COOKIE_NAME]: sessionCookie?.value ?? '',
      },
      payload: {
        language: 'pl',
      },
    });

    expect(languageResponse.statusCode).toBe(204);
    expect(await server.userSettingsStore.getUserPreferredLanguage('initial-admin-user')).toBe(
      'pl',
    );

    await server.close();
  });

  it('returns unauthorized when updating language without a session cookie', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);

    userSettingsRoutes(server);

    const response = await server.inject({
      method: 'POST',
      url: '/api/user-settings/language',
      payload: {
        language: 'pl',
      },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ message: 'Not authenticated.' });

    await server.close();
  });
});
