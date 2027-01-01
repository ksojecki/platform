import type { preHandlerAsyncHookHandler } from 'fastify';
import type { PersonalAccessTokenScope } from '@ksojecki/platform-shared';
import type { AuthStoreSession } from '../database/types';

export type RequireAuthenticatedSessionHook = preHandlerAsyncHookHandler;

/** Default session cookie name; projects override it with `sessionCookieName`. */
export const SESSION_COOKIE_NAME = 'platform_session';

export interface SessionPluginOptions {
  cookieName?: string;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    tokenAccess?: PersonalAccessTokenScope;
    bearerOnly?: boolean;
    bearerChallenge?: boolean;
  }

  interface FastifyInstance {
    requireAuthenticatedSession: RequireAuthenticatedSessionHook;
    authPolicy: {
      allowRegistration: boolean;
      allowOAuthAutoProvisioning: boolean;
    };
  }

  interface FastifyReply {
    startSession: (userId: string) => Promise<void>;
    removeSession: () => Promise<void>;
  }

  interface FastifyRequest {
    authenticatedSession: AuthStoreSession | undefined;
    authenticatedTokenScopes: PersonalAccessTokenScope[] | undefined;
    getSessionToken: () => string | undefined;
    getSession: () => Promise<AuthStoreSession | undefined>;
    hasSession: () => Promise<boolean>;
  }
}
