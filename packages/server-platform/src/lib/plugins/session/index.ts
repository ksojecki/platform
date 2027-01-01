import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import cookie from '@fastify/cookie';
import {
  createGetSessionDecorator,
  createGetSessionTokenDecorator,
  hasSession,
} from './checkSession';
import { createRemoveSessionDecorator, createStartSessionDecorator } from './mutateSession';
import { requireAuthenticatedSession } from './requireAuthenticatedSession';
import { resolveSessionCookieSecret } from './secret';
import { SESSION_COOKIE_NAME, type SessionPluginOptions } from './types';

/**
 * Registers cookie parsing plus session helpers for request and reply lifecycle.
 */
export default fp<SessionPluginOptions>(function sessionPlugin(fastify: FastifyInstance, opts) {
  const sessionCookieSecret = resolveSessionCookieSecret();
  const getAuthStore = () => fastify.authStore;
  const cookieName = opts?.cookieName ?? SESSION_COOKIE_NAME;

  fastify.register(cookie, {
    secret: sessionCookieSecret,
  });

  fastify.decorateRequest('authenticatedSession', undefined);
  fastify.decorateRequest('authenticatedTokenScopes', undefined);
  fastify.decorateRequest('getSessionToken', createGetSessionTokenDecorator(cookieName));

  fastify.decorateRequest('hasSession', hasSession);
  fastify.decorateRequest('getSession', createGetSessionDecorator(getAuthStore));
  fastify.decorateReply('startSession', createStartSessionDecorator(getAuthStore, cookieName));
  fastify.decorateReply('removeSession', createRemoveSessionDecorator(getAuthStore, cookieName));

  fastify.decorate('requireAuthenticatedSession', requireAuthenticatedSession);
});
