import type { OAuthProviderType } from '@ksojecki/platform-shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOAuthService } from './service';
import type { OAuthConfig } from './types';

function createConfig(provider: OAuthProviderType): OAuthConfig {
  return {
    provider,
    clientId: `${provider}-client`,
    clientSecret: `${provider}-secret`,
    authorizationEndpoint: `https://${provider}.example/authorize`,
    tokenEndpoint: `https://${provider}.example/token`,
    userInfoEndpoint: `https://${provider}.example/userinfo`,
    redirectUri: `https://app.example/callback/${provider}`,
  };
}

const configs = new Map<OAuthProviderType, OAuthConfig>([
  ['google', createConfig('google')],
  ['apple', createConfig('apple')],
  ['facebook', createConfig('facebook')],
  ['pocketid', createConfig('pocketid')],
]);

function createIdToken(claims: Record<string, unknown>): string {
  return `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;
}

function stubJsonResponse(body: Record<string, unknown>): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    ),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OAuth provider email verification', () => {
  it('reads the Google email_verified claim', async () => {
    stubJsonResponse({ sub: 'google-1', email: 'Owner@Example.com', email_verified: true });
    const service = createOAuthService(configs);

    await expect(service.getUserInfo('google', 'access-token', null)).resolves.toMatchObject({
      id: 'google-1',
      emailVerified: true,
    });

    stubJsonResponse({ sub: 'google-2', email: 'owner@example.com', email_verified: false });
    await expect(service.getUserInfo('google', 'access-token', null)).resolves.toMatchObject({
      emailVerified: false,
    });
  });

  it('accepts Apple email_verified as a boolean or as the string "true"', async () => {
    const service = createOAuthService(configs);

    const booleanClaim = await service.getUserInfo(
      'apple',
      'access-token',
      createIdToken({ sub: 'apple-1', email: 'owner@example.com', email_verified: true }),
    );
    const stringClaim = await service.getUserInfo(
      'apple',
      'access-token',
      createIdToken({ sub: 'apple-2', email: 'owner@example.com', email_verified: 'true' }),
    );
    const falseClaim = await service.getUserInfo(
      'apple',
      'access-token',
      createIdToken({ sub: 'apple-3', email: 'owner@example.com', email_verified: 'false' }),
    );
    const missingClaim = await service.getUserInfo(
      'apple',
      'access-token',
      createIdToken({ sub: 'apple-4', email: 'owner@example.com' }),
    );

    expect(booleanClaim.emailVerified).toBe(true);
    expect(stringClaim.emailVerified).toBe(true);
    expect(falseClaim.emailVerified).toBe(false);
    expect(missingClaim.emailVerified).toBe(false);
  });

  it('reads Pocket ID userinfo claims', async () => {
    stubJsonResponse({
      sub: 'pocketid-1',
      email: 'owner@example.com',
      email_verified: true,
      given_name: 'Owner',
      family_name: 'Example',
    });

    await expect(
      createOAuthService(configs).getUserInfo('pocketid', 'access-token', null),
    ).resolves.toMatchObject({
      id: 'pocketid-1',
      email: 'owner@example.com',
      emailVerified: true,
      name: 'Owner',
      surname: 'Example',
    });
  });

  it('asks Pocket ID for OIDC scopes with a PKCE challenge', () => {
    const url = new URL(
      createOAuthService(configs).generateAuthorizationUrl('pocketid', 'state-1', 'challenge-1'),
    );

    expect(url.origin + url.pathname).toBe('https://pocketid.example/authorize');
    expect(url.searchParams.get('scope')).toBe('openid profile email');
    expect(url.searchParams.get('code_challenge')).toBe('challenge-1');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe('https://app.example/callback/pocketid');
  });

  it('exchanges a Pocket ID code with the client secret and PKCE verifier', async () => {
    const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(
      async () =>
        new Response(JSON.stringify({ access_token: 'access-token', id_token: 'id-token' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      createOAuthService(configs).exchangeCodeForToken('pocketid', 'code-1', 'verifier-1'),
    ).resolves.toMatchObject({ accessToken: 'access-token', idToken: 'id-token' });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://pocketid.example/token');
    const body = new URLSearchParams(String(init?.body));
    expect(Object.fromEntries(body)).toEqual({
      grant_type: 'authorization_code',
      code: 'code-1',
      client_id: 'pocketid-client',
      client_secret: 'pocketid-secret',
      redirect_uri: 'https://app.example/callback/pocketid',
      code_verifier: 'verifier-1',
    });
  });

  it('never marks a Facebook email as verified', async () => {
    stubJsonResponse({ id: 'facebook-1', email: 'owner@example.com', name: 'Owner Example' });

    await expect(
      createOAuthService(configs).getUserInfo('facebook', 'access-token', null),
    ).resolves.toMatchObject({ id: 'facebook-1', emailVerified: false });
  });

  it('bounds every provider request with a timeout signal', async () => {
    const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(
      async () =>
        new Response(
          JSON.stringify({
            access_token: 'access-token',
            id: 'user-1',
            sub: 'user-1',
            email: 'owner@example.com',
            email_verified: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const service = createOAuthService(configs);

    await service.exchangeCodeForToken('google', 'code', 'verifier');
    await service.getUserInfo('google', 'access-token', null);
    await service.getUserInfo('facebook', 'access-token', null);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });
});
