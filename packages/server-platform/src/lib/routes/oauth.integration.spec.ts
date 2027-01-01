import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SESSION_COOKIE_NAME } from '../plugins/session/types';
import { createServer, loginAsInitialAdministrator, startOAuthFlow } from './oauth.spec.helpers';
import { OAUTH_STATE_COOKIE_NAME } from './oauth-state-cookie';

describe.skipIf(!process.env.SERVER_PLATFORM_POSTGRES_TEST_URL)('oauth routes', () => {
  beforeEach(() => {
    process.env.AUTH_INITIAL_USER_EMAIL = 'admin@example.test';
    process.env.AUTH_INITIAL_USER_PASSWORD = 'admin1234';
  });

  afterEach(() => {
    delete process.env.AUTH_INITIAL_USER_EMAIL;
    delete process.env.AUTH_INITIAL_USER_PASSWORD;
  });

  it('reports only configured providers and rejects authorization for disabled providers', async () => {
    const server = await createServer();
    server.oauthConfiguredProviders = ['google'];

    const availableResponse = await server.inject({
      method: 'GET',
      url: '/api/auth/oauth/available-providers',
    });
    expect(availableResponse.statusCode).toBe(200);
    expect(availableResponse.json()).toEqual({ providers: ['google'] });
    expect(availableResponse.body).not.toContain('secret');

    const authorizeResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/authorize/facebook',
    });
    expect(authorizeResponse.statusCode).toBe(400);
    expect(authorizeResponse.json()).toEqual({ message: 'OAuth provider is not configured.' });

    await server.close();
  });

  it('creates an OAuth user with provider first name, surname, and email', async () => {
    const server = await createServer();
    const flow = await startOAuthFlow(server, '/api/auth/oauth/authorize/google');

    const callbackResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/callback/google',
      payload: {
        code: 'oauth-code-profile',
        state: flow.state,
      },
      cookies: flow.cookies,
    });

    expect(callbackResponse.statusCode).toBe(200);

    const sessionCookie = callbackResponse.cookies.find(
      (cookie) => cookie.name === SESSION_COOKIE_NAME,
    );
    expect(sessionCookie?.value).toBeDefined();

    const sessionResponse = await server.inject({
      method: 'GET',
      url: '/api/auth/session',
      cookies: {
        [SESSION_COOKIE_NAME]: sessionCookie?.value ?? '',
      },
    });

    expect(sessionResponse.statusCode).toBe(200);
    expect(sessionResponse.json()).toMatchObject({
      authenticated: true,
      user: {
        email: 'oauth-google@example.test',
        name: 'Google',
        surname: 'OAuth User',
      },
    });

    await server.close();
  });

  it.each([
    ['/categories?x=1', '/categories?x=1'],
    ['//evil.example', '/'],
    ['/\\evil.example', '/'],
    [undefined, '/'],
  ])(
    'redirects from a completed OAuth callback with return path %s to %s',
    async (next, expected) => {
      const server = await createServer(undefined, true, '/');
      try {
        const flow = await startOAuthFlow(
          server,
          '/api/auth/oauth/authorize/google',
          undefined,
          next,
        );
        const response = await server.inject({
          method: 'GET',
          url: `/api/auth/oauth/callback/google?code=synthetic&state=${flow.state}`,
          cookies: flow.cookies,
        });
        expect(response.statusCode).toBe(302);
        const base = process.env.OAUTH_REDIRECT_BASE_URL ?? 'http://localhost:3000';
        expect(response.headers.location).toBe(new URL(expected, base).href);
      } finally {
        await server.close();
      }
    },
  );

  it('blocks unknown OAuth login but allows an existing account when auto-provisioning is disabled', async () => {
    const server = await createServer({
      allowRegistration: true,
      allowOAuthAutoProvisioning: false,
    });

    const unknownFlow = await startOAuthFlow(server, '/api/auth/oauth/authorize/google');

    const unknownCallbackResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/callback/google',
      payload: { code: 'oauth-code-unknown', state: unknownFlow.state },
      cookies: unknownFlow.cookies,
    });

    expect(unknownCallbackResponse.statusCode).toBe(500);
    expect(unknownCallbackResponse.json()).toEqual({
      message: 'OAuth callback failed: OAuth account provisioning is disabled.',
    });
    expect(await server.authStore.findUserByEmail('oauth-google@example.test')).toBeUndefined();

    const existingUser = await server.authStore.createUser(
      'oauth-google@example.test',
      'Existing',
      'Account',
      'secret123',
    );
    const existingFlow = await startOAuthFlow(server, '/api/auth/oauth/authorize/google');

    const existingCallbackResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/callback/google',
      payload: { code: 'oauth-code-existing', state: existingFlow.state },
      cookies: existingFlow.cookies,
    });

    expect(existingCallbackResponse.statusCode).toBe(200);
    expect((await server.authStore.findUserByEmail('oauth-google@example.test'))?.id).toBe(
      existingUser.id,
    );

    await server.close();
  });

  it('returns unauthorized when fetching OAuth providers without a session cookie', async () => {
    const server = await createServer();
    const response = await server.inject({
      method: 'GET',
      url: '/api/auth/oauth/providers',
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ message: 'Not authenticated.' });

    await server.close();
  });

  it('links an OAuth provider to the existing authenticated account', async () => {
    const server = await createServer();
    const sessionToken = await loginAsInitialAdministrator(server);

    const initiateResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/link/google',
      cookies: {
        [SESSION_COOKIE_NAME]: sessionToken,
      },
    });

    expect(initiateResponse.statusCode).toBe(200);
    const initiatePayload = initiateResponse.json<{
      authorizationUrl: string;
      state: string;
    }>();
    expect(initiatePayload.authorizationUrl).toContain('/google?state=');
    const stateCookie = initiateResponse.cookies.find(
      (cookie) => cookie.name === OAUTH_STATE_COOKIE_NAME,
    );

    const callbackResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/callback/google',
      payload: {
        code: 'oauth-code',
        state: initiatePayload.state,
      },
      cookies: {
        [SESSION_COOKIE_NAME]: sessionToken,
        [OAUTH_STATE_COOKIE_NAME]: stateCookie?.value ?? '',
      },
    });

    expect(callbackResponse.statusCode).toBe(200);
    expect(callbackResponse.json()).toEqual({
      intent: 'link',
      redirectTo: '/account',
      message: 'OAuth provider linked.',
    });

    const providersResponse = await server.inject({
      method: 'GET',
      url: '/api/auth/oauth/providers',
      cookies: {
        [SESSION_COOKIE_NAME]: sessionToken,
      },
    });

    expect(providersResponse.statusCode).toBe(200);
    expect(providersResponse.json()).toEqual({
      providers: [
        { provider: 'google', linked: true },
        { provider: 'apple', linked: false },
        { provider: 'facebook', linked: false },
      ],
    });

    await server.close();
  });

  it('returns bad request for an invalid OAuth provider before authentication', async () => {
    const server = await createServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/link/invalid-provider',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ message: 'Invalid OAuth provider.' });

    await server.close();
  });

  it('returns bad request when unlinking an invalid OAuth provider before authentication', async () => {
    const server = await createServer();
    const response = await server.inject({
      method: 'DELETE',
      url: '/api/auth/oauth/link/invalid-provider',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ message: 'Invalid OAuth provider.' });

    await server.close();
  });

  it('unlinks an OAuth provider from the authenticated account', async () => {
    const server = await createServer();
    const sessionToken = await loginAsInitialAdministrator(server);

    const flow = await startOAuthFlow(server, '/api/auth/oauth/link/google', sessionToken);

    const callbackResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/callback/google',
      payload: {
        code: 'oauth-code-unlink',
        state: flow.state,
      },
      cookies: {
        ...flow.cookies,
        [SESSION_COOKIE_NAME]: sessionToken,
      },
    });

    expect(callbackResponse.statusCode).toBe(200);

    const unlinkResponse = await server.inject({
      method: 'DELETE',
      url: '/api/auth/oauth/link/google',
      cookies: {
        [SESSION_COOKIE_NAME]: sessionToken,
      },
    });

    expect(unlinkResponse.statusCode).toBe(200);
    expect(unlinkResponse.json()).toEqual({
      message: 'OAuth provider unlinked.',
    });

    const providersResponse = await server.inject({
      method: 'GET',
      url: '/api/auth/oauth/providers',
      cookies: {
        [SESSION_COOKIE_NAME]: sessionToken,
      },
    });

    expect(providersResponse.statusCode).toBe(200);
    expect(providersResponse.json()).toEqual({
      providers: [
        { provider: 'google', linked: false },
        { provider: 'apple', linked: false },
        { provider: 'facebook', linked: false },
      ],
    });

    await server.close();
  });

  it('rejects linking when the OAuth account is already linked to another user', async () => {
    const server = await createServer();

    const loginFlow = await startOAuthFlow(server, '/api/auth/oauth/authorize/google');

    const oauthLoginCallbackResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/callback/google',
      payload: {
        code: 'oauth-login-code',
        state: loginFlow.state,
      },
      cookies: loginFlow.cookies,
    });

    expect(oauthLoginCallbackResponse.statusCode).toBe(200);

    const sessionToken = await loginAsInitialAdministrator(server);
    const linkFlow = await startOAuthFlow(server, '/api/auth/oauth/link/google', sessionToken);

    const conflictResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/callback/google',
      payload: {
        code: 'oauth-link-code',
        state: linkFlow.state,
      },
      cookies: {
        ...linkFlow.cookies,
        [SESSION_COOKIE_NAME]: sessionToken,
      },
    });

    expect(conflictResponse.statusCode).toBe(409);
    expect(conflictResponse.json()).toEqual({
      message: 'OAuth callback failed: This OAuth account is already linked to another user.',
    });

    await server.close();
  });
});
