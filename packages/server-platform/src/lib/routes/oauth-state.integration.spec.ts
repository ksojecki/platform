import { describe, expect, it } from 'vitest';
import { createServer, startOAuthFlow } from './oauth.spec.helpers';
import { OAUTH_STATE_COOKIE_NAME } from './oauth-state-cookie';

describe.skipIf(!process.env.SERVER_PLATFORM_POSTGRES_TEST_URL)('oauth state binding', () => {
  it('does not return the PKCE code verifier from the authorization endpoint', async () => {
    const server = await createServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/authorize/google',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).not.toHaveProperty('codeVerifier');
    const stateCookie = response.cookies.find((cookie) => cookie.name === OAUTH_STATE_COOKIE_NAME);
    expect(stateCookie).toMatchObject({ httpOnly: true });
    expect(stateCookie?.sameSite?.toLowerCase()).toBe('lax');

    await server.close();
  });

  it('rejects a callback whose state is not bound to the browser cookie and keeps the state usable', async () => {
    const server = await createServer();
    const flow = await startOAuthFlow(server, '/api/auth/oauth/authorize/google');

    const missingCookieResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/callback/google',
      payload: { code: 'oauth-code-missing-cookie', state: flow.state },
    });
    expect(missingCookieResponse.statusCode).toBe(401);

    const otherFlow = await startOAuthFlow(server, '/api/auth/oauth/authorize/google');
    const mismatchResponse = await server.inject({
      method: 'GET',
      url: `/api/auth/oauth/callback/google?code=oauth-code-mismatch&state=${flow.state}`,
      cookies: otherFlow.cookies,
    });
    expect(mismatchResponse.statusCode).toBe(401);
    expect(mismatchResponse.json()).toEqual({
      message: 'OAuth callback failed: Invalid or expired OAuth state.',
    });

    const legitimateResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/callback/google',
      payload: { code: 'oauth-code-legitimate', state: flow.state },
      cookies: flow.cookies,
    });
    expect(legitimateResponse.statusCode).toBe(200);

    await server.close();
  });

  it('accepts each OAuth state only once', async () => {
    const server = await createServer();
    const flow = await startOAuthFlow(server, '/api/auth/oauth/authorize/google');

    const firstResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/callback/google',
      payload: { code: 'oauth-code-first', state: flow.state },
      cookies: flow.cookies,
    });
    expect(firstResponse.statusCode).toBe(200);

    const replayResponse = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/callback/google',
      payload: { code: 'oauth-code-replay', state: flow.state },
      cookies: flow.cookies,
    });
    expect(replayResponse.statusCode).toBe(401);

    await server.close();
  });

  it('refuses to link an existing account by an unverified provider email and keeps the account unchanged', async () => {
    const server = await createServer(
      { allowRegistration: true, allowOAuthAutoProvisioning: true },
      false,
    );
    const existingUser = await server.authStore.createUser(
      'oauth-google@example.test',
      'Existing',
      'Account',
      'secret123',
    );
    const flow = await startOAuthFlow(server, '/api/auth/oauth/authorize/google');

    const response = await server.inject({
      method: 'POST',
      url: '/api/auth/oauth/callback/google',
      payload: { code: 'oauth-code-unverified', state: flow.state },
      cookies: flow.cookies,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({
      message: 'OAuth callback failed: OAuth email must be verified to link an existing account.',
    });
    expect(
      await server.authStore.findUserByOAuthProvider('google', 'google-user-1'),
    ).toBeUndefined();
    expect((await server.authStore.findUserByEmail('oauth-google@example.test'))?.id).toBe(
      existingUser.id,
    );

    await server.close();
  });
});
