import type { FastifyRequest } from 'fastify';
import type { AuthStore, AuthStoreSession } from '../database/types';

/**
 * Creates a request-bound function that reads the session token from the configured cookie.
 */
export function createGetSessionTokenDecorator(cookieName: string) {
  return function getSessionToken(this: FastifyRequest): string | undefined {
    return this.cookies[cookieName];
  };
}

/**
 * Creates a request-bound function that resolves and caches the current session.
 */
export function createGetSessionDecorator(getAuthStore: () => AuthStore) {
  return async function getSession(this: FastifyRequest): Promise<AuthStoreSession | undefined> {
    return resolveSessionFromRequest(getAuthStore(), this);
  };
}

/**
 * Checks whether an authenticated session exists for the current request.
 */
async function checkSession(this: FastifyRequest): Promise<boolean> {
  return (await this.getSession()) !== undefined;
}

export const hasSession = checkSession;

async function loadValidSession(
  authStore: AuthStore,
  request: FastifyRequest,
  now: number,
): Promise<AuthStoreSession | undefined> {
  const token = request.getSessionToken();

  if (token === undefined) {
    return undefined;
  }

  const session = await authStore.findSession(token);

  if (session === undefined || now > session.expiresAt) {
    await authStore.deleteSession(token);
    return undefined;
  }

  return session;
}

export async function resolveSessionFromRequest(
  authStore: AuthStore,
  request: FastifyRequest,
): Promise<AuthStoreSession | undefined> {
  if (request.authenticatedSession !== undefined) {
    return request.authenticatedSession;
  }

  const now = Date.now();
  const session = await loadValidSession(authStore, request, now);

  if (session !== undefined) {
    request.authenticatedSession = session;
  }

  return session;
}
