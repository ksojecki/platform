import type { UserLanguage } from './user-settings.dto.js';

export type OAuthProviderType = 'google' | 'apple' | 'facebook' | 'pocketid';

export type UserRole = 'admin' | 'user';

export const MIN_PASSWORD_LENGTH = 8;
export const PROFILE_NAME_MAX_LENGTH = 60;
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
export const AVATAR_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export type OAuthIntent = 'login' | 'link';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  surname: string;
  displayName: string;
  avatarUrl: string | null;
  role: UserRole;
  preferredLanguage: UserLanguage;
}

export interface UpdateProfileRequestBody {
  name: string;
  surname: string;
  displayName: string;
}

export interface LoginRequestBody {
  email: string;
  password: string;
}

export interface RegisterRequestBody {
  email: string;
  name: string;
  surname: string;
  password: string;
}

export interface UpdatePasswordRequestBody {
  currentPassword?: string;
  newPassword: string;
  signOutOtherSessions?: boolean;
}

export interface OAuthInitiateRequestBody {
  provider: OAuthProviderType;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
}

export interface OAuthCallbackQueryParams {
  code: string;
  state: string;
  provider: OAuthProviderType;
}

export interface OAuthCallbackRequestBody {
  code: string;
  state: string;
}

export interface OAuthCallbackResponseBody {
  intent: OAuthIntent;
  redirectTo: string;
  message?: string;
}

export interface OAuthTokenResponseBody {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken?: string;
}

export interface OAuthProviderStatus {
  provider: OAuthProviderType;
  linked: boolean;
}

export interface OAuthProvidersResponseBody {
  providers: OAuthProviderStatus[];
}

export interface PasswordAuthenticationMethodStatus {
  type: 'password';
  connected: boolean;
  canDisconnect: false;
}

export interface OAuthAuthenticationMethodStatus {
  type: 'oauth';
  provider: OAuthProviderType;
  connected: boolean;
  canDisconnect: boolean;
}

export type AuthenticationMethodStatus =
  | PasswordAuthenticationMethodStatus
  | OAuthAuthenticationMethodStatus;

export interface AuthenticationMethodsResponseBody {
  methods: AuthenticationMethodStatus[];
}

export interface OAuthUserInfo {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
  surname: string;
  picture?: string;
}

export interface SessionResponse {
  authenticated: boolean;
  user: AuthUser;
}

export interface ApiErrorResponse {
  message: string;
  code?: string;
}

export type PersonalAccessTokenScope = 'read' | 'write';

export const PERSONAL_ACCESS_TOKEN_SCOPES = ['read', 'write'] as const;
export const PERSONAL_ACCESS_TOKEN_PREFIX = 'rmpat_';
export const PERSONAL_ACCESS_TOKEN_NAME_MAX_LENGTH = 80;
export const PERSONAL_ACCESS_TOKEN_DEFAULT_TTL_DAYS = 7;
export const PERSONAL_ACCESS_TOKEN_MAX_TTL_DAYS = 365;
export const PERSONAL_ACCESS_TOKEN_MAX_ACTIVE = 20;

export interface PersonalAccessTokenSummary {
  id: string;
  name: string;
  scopes: PersonalAccessTokenScope[];
  prefix: string;
  createdAt: number;
  expiresAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
}

export interface CreatePersonalAccessTokenRequestBody {
  name: string;
  scopes: PersonalAccessTokenScope[];
  expiresInDays?: number;
}

export interface CreatePersonalAccessTokenResponseBody {
  token: PersonalAccessTokenSummary;
  plaintext: string;
}

export interface PersonalAccessTokensListResponseBody {
  tokens: PersonalAccessTokenSummary[];
}
