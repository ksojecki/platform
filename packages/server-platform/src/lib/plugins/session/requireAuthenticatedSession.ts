import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  PERSONAL_ACCESS_TOKEN_PREFIX,
  type PersonalAccessTokenScope,
} from '@ksojecki/platform-shared';
import { hashOpaqueToken } from '../../opaqueToken';
import type { AuthenticatedAccessToken } from '../database/postgresAccessTokens';
import { OAUTH_ACCESS_TOKEN_PREFIX } from '../oauth-server/types';
import { resolvePublicOrigin } from '../oauth-server/origin';

const NOT_AUTHENTICATED_MESSAGE = 'Not authenticated.';
const INSUFFICIENT_SCOPE_MESSAGE = 'Insufficient token scope.';

type ExtractedBearer =
  | { present: false }
  | { present: true; kind?: 'pat' | 'oauth'; token?: string };

function classifyBearerToken(token: string): ExtractedBearer {
  if (!token || /\s/.test(token)) {
    return { present: true };
  }
  if (
    token.startsWith(PERSONAL_ACCESS_TOKEN_PREFIX) &&
    token.length > PERSONAL_ACCESS_TOKEN_PREFIX.length
  ) {
    return { present: true, kind: 'pat', token };
  }
  if (
    token.startsWith(OAUTH_ACCESS_TOKEN_PREFIX) &&
    token.length > OAUTH_ACCESS_TOKEN_PREFIX.length
  ) {
    return { present: true, kind: 'oauth', token };
  }
  return { present: true };
}

function extractBearerHeader(request: FastifyRequest): ExtractedBearer {
  const header = request.headers.authorization;
  if (typeof header !== 'string') {
    return { present: false };
  }
  const trimmed = header.trim();
  if (!/^Bearer(?:\s|$)/i.test(trimmed)) {
    return { present: false };
  }
  return classifyBearerToken(trimmed.slice('Bearer'.length).trim());
}

async function sendUnauthorized(
  request: FastifyRequest,
  reply: FastifyReply,
  withChallenge: boolean,
): Promise<void> {
  if (withChallenge) {
    const origin = resolvePublicOrigin(request, request.server.oauthServerPublicOrigin);
    reply.header(
      'WWW-Authenticate',
      `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
    );
  }
  await reply.status(401).send({ message: NOT_AUTHENTICATED_MESSAGE });
}

async function lookupBearerToken(
  request: FastifyRequest,
  kind: 'pat' | 'oauth',
  token: string,
): Promise<AuthenticatedAccessToken | undefined> {
  const hash = hashOpaqueToken(token);
  if (kind === 'pat') {
    return request.server.authStore.findActiveAccessTokenByHash(hash);
  }
  return request.server.oauthServerStore?.findActiveAccessTokenByHash(hash);
}

function applyAuthenticatedToken(
  request: FastifyRequest,
  kind: 'pat' | 'oauth',
  authenticated: AuthenticatedAccessToken,
): void {
  request.authenticatedSession = authenticated.session;
  request.authenticatedTokenScopes = authenticated.scopes;
  if (kind === 'pat') {
    void request.server.authStore
      .touchAccessTokenLastUsed(authenticated.tokenId)
      .catch((error: unknown) => {
        request.log.warn(
          { err: error, tokenId: authenticated.tokenId },
          'Failed to update personal access token last_used_at',
        );
      });
  }
}

async function authenticateBearerToken(
  request: FastifyRequest,
  reply: FastifyReply,
  requiredScope: PersonalAccessTokenScope | undefined,
  bearer: Extract<ExtractedBearer, { present: true }>,
  withChallenge: boolean,
): Promise<void> {
  if (bearer.token === undefined || bearer.kind === undefined) {
    await sendUnauthorized(request, reply, withChallenge);
    return;
  }
  const authenticated = await lookupBearerToken(request, bearer.kind, bearer.token);
  if (authenticated === undefined) {
    await sendUnauthorized(request, reply, withChallenge);
    return;
  }
  if (requiredScope !== undefined && !authenticated.scopes.includes(requiredScope)) {
    await reply.status(403).send({ message: INSUFFICIENT_SCOPE_MESSAGE });
    return;
  }
  applyAuthenticatedToken(request, bearer.kind, authenticated);
}

async function tryBearerAuth(request: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  const { tokenAccess, bearerOnly, bearerChallenge } = request.routeOptions?.config ?? {};
  if (tokenAccess === undefined && !bearerOnly) {
    return false;
  }
  const bearer = extractBearerHeader(request);
  if (bearer.present) {
    await authenticateBearerToken(request, reply, tokenAccess, bearer, bearerChallenge === true);
    return true;
  }
  if (bearerOnly) {
    await sendUnauthorized(request, reply, bearerChallenge === true);
    return true;
  }
  return false;
}

/**
 * Creates a pre-handler decorator that enforces an authenticated session
 * (or a scoped personal access token / OAuth access token on opted-in routes).
 */
export async function requireAuthenticatedSession(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  if (await tryBearerAuth(request, reply)) {
    return;
  }

  const session = await request.getSession();
  if (session === undefined) {
    await reply.removeSession();
    await sendUnauthorized(request, reply, request.routeOptions?.config?.bearerChallenge === true);
    return;
  }
  request.authenticatedSession = session;
}
