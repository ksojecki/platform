import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import sessionPlugin from './index';
import { SESSION_COOKIE_NAME } from './types';
import { registerPostgresTestDatabase } from '../database/postgres-test-helper.test-utils';

describe.skipIf(!process.env.SERVER_PLATFORM_POSTGRES_TEST_URL)('session plugin', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts a session and exposes it through request helpers', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);

    server.post('/start', async (request, reply) => {
      await reply.startSession('initial-admin-user');

      await reply.send({
        hasSession: await request.hasSession(),
        userId: (await request.getSession())?.userId,
      });
    });

    const response = await server.inject({
      method: 'POST',
      url: '/start',
    });

    const sessionCookie = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      hasSession: true,
      userId: 'initial-admin-user',
    });
    expect(sessionCookie?.value).toBeDefined();

    await server.close();
  });

  it('removes an active session from the store', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);

    server.post('/start', async (_request, reply) => {
      await reply.startSession('initial-admin-user');
      await reply.status(204).send();
    });

    server.post('/remove', async (_request, reply) => {
      await reply.removeSession();
      await reply.status(204).send();
    });

    const startResponse = await server.inject({
      method: 'POST',
      url: '/start',
    });
    const sessionCookie = startResponse.cookies.find(
      (cookie) => cookie.name === SESSION_COOKIE_NAME,
    );

    const sessionToken = sessionCookie?.value;

    expect(sessionToken).toBeDefined();
    expect(await server.authStore.findSession(sessionToken ?? '')).toBeDefined();

    const removeResponse = await server.inject({
      method: 'POST',
      url: '/remove',
      cookies: {
        [SESSION_COOKIE_NAME]: sessionToken ?? '',
      },
    });

    expect(removeResponse.statusCode).toBe(204);
    expect(await server.authStore.findSession(sessionToken ?? '')).toBeUndefined();

    await server.close();
  });

  it('returns unauthorized when the session cookie is missing', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);

    server.get(
      '/protected',
      {
        preHandler: server.requireAuthenticatedSession,
      },
      async (request, reply) => {
        await reply.send({ userId: request.authenticatedSession?.userId });
      },
    );

    const response = await server.inject({
      method: 'GET',
      url: '/protected',
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ message: 'Not authenticated.' });

    await server.close();
  });

  it('waits for an asynchronous session lookup before allowing a protected request', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);

    server.post('/start', async (_request, reply) => {
      await reply.startSession('initial-admin-user');
      await reply.status(204).send();
    });

    server.get(
      '/protected',
      { preHandler: server.requireAuthenticatedSession },
      async (request, reply) => {
        await reply.send({ userId: request.authenticatedSession?.userId });
      },
    );

    const startResponse = await server.inject({ method: 'POST', url: '/start' });
    const sessionToken = startResponse.cookies.find(
      (cookie) => cookie.name === SESSION_COOKIE_NAME,
    )?.value;
    const findSession = server.authStore.findSession.bind(server.authStore);
    vi.spyOn(server.authStore, 'findSession').mockImplementation(async (token) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return findSession(token);
    });

    const response = await server.inject({
      method: 'GET',
      url: '/protected',
      cookies: { [SESSION_COOKIE_NAME]: sessionToken ?? '' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ userId: 'initial-admin-user' });

    await server.close();
  });

  it('reads the session token through request.getSessionToken()', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);

    server.get('/token', async (request, reply) => {
      await reply.send({ token: request.getSessionToken() });
    });

    const response = await server.inject({
      method: 'GET',
      url: '/token',
      cookies: {
        [SESSION_COOKIE_NAME]: 'session-token-value',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ token: 'session-token-value' });

    await server.close();
  });

  it('deletes expired sessions and returns unauthorized', async () => {
    const server = Fastify();
    await server.register(sessionPlugin);
    await registerPostgresTestDatabase(server);

    server.post('/start', async (_request, reply) => {
      await reply.startSession('initial-admin-user');
      await reply.status(204).send();
    });

    server.get(
      '/protected',
      {
        preHandler: server.requireAuthenticatedSession,
      },
      async (request, reply) => {
        await reply.send({ userId: request.authenticatedSession?.userId });
      },
    );

    const startResponse = await server.inject({
      method: 'POST',
      url: '/start',
    });
    const sessionCookie = startResponse.cookies.find(
      (cookie) => cookie.name === SESSION_COOKIE_NAME,
    );
    const sessionToken = sessionCookie?.value;
    const session = await server.authStore.findSession(sessionToken ?? '');

    if (session === undefined) {
      throw new Error('Expected a session to be created for the test.');
    }

    vi.spyOn(Date, 'now').mockReturnValue(session.expiresAt + 1);

    const response = await server.inject({
      method: 'GET',
      url: '/protected',
      cookies: {
        [SESSION_COOKIE_NAME]: sessionToken ?? '',
      },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ message: 'Not authenticated.' });
    expect(await server.authStore.findSession(sessionToken ?? '')).toBeUndefined();

    await server.close();
  });
});
