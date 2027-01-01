import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { describe, expect, it } from 'vitest';
import type { OAuthService } from '../plugins/oauth/types';
import sessionPlugin from '../plugins/session';
import type { AuthStoreSession, OAuthStateRecord } from '../plugins/database/types';
import oauthRoutes from './oauth';
import { OAUTH_STATE_COOKIE_NAME } from './oauth-state-cookie';
import { getOAuthErrorStatusCode } from './oauth-flow';

const oauthService: OAuthService = {
  generateAuthorizationUrl: (provider, state) => `https://oauth.example/${provider}?state=${state}`,
  async exchangeCodeForToken() {
    return { accessToken: 'access-token', refreshToken: null, expiresIn: 3600, idToken: null };
  },
  async getUserInfo() {
    return {
      id: 'google-1',
      email: 'owner@example.com',
      emailVerified: true,
      name: 'Owner',
      surname: 'Example',
    };
  },
};

/** In-memory stand-in for the PostgreSQL OAuth state table, with the same single-use semantics. */
function createFakeAuthStore() {
  const states = new Map<string, OAuthStateRecord>();
  const session: AuthStoreSession = {
    token: 'session-token',
    userId: 'user-1',
    expiresAt: Date.now() + 60_000,
    userEmail: 'owner@example.com',
    userName: 'Owner',
    userSurname: 'Example',
    userDisplayName: 'Owner Example',
    userAvatarUrl: null,
    userRole: 'user',
  };

  const authStore = {
    async createOAuthState(input: OAuthStateRecord) {
      states.set(input.state, input);
    },
    async consumeOAuthState(state: string, now: number) {
      const record = states.get(state);
      states.delete(state);
      return record !== undefined && record.expiresAt > now ? record : undefined;
    },
    async findOrCreateUserByOAuth() {
      return {
        id: 'user-1',
        email: 'owner@example.com',
        name: 'Owner',
        surname: 'Example',
        displayName: 'Owner Example',
        role: 'user' as const,
        passwordHash: '',
      };
    },
    async linkOAuthProvider() {},
    async findUserByOAuthProvider() {
      return undefined;
    },
    async findUserByEmail() {
      return undefined;
    },
    async createSession() {
      return session.token;
    },
    async findSession() {
      return session;
    },
    async deleteSession() {},
  };

  return { authStore, states };
}

async function createRouteServer() {
  const server = Fastify();
  const { authStore, states } = createFakeAuthStore();
  await server.register(sessionPlugin);
  server.decorate('authStore', authStore as never);
  server.decorate('oauth', oauthService);
  server.decorate('oauthConfiguredProviders', ['google']);
  server.decorate('authPolicy', { allowRegistration: true, allowOAuthAutoProvisioning: true });
  await server.register(async (child: FastifyInstance) => {
    oauthRoutes(child);
  });
  return { server, states };
}

async function authorize(server: FastifyInstance): Promise<{ state: string; cookie: string }> {
  const response = await server.inject({ method: 'POST', url: '/api/auth/oauth/authorize/google' });
  const cookie = response.cookies.find((item) => item.name === OAUTH_STATE_COOKIE_NAME);

  expect(response.statusCode).toBe(200);
  return { state: response.json<{ state: string }>().state, cookie: cookie?.value ?? '' };
}

function callback(server: FastifyInstance, state: string, cookie?: string) {
  return server.inject({
    method: 'POST',
    url: '/api/auth/oauth/callback/google',
    payload: { code: 'code', state },
    cookies: cookie === undefined ? undefined : { [OAUTH_STATE_COOKIE_NAME]: cookie },
  });
}

describe('OAuth state binding', () => {
  it('omits the PKCE verifier and sets an HttpOnly, Lax state cookie', async () => {
    const { server } = await createRouteServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/authorize/google',
    });
    const cookie = response.cookies.find((item) => item.name === OAUTH_STATE_COOKIE_NAME);

    expect(response.json()).not.toHaveProperty('codeVerifier');
    expect(cookie).toMatchObject({ httpOnly: true });
    expect(cookie?.sameSite?.toLowerCase()).toBe('lax');

    await server.close();
  });

  it('rejects a callback without the state cookie and leaves the state unconsumed', async () => {
    const { server, states } = await createRouteServer();
    const { state } = await authorize(server);

    const response = await callback(server, state);

    expect(response.statusCode).toBe(401);
    expect(states.has(state)).toBe(true);

    await server.close();
  });

  it('rejects a state cookie that belongs to a different flow', async () => {
    const { server } = await createRouteServer();
    const first = await authorize(server);
    const second = await authorize(server);

    const response = await callback(server, first.state, second.cookie);

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      message: 'OAuth callback failed: Invalid or expired OAuth state.',
    });

    await server.close();
  });

  it('accepts a bound state once and rejects its replay', async () => {
    const { server, states } = await createRouteServer();
    const { state, cookie } = await authorize(server);

    const first = await callback(server, state, cookie);
    expect(first.statusCode).toBe(200);
    expect(states.has(state)).toBe(false);

    const replay = await callback(server, state, cookie);
    expect(replay.statusCode).toBe(401);

    await server.close();
  });
});

describe('getOAuthErrorStatusCode', () => {
  it('maps an unverified provider email to 403', () => {
    expect(
      getOAuthErrorStatusCode(
        new Error('OAuth email must be verified to link an existing account.'),
      ),
    ).toBe(403);
    expect(
      getOAuthErrorStatusCode(new Error('OAuth email must be verified to create an account.')),
    ).toBe(403);
  });
});
