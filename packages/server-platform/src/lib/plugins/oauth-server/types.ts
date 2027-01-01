import type { PersonalAccessTokenScope } from '@ksojecki/platform-shared';
import type { AuthenticatedAccessToken } from '../database/postgresAccessTokens';

export const OAUTH_ACCESS_TOKEN_PREFIX = 'oat_';
export const OAUTH_REFRESH_TOKEN_PREFIX = 'ort_';
export const OAUTH_CODE_TTL_SECONDS = 5 * 60;
export const OAUTH_ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
export const OAUTH_REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
export const OAUTH_MAX_CLIENTS = 100;
/** Clients younger than this are never pruned at the cap, so a registration can finish consent. */
export const OAUTH_CLIENT_PRUNE_GRACE_SECONDS = 60 * 60;

export interface OAuthServerConfig {
  enabled: boolean;
  /** Optional explicit public origin (defaults to `process.env.PUBLIC_ORIGIN` or the request origin). */
  publicOrigin?: string;
  /** Maximum stored OAuth clients (defaults to `OAUTH_MAX_CLIENTS`). */
  maxClients?: number;
}

export interface OAuthClientRecord {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  createdAt: number;
}

export type RegisterClientResult =
  | { status: 'created'; client: OAuthClientRecord }
  | { status: 'limit_reached' };

export interface IssuedOAuthTokens {
  status: 'issued';
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scopes: PersonalAccessTokenScope[];
}

export type ExchangeCodeResult = IssuedOAuthTokens | { status: 'invalid_grant' };
export type RefreshTokenResult = IssuedOAuthTokens | { status: 'invalid_grant' };

export interface OAuthServerStore {
  registerClient(input: {
    clientName: string;
    redirectUris: string[];
    now?: number;
  }): Promise<RegisterClientResult>;
  findClientById(clientId: string): Promise<OAuthClientRecord | undefined>;
  createAuthorizationCode(input: {
    clientId: string;
    userId: string;
    redirectUri: string;
    scopes: PersonalAccessTokenScope[];
    codeChallenge: string;
    now?: number;
  }): Promise<{ code: string; expiresAt: number }>;
  exchangeAuthorizationCode(input: {
    code: string;
    clientId: string;
    redirectUri: string;
    codeVerifier: string;
    now?: number;
  }): Promise<ExchangeCodeResult>;
  refreshAccessToken(input: {
    refreshToken: string;
    clientId?: string;
    now?: number;
  }): Promise<RefreshTokenResult>;
  revokeToken(input: { token: string; now?: number }): Promise<void>;
  findActiveAccessTokenByHash(
    tokenHash: string,
    now?: number,
  ): Promise<AuthenticatedAccessToken | undefined>;
}

declare module 'fastify' {
  interface FastifyInstance {
    oauthServerStore: OAuthServerStore | undefined;
    oauthServerPublicOrigin: string | undefined;
  }
}
