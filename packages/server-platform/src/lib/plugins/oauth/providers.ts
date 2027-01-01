import type { OAuthProviderType } from '@ksojecki/platform-shared';
import type { OAuthConfig } from './types';

function oauthCallbackUrl(provider: OAuthProviderType): string {
  return `${
    process.env.OAUTH_REDIRECT_BASE_URL ?? 'http://localhost:3000'
  }/auth/oauth/callback/${provider}`;
}

function createGoogleConfig(): OAuthConfig | undefined {
  const clientId = process.env.OAUTH_GOOGLE_CLIENT_ID;
  const clientSecret = process.env.OAUTH_GOOGLE_CLIENT_SECRET;
  if (!clientId?.trim() || !clientSecret?.trim()) {
    return undefined;
  }
  return {
    provider: 'google',
    clientId,
    clientSecret,
    authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenEndpoint: 'https://oauth2.googleapis.com/token',
    userInfoEndpoint: 'https://openidconnect.googleapis.com/v1/userinfo',
    redirectUri: oauthCallbackUrl('google'),
  };
}

function createAppleConfig(): OAuthConfig | undefined {
  const clientId = process.env.OAUTH_APPLE_CLIENT_ID;
  const clientSecret = process.env.OAUTH_APPLE_CLIENT_SECRET;
  const teamId = process.env.OAUTH_APPLE_TEAM_ID;
  if (!clientId?.trim() || !clientSecret?.trim() || !teamId?.trim()) {
    return undefined;
  }
  return {
    provider: 'apple',
    clientId,
    clientSecret,
    authorizationEndpoint: 'https://appleid.apple.com/auth/authorize',
    tokenEndpoint: 'https://appleid.apple.com/auth/token',
    userInfoEndpoint: '',
    redirectUri: oauthCallbackUrl('apple'),
  };
}

function createFacebookConfig(): OAuthConfig | undefined {
  const clientId = process.env.OAUTH_FACEBOOK_CLIENT_ID;
  const clientSecret = process.env.OAUTH_FACEBOOK_CLIENT_SECRET;
  if (!clientId?.trim() || !clientSecret?.trim()) {
    return undefined;
  }
  return {
    provider: 'facebook',
    clientId,
    clientSecret,
    authorizationEndpoint: 'https://www.facebook.com/v18.0/dialog/oauth',
    tokenEndpoint: 'https://graph.instagram.com/v18.0/oauth/access_token',
    userInfoEndpoint: 'https://graph.instagram.com/v18.0/me',
    redirectUri: oauthCallbackUrl('facebook'),
  };
}

/**
 * Pocket ID (https://pocket-id.org), a self-hosted OIDC provider. `OAUTH_POCKETID_ISSUER` is the
 * instance URL, for example `https://id.example.com`.
 */
function createPocketIdConfig(): OAuthConfig | undefined {
  const issuer = process.env.OAUTH_POCKETID_ISSUER?.trim().replace(/\/+$/, '');
  const clientId = process.env.OAUTH_POCKETID_CLIENT_ID;
  const clientSecret = process.env.OAUTH_POCKETID_CLIENT_SECRET;
  if (!issuer || !clientId?.trim() || !clientSecret?.trim()) {
    return undefined;
  }
  return {
    provider: 'pocketid',
    clientId,
    clientSecret,
    authorizationEndpoint: `${issuer}/authorize`,
    tokenEndpoint: `${issuer}/api/oidc/token`,
    userInfoEndpoint: `${issuer}/api/oidc/userinfo`,
    redirectUri: oauthCallbackUrl('pocketid'),
  };
}

const OAUTH_PROVIDER_TYPES: readonly OAuthProviderType[] = [
  'google',
  'apple',
  'facebook',
  'pocketid',
];

/**
 * `OAUTH_PROVIDERS` limits sign-in to the listed providers (comma-separated); `none` or an empty
 * value turns OAuth off. Unset keeps every provider that has credentials.
 */
function allowedProviders(): Set<OAuthProviderType> {
  const raw = process.env.OAUTH_PROVIDERS;
  if (raw === undefined) {
    return new Set(OAUTH_PROVIDER_TYPES);
  }
  const names = raw
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name !== '' && name !== 'none');
  const unknown = names.filter((name) => !OAUTH_PROVIDER_TYPES.some((type) => type === name));
  if (unknown.length > 0) {
    throw new Error(
      `OAUTH_PROVIDERS has unknown providers: ${unknown.join(', ')}. Use ${OAUTH_PROVIDER_TYPES.join(', ')} or none.`,
    );
  }
  return new Set(OAUTH_PROVIDER_TYPES.filter((type) => names.includes(type)));
}

/**
 * Build OAuth provider configuration map from environment variables.
 */
export function createOAuthConfigs(): Map<OAuthProviderType, OAuthConfig> {
  const configs: Map<OAuthProviderType, OAuthConfig> = new Map();
  const allowed = allowedProviders();

  for (const config of [
    createGoogleConfig(),
    createAppleConfig(),
    createFacebookConfig(),
    createPocketIdConfig(),
  ]) {
    if (config && allowed.has(config.provider)) {
      configs.set(config.provider, config);
    }
  }

  return configs;
}
