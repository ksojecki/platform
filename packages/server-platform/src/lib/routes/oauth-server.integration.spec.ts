import { afterEach, describe, expect, it } from 'vitest';
import {
  baseUrl,
  createOAuthTestServer,
  type TestHandle,
} from './oauth-server-test-fixture.test-utils';
import { generatePKCE } from '../plugins/oauth/pkce';
import { OAUTH_ACCESS_TOKEN_PREFIX } from '../plugins/oauth-server/types';
import { loginForAccessTokenTest } from './access-tokens-test-fixture.test-utils';

describe.skipIf(!baseUrl)('OAuth 2.1 authorization server routes', () => {
  const handles: TestHandle[] = [];

  afterEach(async () => {
    const toClean = handles.splice(0, handles.length);
    await Promise.all(toClean.map((h) => h.cleanup()));
  });

  it('does not register OAuth routes when oauthServer is disabled', async () => {
    const handle = await createOAuthTestServer({ enabled: false });
    handles.push(handle);

    const res = await handle.server.inject({
      method: 'GET',
      url: '/.well-known/oauth-authorization-server',
    });
    expect(res.statusCode).toBe(404);
  });

  it('serves RFC 9728 and RFC 8414 discovery metadata using configured publicOrigin', async () => {
    const handle = await createOAuthTestServer({ publicOrigin: 'https://recipes.example.com/' });
    handles.push(handle);

    const resourceRes = await handle.server.inject({
      method: 'GET',
      url: '/.well-known/oauth-protected-resource',
    });
    expect(resourceRes.statusCode).toBe(200);
    expect(resourceRes.json()).toEqual({
      resource: 'https://recipes.example.com',
      authorization_servers: ['https://recipes.example.com'],
      bearer_methods_supported: ['header'],
      scopes_supported: ['read', 'write'],
    });

    const authServerRes = await handle.server.inject({
      method: 'GET',
      url: '/.well-known/oauth-authorization-server',
    });
    expect(authServerRes.statusCode).toBe(200);
    expect(authServerRes.json()).toEqual({
      issuer: 'https://recipes.example.com',
      authorization_endpoint: 'https://recipes.example.com/oauth/authorize',
      token_endpoint: 'https://recipes.example.com/api/oauth/token',
      registration_endpoint: 'https://recipes.example.com/api/oauth/register',
      revocation_endpoint: 'https://recipes.example.com/api/oauth/revoke',
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['read', 'write'],
    });
  });

  it('validates DCR, runs full code -> token -> refresh -> replay revocation -> revoke flow', async () => {
    const handle = await createOAuthTestServer({ publicOrigin: 'https://recipes.example.com' });
    handles.push(handle);
    const { server } = handle;

    const badReg = await server.inject({
      method: 'POST',
      url: '/api/oauth/register',
      payload: {
        client_name: 'Bad',
        redirect_uris: ['http://example.com/callback'],
        token_endpoint_auth_method: 'none',
      },
    });
    expect(badReg.statusCode).toBe(400);

    const regRes = await server.inject({
      method: 'POST',
      url: '/api/oauth/register',
      payload: {
        client_name: 'Claude',
        redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
        token_endpoint_auth_method: 'none',
      },
    });
    expect(regRes.statusCode).toBe(201);
    const registered = regRes.json<{ client_id: string; client_name: string }>();
    expect(registered.client_id).toBeTruthy();

    const cookies = await loginForAccessTokenTest(server, 'user@example.com', 'password1234');
    const pkce = generatePKCE();

    const badClientCtx = await server.inject({
      method: 'GET',
      url: '/api/oauth/authorize/context?client_id=unknown&redirect_uri=https://evil.example/cb&response_type=code&code_challenge=abc&code_challenge_method=S256',
      cookies,
    });
    expect(badClientCtx.statusCode).toBe(400);
    expect(badClientCtx.json<{ canRedirect: boolean }>().canRedirect).toBe(false);

    const plainPkceCtx = await server.inject({
      method: 'GET',
      url: `/api/oauth/authorize/context?client_id=${encodeURIComponent(registered.client_id)}&redirect_uri=${encodeURIComponent('https://claude.ai/api/mcp/auth_callback')}&response_type=code&code_challenge=${encodeURIComponent(pkce.codeChallenge)}&code_challenge_method=plain`,
      cookies,
    });
    expect(plainPkceCtx.statusCode).toBe(400);
    expect(plainPkceCtx.json<{ error: string }>().error).toBe('invalid_request');

    const ctxRes = await server.inject({
      method: 'GET',
      url: `/api/oauth/authorize/context?client_id=${encodeURIComponent(registered.client_id)}&redirect_uri=${encodeURIComponent('https://claude.ai/api/mcp/auth_callback')}&response_type=code&code_challenge=${encodeURIComponent(pkce.codeChallenge)}&code_challenge_method=S256&scope=read%20write&state=st-1`,
      cookies,
    });
    expect(ctxRes.statusCode).toBe(200);
    expect(ctxRes.json()).toEqual({
      clientId: registered.client_id,
      clientName: 'Claude',
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      redirectHost: 'claude.ai',
      scopes: ['read', 'write'],
      state: 'st-1',
    });

    const denyRes = await server.inject({
      method: 'POST',
      url: '/api/oauth/authorize/decision',
      cookies,
      payload: {
        client_id: registered.client_id,
        redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
        response_type: 'code',
        code_challenge: pkce.codeChallenge,
        code_challenge_method: 'S256',
        scope: 'read write',
        state: 'st-1',
        decision: 'deny',
      },
    });
    expect(denyRes.statusCode).toBe(200);
    expect(denyRes.json<{ redirectTo: string }>().redirectTo).toBe(
      'https://claude.ai/api/mcp/auth_callback?error=access_denied&state=st-1',
    );

    const approveRes = await server.inject({
      method: 'POST',
      url: '/api/oauth/authorize/decision',
      cookies,
      payload: {
        client_id: registered.client_id,
        redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
        response_type: 'code',
        code_challenge: pkce.codeChallenge,
        code_challenge_method: 'S256',
        scope: 'read write',
        state: 'st-1',
        decision: 'approve',
      },
    });
    expect(approveRes.statusCode).toBe(200);
    const approveUrl = new URL(approveRes.json<{ redirectTo: string }>().redirectTo);
    const code = approveUrl.searchParams.get('code');
    expect(code).toBeTruthy();
    expect(approveUrl.searchParams.get('state')).toBe('st-1');

    const tokenRes = await server.inject({
      method: 'POST',
      url: '/api/oauth/token',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code!,
        redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
        client_id: registered.client_id,
        code_verifier: pkce.codeVerifier,
      }).toString(),
    });
    expect(tokenRes.statusCode).toBe(200);
    expect(tokenRes.headers['cache-control']).toBe('no-store');
    const tokens = tokenRes.json<{
      access_token: string;
      token_type: string;
      expires_in: number;
      scope: string;
      refresh_token: string;
    }>();
    expect(tokens.access_token.startsWith(OAUTH_ACCESS_TOKEN_PREFIX)).toBe(true);
    expect(tokens.token_type).toBe('Bearer');
    expect(tokens.scope).toBe('read write');

    const reuseCodeRes = await server.inject({
      method: 'POST',
      url: '/api/oauth/token',
      payload: {
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
        client_id: registered.client_id,
        code_verifier: pkce.codeVerifier,
      },
    });
    expect(reuseCodeRes.statusCode).toBe(400);
    expect(reuseCodeRes.json<{ error: string }>().error).toBe('invalid_grant');

    const refreshRes = await server.inject({
      method: 'POST',
      url: '/api/oauth/token',
      payload: {
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token,
        client_id: registered.client_id,
      },
    });
    expect(refreshRes.statusCode).toBe(200);
    const rotated = refreshRes.json<{ access_token: string; refresh_token: string }>();
    expect(rotated.refresh_token).not.toBe(tokens.refresh_token);

    const replayRes = await server.inject({
      method: 'POST',
      url: '/api/oauth/token',
      payload: {
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token,
        client_id: registered.client_id,
      },
    });
    expect(replayRes.statusCode).toBe(400);
    expect(replayRes.json<{ error: string }>().error).toBe('invalid_grant');

    const revokedFollowUp = await server.inject({
      method: 'POST',
      url: '/api/oauth/token',
      payload: {
        grant_type: 'refresh_token',
        refresh_token: rotated.refresh_token,
        client_id: registered.client_id,
      },
    });
    expect(revokedFollowUp.statusCode).toBe(400);

    const revokeRes = await server.inject({
      method: 'POST',
      url: '/api/oauth/revoke',
      payload: { token: rotated.access_token },
    });
    expect(revokeRes.statusCode).toBe(200);
  });
});
