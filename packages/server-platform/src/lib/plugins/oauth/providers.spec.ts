import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOAuthConfigs } from './providers';

const oauthKeys = [
  'OAUTH_GOOGLE_CLIENT_ID',
  'OAUTH_GOOGLE_CLIENT_SECRET',
  'OAUTH_APPLE_CLIENT_ID',
  'OAUTH_APPLE_CLIENT_SECRET',
  'OAUTH_APPLE_TEAM_ID',
  'OAUTH_FACEBOOK_CLIENT_ID',
  'OAUTH_FACEBOOK_CLIENT_SECRET',
  'OAUTH_POCKETID_ISSUER',
  'OAUTH_POCKETID_CLIENT_ID',
  'OAUTH_POCKETID_CLIENT_SECRET',
] as const;

function stubAllCredentials() {
  for (const key of oauthKeys) {
    vi.stubEnv(key, `${key.toLowerCase()}-value`);
  }
}

afterEach(() => vi.unstubAllEnvs());

describe('createOAuthConfigs', () => {
  it('disables providers when credentials are missing, partial, or whitespace-only', () => {
    for (const key of oauthKeys) {
      vi.stubEnv(key, '');
    }
    expect(createOAuthConfigs().size).toBe(0);

    vi.stubEnv('OAUTH_GOOGLE_CLIENT_ID', 'google-id');
    vi.stubEnv('OAUTH_GOOGLE_CLIENT_SECRET', '   ');
    vi.stubEnv('OAUTH_APPLE_CLIENT_ID', 'apple-id');
    vi.stubEnv('OAUTH_APPLE_CLIENT_SECRET', 'apple-secret');
    vi.stubEnv('OAUTH_APPLE_TEAM_ID', '');
    vi.stubEnv('OAUTH_FACEBOOK_CLIENT_ID', 'facebook-id');
    vi.stubEnv('OAUTH_FACEBOOK_CLIENT_SECRET', 'facebook-secret');

    expect([...createOAuthConfigs().keys()]).toEqual(['facebook']);
  });

  it('enables all providers only when each complete credential set is present', () => {
    vi.stubEnv('OAUTH_GOOGLE_CLIENT_ID', ' google-id ');
    vi.stubEnv('OAUTH_GOOGLE_CLIENT_SECRET', ' google-secret ');
    vi.stubEnv('OAUTH_APPLE_CLIENT_ID', 'apple-id');
    vi.stubEnv('OAUTH_APPLE_CLIENT_SECRET', 'apple-secret');
    vi.stubEnv('OAUTH_APPLE_TEAM_ID', 'team-id');
    vi.stubEnv('OAUTH_FACEBOOK_CLIENT_ID', 'facebook-id');
    vi.stubEnv('OAUTH_FACEBOOK_CLIENT_SECRET', 'facebook-secret');
    vi.stubEnv('OAUTH_POCKETID_ISSUER', 'https://id.example.com');
    vi.stubEnv('OAUTH_POCKETID_CLIENT_ID', 'pocketid-id');
    vi.stubEnv('OAUTH_POCKETID_CLIENT_SECRET', 'pocketid-secret');

    const configs = createOAuthConfigs();
    expect([...configs.keys()]).toEqual(['google', 'apple', 'facebook', 'pocketid']);
    expect(configs.get('google')?.clientId).toBe(' google-id ');
  });

  it('keeps only the providers listed in OAUTH_PROVIDERS', () => {
    stubAllCredentials();
    vi.stubEnv('OAUTH_PROVIDERS', ' Google , facebook ');

    expect([...createOAuthConfigs().keys()]).toEqual(['google', 'facebook']);
  });

  it('turns every provider off for an OAUTH_PROVIDERS of none or an empty value', () => {
    stubAllCredentials();
    for (const value of ['none', '', ' ']) {
      vi.stubEnv('OAUTH_PROVIDERS', value);
      expect(createOAuthConfigs().size).toBe(0);
    }
  });

  it('derives Pocket ID endpoints from the issuer and needs all three values', () => {
    vi.stubEnv('OAUTH_REDIRECT_BASE_URL', 'https://demo-stg.example.com');
    vi.stubEnv('OAUTH_POCKETID_ISSUER', 'https://id.example.com/');
    vi.stubEnv('OAUTH_POCKETID_CLIENT_ID', 'web-staging');
    vi.stubEnv('OAUTH_POCKETID_CLIENT_SECRET', 'pocketid-secret');
    vi.stubEnv('OAUTH_PROVIDERS', 'pocketid');

    expect(createOAuthConfigs().get('pocketid')).toEqual({
      provider: 'pocketid',
      clientId: 'web-staging',
      clientSecret: 'pocketid-secret',
      authorizationEndpoint: 'https://id.example.com/authorize',
      tokenEndpoint: 'https://id.example.com/api/oidc/token',
      userInfoEndpoint: 'https://id.example.com/api/oidc/userinfo',
      redirectUri: 'https://demo-stg.example.com/auth/oauth/callback/pocketid',
    });

    vi.stubEnv('OAUTH_POCKETID_ISSUER', ' ');
    expect(createOAuthConfigs().size).toBe(0);
  });

  it('rejects unknown names in OAUTH_PROVIDERS', () => {
    vi.stubEnv('OAUTH_PROVIDERS', 'google,github');

    expect(() => createOAuthConfigs()).toThrow('OAUTH_PROVIDERS has unknown providers: github');
  });
});
