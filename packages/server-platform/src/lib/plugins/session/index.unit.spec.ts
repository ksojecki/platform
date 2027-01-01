import Fastify, { type FastifyInstance } from 'fastify';
import { describe, expect, it } from 'vitest';
import type { AuthStore, AuthStoreSession } from '../database/types';
import sessionPlugin from './index';
import { SESSION_COOKIE_NAME } from './types';

const CUSTOM_COOKIE_NAME = 'custom_session';
const USER_ID = 'cookie-name-user';

function createMemoryAuthStore(): AuthStore {
  const sessions = new Map<string, AuthStoreSession>();
  const store = {
    async createSession(userId: string) {
      const token = `token-${sessions.size + 1}`;
      sessions.set(token, {
        token,
        userId,
        expiresAt: Date.now() + 60_000,
        userEmail: 'cookie@example.test',
        userName: 'Cookie',
        userSurname: 'User',
      } as AuthStoreSession);
      return token;
    },
    async findSession(token: string) {
      return sessions.get(token);
    },
    async deleteSession(token: string) {
      sessions.delete(token);
    },
  };
  return store as unknown as AuthStore;
}

async function createSessionServer(cookieName: string | undefined): Promise<FastifyInstance> {
  const server = Fastify();
  server.decorate('authStore', createMemoryAuthStore());
  await server.register(sessionPlugin, { cookieName });
  server.post('/sign-in', async (_request, reply) => {
    await reply.startSession(USER_ID);
    await reply.status(204).send();
  });
  server.get('/whoami', async (request, reply) => {
    await reply.send({ userId: (await request.getSession())?.userId ?? null });
  });
  server.post('/sign-out', async (request, reply) => {
    await reply.removeSession();
    await reply.status(204).send();
  });
  return server;
}

async function signIn(server: FastifyInstance): Promise<string> {
  const response = await server.inject({ method: 'POST', url: '/sign-in' });
  const cookie = response.cookies[0];
  expect(cookie).toBeDefined();
  return cookie!.value;
}

describe('session plugin cookie name', () => {
  it('uses the platform default name when no cookie name is configured', async () => {
    const server = await createSessionServer(undefined);

    const signInResponse = await server.inject({ method: 'POST', url: '/sign-in' });
    const cookie = signInResponse.cookies.find((entry) => entry.name === SESSION_COOKIE_NAME);
    expect(cookie?.value).toBeTruthy();

    const whoami = await server.inject({
      method: 'GET',
      url: '/whoami',
      cookies: { [SESSION_COOKIE_NAME]: cookie!.value },
    });
    expect(whoami.json()).toEqual({ userId: USER_ID });

    const signOut = await server.inject({
      method: 'POST',
      url: '/sign-out',
      cookies: { [SESSION_COOKIE_NAME]: cookie!.value },
    });
    const cleared = signOut.cookies.find((entry) => entry.name === SESSION_COOKIE_NAME);
    expect(cleared?.value).toBe('');

    await server.close();
  });

  it('signs in, reads and signs out through a configured cookie name', async () => {
    const server = await createSessionServer(CUSTOM_COOKIE_NAME);

    const signInResponse = await server.inject({ method: 'POST', url: '/sign-in' });
    const cookie = signInResponse.cookies.find((entry) => entry.name === CUSTOM_COOKIE_NAME);
    expect(cookie?.value).toBeTruthy();
    expect(signInResponse.cookies.some((entry) => entry.name === SESSION_COOKIE_NAME)).toBe(false);

    const whoami = await server.inject({
      method: 'GET',
      url: '/whoami',
      cookies: { [CUSTOM_COOKIE_NAME]: cookie!.value },
    });
    expect(whoami.json()).toEqual({ userId: USER_ID });

    const signOut = await server.inject({
      method: 'POST',
      url: '/sign-out',
      cookies: { [CUSTOM_COOKIE_NAME]: cookie!.value },
    });
    const cleared = signOut.cookies.find((entry) => entry.name === CUSTOM_COOKIE_NAME);
    expect(cleared?.value).toBe('');

    await server.close();
  });

  it('ignores the default-named cookie when a custom name is configured', async () => {
    const server = await createSessionServer(CUSTOM_COOKIE_NAME);
    const token = await signIn(server);

    const whoami = await server.inject({
      method: 'GET',
      url: '/whoami',
      cookies: { [SESSION_COOKIE_NAME]: token },
    });
    expect(whoami.json()).toEqual({ userId: null });

    await server.close();
  });
});
