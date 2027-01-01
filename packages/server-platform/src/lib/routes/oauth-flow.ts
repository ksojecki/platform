import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { OAuthIntent, OAuthProviderType, OAuthUserInfo } from '@ksojecki/platform-shared';
import type { AuthStoreSession, OAuthStateRecord } from '../plugins/database/types';
import { importOAuthAvatar } from './oauth-avatar';

export type OAuthProviderParams = {
  Params: {
    provider: string;
  };
};

type OAuthStateInput = Omit<OAuthStateRecord, 'state' | 'expiresAt'>;

type AuthenticatedOAuthProviderContext = {
  provider: OAuthProviderType;
  session: AuthStoreSession;
};

export interface CompletedOAuthFlow {
  intent: OAuthIntent;
  message?: string;
  redirectTo: string;
  sessionUserId?: string;
}

export const OAUTH_PROVIDERS: OAuthProviderType[] = ['google', 'apple', 'facebook', 'pocketid'];

export const OAUTH_STATE_TTL = 10 * 60 * 1000;

export function isOAuthProviderType(provider: string): provider is OAuthProviderType {
  return OAUTH_PROVIDERS.some((candidate) => candidate === provider);
}

export async function validateOAuthProvider(
  provider: string,
  reply: Parameters<FastifyInstance['requireAuthenticatedSession']>[1],
): Promise<boolean> {
  if (isOAuthProviderType(provider)) {
    return true;
  }

  await reply.status(400).send({ message: 'Invalid OAuth provider.' });
  return false;
}

export function createAuthenticatedOAuthProviderPreHandler(fastify: FastifyInstance) {
  return async function authenticatedOAuthProviderPreHandler(
    request: FastifyRequest<OAuthProviderParams>,
    reply: Parameters<FastifyInstance['requireAuthenticatedSession']>[1],
  ): Promise<void> {
    const { provider } = request.params;

    if (!(await validateOAuthProvider(provider, reply))) {
      return;
    }

    await fastify.requireAuthenticatedSession(request, reply);
  };
}

export function getAuthenticatedOAuthProviderContext(
  request: FastifyRequest<OAuthProviderParams>,
): AuthenticatedOAuthProviderContext | undefined {
  const { provider } = request.params;

  if (!isOAuthProviderType(provider)) {
    return undefined;
  }

  const session = request.authenticatedSession;

  if (session === undefined) {
    return undefined;
  }

  return {
    provider,
    session,
  };
}

export function safeOAuthReturnPath(value: unknown, fallback: string): string {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.startsWith('/\\') ||
    Array.from(value).some((character) => character.charCodeAt(0) < 32)
  ) {
    return fallback;
  }
  const { pathname, search } = new URL(value, 'https://local.invalid');
  return pathname.startsWith('//') ? fallback : pathname + search;
}

export function createRedirectUrl(path: string): string {
  const redirectUrl = new URL(process.env.OAUTH_REDIRECT_BASE_URL ?? 'http://localhost:3000');
  const { pathname, search } = new URL(safeOAuthReturnPath(path, '/account'), redirectUrl);
  redirectUrl.pathname = pathname;
  redirectUrl.search = search;
  redirectUrl.hash = '';
  return redirectUrl.toString();
}

export async function createOAuthState(
  fastify: FastifyInstance,
  input: OAuthStateInput,
): Promise<string> {
  const state = randomUUID();
  await fastify.authStore.createOAuthState({
    ...input,
    state,
    expiresAt: Date.now() + OAUTH_STATE_TTL,
  });

  return state;
}

export function getOAuthErrorStatusCode(error: unknown): number {
  const message = error instanceof Error ? error.message : '';

  if (message === 'Invalid or expired OAuth state.') {
    return 401;
  }

  if (
    message === 'OAuth email must be verified to link an existing account.' ||
    message === 'OAuth email must be verified to create an account.'
  ) {
    return 403;
  }

  if (
    message === 'Missing authenticated user for OAuth linking.' ||
    message === 'OAuth link target user does not exist.'
  ) {
    return 401;
  }

  if (
    message === 'This OAuth account is already linked to another user.' ||
    message === 'A different OAuth account is already linked for this provider.'
  ) {
    return 409;
  }

  return 500;
}

async function completeLoginFlow(
  fastify: FastifyInstance,
  provider: OAuthProviderType,
  oauthState: OAuthStateRecord,
  userInfo: OAuthUserInfo,
): Promise<CompletedOAuthFlow> {
  if (
    !fastify.authPolicy?.allowOAuthAutoProvisioning &&
    (await fastify.authStore.findUserByOAuthProvider(provider, userInfo.id)) === undefined &&
    (await fastify.authStore.findUserByEmail(userInfo.email)) === undefined
  ) {
    throw new Error('OAuth account provisioning is disabled.');
  }

  const user = await fastify.authStore.findOrCreateUserByOAuth(
    provider,
    userInfo.id,
    userInfo.email,
    userInfo.name,
    userInfo.surname,
    userInfo.emailVerified,
  );

  if (userInfo.picture) {
    void importOAuthAvatar(fastify, user.id, userInfo.picture);
  }

  return {
    intent: 'login',
    redirectTo: oauthState.redirectTo,
    sessionUserId: user.id,
  };
}

async function assertNoConflictingProvider(
  fastify: FastifyInstance,
  userId: string,
  provider: OAuthProviderType,
  providerUserId: string,
): Promise<void> {
  const existingProvider = await fastify.authStore.getOAuthProvider(userId, provider);

  if (existingProvider !== undefined && existingProvider.providerUserId !== providerUserId) {
    throw new Error('A different OAuth account is already linked for this provider.');
  }
}

async function completeLinkFlow(
  fastify: FastifyInstance,
  provider: OAuthProviderType,
  oauthState: OAuthStateRecord,
  userInfo: OAuthUserInfo,
): Promise<CompletedOAuthFlow> {
  if (oauthState.userId === undefined) {
    throw new Error('Missing authenticated user for OAuth linking.');
  }

  const existingUser = await fastify.authStore.findUserById(oauthState.userId);

  if (existingUser === undefined) {
    throw new Error('OAuth link target user does not exist.');
  }

  const linkedUser = await fastify.authStore.findUserByOAuthProvider(provider, userInfo.id);

  if (linkedUser !== undefined && linkedUser.id !== existingUser.id) {
    throw new Error('This OAuth account is already linked to another user.');
  }

  await assertNoConflictingProvider(fastify, existingUser.id, provider, userInfo.id);

  await fastify.authStore.linkOAuthProvider(existingUser.id, provider, userInfo.id);

  return {
    intent: 'link',
    redirectTo: oauthState.redirectTo,
    message: 'OAuth provider linked.',
  };
}

export async function completeOAuthFlow(
  fastify: FastifyInstance,
  provider: OAuthProviderType,
  code: string,
  state: string,
): Promise<CompletedOAuthFlow> {
  const oauthState = await fastify.authStore.consumeOAuthState(state, Date.now());

  if (oauthState === undefined || oauthState.provider !== provider) {
    throw new Error('Invalid or expired OAuth state.');
  }

  const tokens = await fastify.oauth.exchangeCodeForToken(provider, code, oauthState.codeVerifier);

  const userInfo = await fastify.oauth.getUserInfo(provider, tokens.accessToken, tokens.idToken);

  if (oauthState.intent === 'login') {
    return completeLoginFlow(fastify, provider, oauthState, userInfo);
  }

  return completeLinkFlow(fastify, provider, oauthState, userInfo);
}
