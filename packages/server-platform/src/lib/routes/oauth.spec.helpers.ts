import Fastify from 'fastify';
import { expect } from 'vitest';
import type { OAuthProviderType } from '@ksojecki/platform-shared';
import { registerPostgresTestDatabase } from '../plugins/database/postgres-test-helper.test-utils';
import type { OAuthService } from '../plugins/oauth/types';
import sessionPlugin from '../plugins/session';
import { SESSION_COOKIE_NAME } from '../plugins/session/types';
import authRoutes from './auth';
import oauthRoutes from './oauth';
import { OAUTH_STATE_COOKIE_NAME } from './oauth-state-cookie';

function createOAuthService(emailVerified: boolean): OAuthService {
  return {
    generateAuthorizationUrl(provider, state) {
      return `https://oauth.example/${provider}?state=${state}`;
    },
    async exchangeCodeForToken(provider, code) {
      return {
        accessToken: `${provider}-${code}-access-token`,
        refreshToken: `${provider}-${code}-refresh-token`,
        expiresIn: 3600,
        idToken: null,
      };
    },
    async getUserInfo(provider) {
      const userByProvider: Record<
        OAuthProviderType,
        { id: string; email: string; name: string; surname: string }
      > = {
        google: {
          id: 'google-user-1',
          email: 'oauth-google@example.test',
          name: 'Google',
          surname: 'OAuth User',
        },
        apple: {
          id: 'apple-user-1',
          email: 'oauth-apple@example.test',
          name: 'Apple',
          surname: 'OAuth User',
        },
        facebook: {
          id: 'facebook-user-1',
          email: 'oauth-facebook@example.test',
          name: 'Facebook',
          surname: 'OAuth User',
        },
        pocketid: {
          id: 'pocketid-user-1',
          email: 'oauth-pocketid@example.test',
          name: 'Pocket ID',
          surname: 'OAuth User',
        },
      };

      return { ...userByProvider[provider], emailVerified };
    },
  };
}

export async function createServer(
  authPolicy?: {
    allowRegistration: boolean;
    allowOAuthAutoProvisioning: boolean;
  },
  emailVerified = true,
  postLoginRedirectTo?: string,
) {
  const server = Fastify();
  await server.register(sessionPlugin);
  await registerPostgresTestDatabase(server);
  server.decorate('oauth', createOAuthService(emailVerified));
  server.decorate('oauthConfiguredProviders', ['google', 'apple', 'facebook']);

  server.decorate(
    'authPolicy',
    authPolicy ?? {
      allowRegistration: true,
      allowOAuthAutoProvisioning: true,
    },
  );

  await server.register(async (child) => {
    authRoutes(child);
    oauthRoutes(child, { postLoginRedirectTo });
  });

  return server;
}

export async function loginAsInitialAdministrator(
  server: Awaited<ReturnType<typeof createServer>>,
) {
  const loginResponse = await server.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: {
      email: 'admin@example.test',
      password: 'admin1234',
    },
  });

  const sessionCookie = loginResponse.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME);

  expect(loginResponse.statusCode).toBe(200);
  expect(sessionCookie?.value).toBeDefined();

  return sessionCookie?.value ?? '';
}

/** Starts an OAuth flow and returns the state plus the browser-bound state cookie the callback must present. */
export async function startOAuthFlow(
  server: Awaited<ReturnType<typeof createServer>>,
  url: string,
  sessionToken?: string,
  redirectTo?: string,
) {
  const response = await server.inject({
    method: 'POST',
    url,
    payload: redirectTo === undefined ? undefined : { redirectTo },
    cookies: sessionToken === undefined ? undefined : { [SESSION_COOKIE_NAME]: sessionToken },
  });
  const stateCookie = response.cookies.find((cookie) => cookie.name === OAUTH_STATE_COOKIE_NAME);

  expect(response.statusCode).toBe(200);

  return {
    state: response.json<{ state: string }>().state,
    cookies: { [OAUTH_STATE_COOKIE_NAME]: stateCookie?.value ?? '' },
  };
}
