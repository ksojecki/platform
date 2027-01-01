import type {
  OAuthIntent,
  OAuthProviderType,
  PersonalAccessTokenSummary,
  UserLanguage,
  UserRole,
} from '@ksojecki/platform-shared';
import type { ServerPlatformPostgresDatabase } from '../../contracts/plugin.contract';
import type {
  AuthenticatedAccessToken,
  CreateAccessTokenInput,
  CreateAccessTokenResult,
} from './postgresAccessTokens';
import type { TenantStore } from './postgresTenantStore';

export interface AuthStoreUser {
  id: string;
  email: string;
  name: string;
  surname: string;
  displayName: string;
  avatarUrl: string | null;
  role: UserRole;
  passwordHash: string;
}

export interface OAuthProviderData {
  id: string;
  userId: string;
  provider: OAuthProviderType;
  providerUserId: string;
  createdAt: number;
}

export interface OAuthStateRecord {
  state: string;
  provider: OAuthProviderType;
  codeVerifier: string;
  intent: OAuthIntent;
  redirectTo: string;
  userId: string | undefined;
  expiresAt: number;
}

export interface AuthStoreSession {
  token: string;
  userId: string;
  expiresAt: number;
  userEmail: string;
  userName: string;
  userSurname: string;
  userDisplayName: string;
  userAvatarUrl: string | null;
  userRole: UserRole;
}

export interface AuthStore {
  findUserById(id: string): Promise<AuthStoreUser | undefined>;
  findUserByEmail(email: string): Promise<AuthStoreUser | undefined>;
  findUserByOAuthProvider(
    provider: OAuthProviderType,
    providerUserId: string,
  ): Promise<AuthStoreUser | undefined>;
  createUser(
    email: string,
    name: string,
    surname: string,
    password: string | null,
  ): Promise<AuthStoreUser>;
  findOrCreateUserByOAuth(
    provider: OAuthProviderType,
    providerUserId: string,
    email: string,
    name: string,
    surname: string,
    emailVerified: boolean,
  ): Promise<AuthStoreUser>;
  createOAuthState(input: OAuthStateRecord): Promise<void>;
  consumeOAuthState(state: string, now: number): Promise<OAuthStateRecord | undefined>;
  linkOAuthProvider(
    userId: string,
    provider: OAuthProviderType,
    providerUserId: string,
  ): Promise<void>;
  unlinkOAuthProvider(userId: string, provider: OAuthProviderType): Promise<void>;
  getOAuthProvider(
    userId: string,
    provider: OAuthProviderType,
  ): Promise<OAuthProviderData | undefined>;
  listLinkedOAuthProviders(userId: string): Promise<OAuthProviderType[]>;
  verifyPassword(password: string, passwordHash: string): Promise<boolean>;
  updatePasswordHash(
    userId: string,
    expectedPasswordHash: string,
    newPasswordHash: string,
  ): Promise<boolean>;
  createSession(userId: string): Promise<string>;
  findSession(token: string): Promise<AuthStoreSession | undefined>;
  deleteSession(token: string): Promise<void>;
  deleteOtherSessions(userId: string, keepToken: string): Promise<void>;
  deleteExpiredSessions(now: number): Promise<void>;
  createAccessToken(input: CreateAccessTokenInput): Promise<CreateAccessTokenResult>;
  listAccessTokens(userId: string, now?: number): Promise<PersonalAccessTokenSummary[]>;
  revokeAccessToken(userId: string, tokenId: string, now?: number): Promise<boolean>;
  findActiveAccessTokenByHash(
    tokenHash: string,
    now?: number,
  ): Promise<AuthenticatedAccessToken | undefined>;
  touchAccessTokenLastUsed(tokenId: string, now?: number): Promise<void>;
}

export interface UserSettingsStore {
  getUserPreferredLanguage(userId: string): Promise<UserLanguage | undefined>;
  updateUserPreferredLanguage(userId: string, language: UserLanguage): Promise<void>;
}

declare module 'fastify' {
  interface FastifyInstance {
    authStore: AuthStore;
    tenantStore: TenantStore;
    userSettingsStore: UserSettingsStore;
    databaseBackend: ServerPlatformPostgresDatabase;
  }
}

export const SESSION_TTL_SECONDS = 60 * 60 * 8;

export function createSessionExpiration(now = Date.now()): number {
  return now + SESSION_TTL_SECONDS * 1000;
}
