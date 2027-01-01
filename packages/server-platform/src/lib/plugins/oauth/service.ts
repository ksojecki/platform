import type { OAuthProviderType, OAuthUserInfo } from '@ksojecki/platform-shared';
import type { OAuthConfig, OAuthService, ProviderTokenResponse } from './types';
import {
  buildOAuthUserInfo,
  decodeJwtPayload,
  normalizeValue,
  parseEmailVerified,
} from './userInfo';

const OAUTH_REQUEST_TIMEOUT_MS = 10_000;

function applyAuthorizationParams(
  params: URLSearchParams,
  provider: OAuthProviderType,
  codeChallenge: string,
): void {
  if (provider === 'google' || provider === 'pocketid') {
    params.set('scope', 'openid profile email');
    params.set('code_challenge', codeChallenge);
    params.set('code_challenge_method', 'S256');
    return;
  }

  if (provider === 'apple') {
    params.set('scope', 'openid profile email');
    params.set('response_mode', 'form_post');
    params.set('code_challenge', codeChallenge);
    params.set('code_challenge_method', 'S256');
    return;
  }

  params.set('scope', 'email public_profile');
}

function buildAuthorizationUrl(
  configs: Map<OAuthProviderType, OAuthConfig>,
  provider: OAuthProviderType,
  state: string,
  codeChallenge: string,
): string {
  const config = getProviderConfig(configs, provider);
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    state,
  });

  applyAuthorizationParams(params, provider, codeChallenge);

  return `${config.authorizationEndpoint}?${params.toString()}`;
}

async function exchangeCodeForToken(
  configs: Map<OAuthProviderType, OAuthConfig>,
  provider: OAuthProviderType,
  code: string,
  codeVerifier: string,
): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  idToken: string | null;
}> {
  const config = getProviderConfig(configs, provider);
  const body: Record<string, string> = {
    grant_type: 'authorization_code',
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
  };

  if (provider !== 'facebook') {
    body.code_verifier = codeVerifier;
  }

  const response = await fetch(config.tokenEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(OAUTH_REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errorData = await response.text();
    throw new Error(`Failed to exchange code for token: ${String(response.status)} ${errorData}`);
  }

  const data = await parseProviderTokenResponse(response);

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresIn: data.expires_in || 3600,
    idToken: data.id_token ?? null,
  };
}

async function getUserInfo(
  configs: Map<OAuthProviderType, OAuthConfig>,
  provider: OAuthProviderType,
  accessToken: string,
  idToken: string | null | undefined,
): Promise<OAuthUserInfo> {
  const config = getProviderConfig(configs, provider);

  if (provider === 'google' || provider === 'pocketid') {
    return fetchOidcUserInfo(config, accessToken);
  }

  if (provider === 'apple') {
    if (idToken === null || idToken === undefined || idToken.length === 0) {
      throw new Error('Failed to get user info from apple');
    }

    return mapAppleUserInfo(idToken);
  }

  return fetchFacebookUserInfo(config, accessToken);
}

/**
 * Create OAuth service instance backed by provider configurations.
 */
export function createOAuthService(configs: Map<OAuthProviderType, OAuthConfig>): OAuthService {
  return {
    generateAuthorizationUrl: (provider, state, codeChallenge) =>
      buildAuthorizationUrl(configs, provider, state, codeChallenge),
    exchangeCodeForToken: (provider, code, codeVerifier) =>
      exchangeCodeForToken(configs, provider, code, codeVerifier),
    getUserInfo: (provider, accessToken, idToken) =>
      getUserInfo(configs, provider, accessToken, idToken),
  };
}

/** Standard OIDC userinfo claims, used by Google and Pocket ID. */
async function fetchOidcUserInfo(config: OAuthConfig, accessToken: string): Promise<OAuthUserInfo> {
  const response = await fetch(config.userInfoEndpoint, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    signal: AbortSignal.timeout(OAUTH_REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Failed to get user info from ${config.provider}`);
  }

  const data = await response.json();

  if (!isRecord(data)) {
    throw new Error(`Failed to get user info from ${config.provider}`);
  }

  return buildOAuthUserInfo({
    id: normalizeValue(data.sub) || normalizeValue(data.id),
    email: normalizeValue(data.email),
    emailVerified: parseEmailVerified(data.email_verified),
    name: normalizeValue(data.given_name),
    surname: normalizeValue(data.family_name),
    displayName: normalizeValue(data.name),
    picture: normalizeValue(data.picture) || undefined,
  });
}

function mapAppleUserInfo(idToken: string): OAuthUserInfo {
  const data = decodeJwtPayload(idToken);

  return buildOAuthUserInfo({
    id: normalizeValue(data.sub),
    email: normalizeValue(data.email),
    emailVerified: parseEmailVerified(data.email_verified),
    name: normalizeValue(data.given_name),
    surname: normalizeValue(data.family_name),
    displayName: normalizeValue(data.name),
  });
}

async function fetchFacebookUserInfo(
  config: OAuthConfig,
  accessToken: string,
): Promise<OAuthUserInfo> {
  const accessTokenParam = encodeURIComponent(accessToken);
  const response = await fetch(
    `${config.userInfoEndpoint}?fields=id,first_name,last_name,name,email,picture&access_token=${accessTokenParam}`,
    { signal: AbortSignal.timeout(OAUTH_REQUEST_TIMEOUT_MS) },
  );

  if (!response.ok) {
    throw new Error('Failed to get user info from Facebook');
  }

  const data = await response.json();

  if (!isRecord(data)) {
    throw new Error('Failed to get user info from Facebook');
  }

  return buildOAuthUserInfo({
    id: normalizeValue(data.id),
    email: normalizeValue(data.email),
    // Facebook's Graph API does not expose a verification flag for the email address.
    emailVerified: false,
    name: normalizeValue(data.first_name),
    surname: normalizeValue(data.last_name),
    displayName: normalizeValue(data.name),
    picture: normalizeValue(getFacebookPictureUrl(data)) || undefined,
  });
}

function getProviderConfig(
  configs: Map<OAuthProviderType, OAuthConfig>,
  provider: OAuthProviderType,
): OAuthConfig {
  const config = configs.get(provider);

  if (config === undefined) {
    throw new Error(`OAuth provider ${provider} is not configured`);
  }

  return config;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function getFacebookPictureUrl(data: Record<string, unknown>): unknown {
  const picture = data.picture;

  if (!isRecord(picture)) {
    return undefined;
  }

  const pictureData = picture.data;

  if (!isRecord(pictureData)) {
    return undefined;
  }

  return pictureData.url;
}

async function parseProviderTokenResponse(response: Response): Promise<ProviderTokenResponse> {
  const value = await response.json();

  if (!isProviderTokenResponse(value)) {
    throw new Error('Failed to parse OAuth provider token response.');
  }

  return value;
}

function isProviderTokenResponse(value: unknown): value is ProviderTokenResponse {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.access_token === 'string' &&
    (value.refresh_token === undefined || typeof value.refresh_token === 'string') &&
    (value.expires_in === undefined || typeof value.expires_in === 'number') &&
    (value.id_token === undefined || typeof value.id_token === 'string')
  );
}
