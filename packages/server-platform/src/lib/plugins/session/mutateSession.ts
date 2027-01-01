import type { FastifyReply } from 'fastify';
import type { AuthStore } from '../database/types';

export const COOKIE_OPTIONS = {
  path: '/',
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
} as const;

export const COOKIE_MAX_AGE = 60 * 60 * 8;

/**
 * Creates a reply-bound function that starts a new authenticated session.
 */
export function createStartSessionDecorator(getAuthStore: () => AuthStore, cookieName: string) {
  return async function startSession(this: FastifyReply, userId: string): Promise<void> {
    const authStore = getAuthStore();

    await this.removeSession();

    const token = await authStore.createSession(userId);

    this.setCookie(cookieName, token, {
      ...COOKIE_OPTIONS,
      maxAge: COOKIE_MAX_AGE,
    });

    this.request.authenticatedSession = await authStore.findSession(token);
  };
}

/**
 * Creates a reply-bound function that removes the active authenticated session.
 */
export function createRemoveSessionDecorator(getAuthStore: () => AuthStore, cookieName: string) {
  return async function removeSession(this: FastifyReply): Promise<void> {
    const authStore = getAuthStore();

    const token = this.request.getSessionToken();

    if (token !== undefined) {
      await authStore.deleteSession(token);
    }

    this.request.authenticatedSession = undefined;
    this.clearCookie(cookieName, COOKIE_OPTIONS);
  };
}
