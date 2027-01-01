import type { FastifyReply, FastifyRequest } from 'fastify';
import { OAUTH_STATE_TTL } from './oauth-flow';

/** Binds the OAuth state to the browser that started the flow, so a leaked state alone cannot complete it. */
export const OAUTH_STATE_COOKIE_NAME = 'oauth_state';
const OAUTH_STATE_COOKIE_OPTIONS = {
  path: '/',
  httpOnly: true,
  // Lax, not Strict: the provider redirects the browser back to the callback with a top-level GET.
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  signed: true,
} as const;

export function setOAuthStateCookie(reply: FastifyReply, state: string): void {
  reply.setCookie(OAUTH_STATE_COOKIE_NAME, state, {
    ...OAUTH_STATE_COOKIE_OPTIONS,
    maxAge: Math.floor(OAUTH_STATE_TTL / 1000),
  });
}

/** Returns true only when the signed state cookie equals the callback state; always clears the cookie. */
export function verifyAndClearOAuthStateCookie(
  request: FastifyRequest,
  reply: FastifyReply,
  state: string,
): boolean {
  const cookieValue = request.cookies[OAUTH_STATE_COOKIE_NAME];
  reply.clearCookie(OAUTH_STATE_COOKIE_NAME, { path: OAUTH_STATE_COOKIE_OPTIONS.path });

  if (cookieValue === undefined) {
    return false;
  }

  const unsigned = request.unsignCookie(cookieValue);
  return unsigned.valid && unsigned.value === state;
}
