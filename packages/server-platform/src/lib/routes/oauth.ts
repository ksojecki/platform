import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type {
  OAuthCallbackRequestBody,
  OAuthIntent,
  OAuthProvidersResponseBody,
  OAuthProviderType,
} from '@ksojecki/platform-shared';
import { generatePKCE } from '../plugins/oauth/pkce';
import { logAndSendError } from '../errorHandler';
import { setOAuthStateCookie, verifyAndClearOAuthStateCookie } from './oauth-state-cookie';
import {
  completeOAuthFlow,
  createAuthenticatedOAuthProviderPreHandler,
  createOAuthState,
  getAuthenticatedOAuthProviderContext,
  getOAuthErrorStatusCode,
  OAUTH_PROVIDERS,
  safeOAuthReturnPath,
  type OAuthProviderParams,
} from './oauth-flow';

import {
  redirectAfterCallback,
  rejectInvalidCallbackQuery,
  rejectMissingCode,
  resolveProviderOrReject,
  sendCallbackResponse,
  type OAuthCallbackQuery,
} from './oauth-callback';
type OAuthProviderRouteParams = { Params: { provider: string } };
type OAuthAuthorizeRequest = OAuthProviderRouteParams & { Body?: { redirectTo?: unknown } };
const ACCOUNT_PATH = '/account';

async function rejectUnboundState(
  fastify: FastifyInstance,
  request: FastifyRequest,
  reply: FastifyReply,
  state: string,
): Promise<boolean> {
  if (verifyAndClearOAuthStateCookie(request, reply, state)) {
    return false;
  }

  await handleOAuthCallbackError(fastify, reply, new Error('Invalid or expired OAuth state.'));
  return true;
}

async function handleOAuthCallbackError(
  fastify: FastifyInstance,
  reply: FastifyReply,
  error: unknown,
): Promise<void> {
  await logAndSendError(
    fastify,
    reply,
    error,
    getOAuthErrorStatusCode(error),
    `OAuth callback failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
  );
}

async function sendAuthorizationUrl(
  fastify: FastifyInstance,
  reply: FastifyReply,
  provider: OAuthProviderType,
  intent: OAuthIntent,
  redirectTo: string,
  userId?: string,
): Promise<void> {
  try {
    const { codeVerifier, codeChallenge } = generatePKCE();
    const state = await createOAuthState(fastify, {
      provider,
      codeVerifier,
      intent,
      redirectTo,
      userId,
    });
    const authUrl = fastify.oauth.generateAuthorizationUrl(provider, state, codeChallenge);

    setOAuthStateCookie(reply, state);
    await reply.send({
      authorizationUrl: authUrl,
      state,
    });
  } catch (error) {
    await logAndSendError(
      fastify,
      reply,
      error,
      500,
      `Failed to initiate OAuth ${intent === 'link' ? 'linking' : 'authorization'}: ${error instanceof Error ? error.message : 'Unknown error'}`,
    );
  }
}

async function handleAuthorize(
  fastify: FastifyInstance,
  request: FastifyRequest<OAuthAuthorizeRequest>,
  reply: FastifyReply,
  postLoginRedirectTo: string,
): Promise<void> {
  const provider = await resolveProviderOrReject(fastify, request.params.provider, reply);

  if (provider === undefined) {
    return;
  }

  const redirectTo = safeOAuthReturnPath(request.body?.redirectTo, postLoginRedirectTo);
  await sendAuthorizationUrl(fastify, reply, provider, 'login', redirectTo);
}

async function handleGetCallback(
  fastify: FastifyInstance,
  request: FastifyRequest<OAuthProviderRouteParams & { Querystring: OAuthCallbackQuery }>,
  reply: FastifyReply,
): Promise<void> {
  const provider = await resolveProviderOrReject(fastify, request.params.provider, reply);

  if (provider === undefined) {
    return;
  }

  if (await rejectInvalidCallbackQuery(reply, request.query)) {
    return;
  }

  if (await rejectUnboundState(fastify, request, reply, request.query.state)) {
    return;
  }

  try {
    const result = await completeOAuthFlow(
      fastify,
      provider,
      request.query.code,
      request.query.state,
    );
    await redirectAfterCallback(reply, result);
  } catch (error) {
    await handleOAuthCallbackError(fastify, reply, error);
  }
}

async function handlePostCallback(
  fastify: FastifyInstance,
  request: FastifyRequest<OAuthProviderRouteParams & { Body: OAuthCallbackRequestBody }>,
  reply: FastifyReply,
): Promise<void> {
  const provider = await resolveProviderOrReject(fastify, request.params.provider, reply);

  if (provider === undefined) {
    return;
  }

  const { code, state } = request.body;

  if (await rejectMissingCode(reply, code, state)) {
    return;
  }

  if (await rejectUnboundState(fastify, request, reply, state)) {
    return;
  }

  try {
    const result = await completeOAuthFlow(fastify, provider, code, state);
    await sendCallbackResponse(reply, result);
  } catch (error) {
    await handleOAuthCallbackError(fastify, reply, error);
  }
}

async function handleProviders(
  fastify: FastifyInstance,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const session = request.authenticatedSession;

  if (session === undefined) {
    return;
  }

  const linkedProviders = new Set(await fastify.authStore.listLinkedOAuthProviders(session.userId));
  const response: OAuthProvidersResponseBody = {
    providers: OAUTH_PROVIDERS.filter(
      (provider) =>
        fastify.oauthConfiguredProviders.includes(provider) || linkedProviders.has(provider),
    ).map((provider) => ({
      provider,
      linked: linkedProviders.has(provider),
    })),
  };

  await reply.send(response);
}

async function handleLink(
  fastify: FastifyInstance,
  request: FastifyRequest<OAuthProviderParams>,
  reply: FastifyReply,
): Promise<void> {
  const context = getAuthenticatedOAuthProviderContext(request);

  if (context === undefined) {
    return;
  }

  const { provider, session } = context;

  if (!fastify.oauthConfiguredProviders.includes(provider)) {
    await reply.status(400).send({ message: 'OAuth provider is not configured.' });
    return;
  }

  await sendAuthorizationUrl(fastify, reply, provider, 'link', ACCOUNT_PATH, session.userId);
}

async function handleUnlink(
  fastify: FastifyInstance,
  request: FastifyRequest<OAuthProviderParams>,
  reply: FastifyReply,
): Promise<void> {
  const context = getAuthenticatedOAuthProviderContext(request);

  if (context === undefined) {
    return;
  }

  const { provider, session } = context;

  try {
    await fastify.authStore.unlinkOAuthProvider(session.userId, provider);
    await reply.send({ message: 'OAuth provider unlinked.' });
  } catch (error) {
    await logAndSendError(
      fastify,
      reply,
      error,
      500,
      `Failed to unlink OAuth provider: ${error instanceof Error ? error.message : 'Unknown error'}`,
    );
  }
}

export default function oauthRoutes(
  fastify: FastifyInstance,
  { postLoginRedirectTo = ACCOUNT_PATH } = {},
) {
  const authenticatedOAuthProviderPreHandler = createAuthenticatedOAuthProviderPreHandler(fastify);

  fastify.post<OAuthAuthorizeRequest>('/api/auth/oauth/authorize/:provider', (request, reply) =>
    handleAuthorize(
      fastify,
      request,
      reply,
      safeOAuthReturnPath(postLoginRedirectTo, ACCOUNT_PATH),
    ),
  );

  fastify.get<OAuthProviderRouteParams & { Querystring: OAuthCallbackQuery }>(
    '/api/auth/oauth/callback/:provider',
    (request, reply) => handleGetCallback(fastify, request, reply),
  );

  fastify.post<OAuthProviderRouteParams & { Body: OAuthCallbackRequestBody }>(
    '/api/auth/oauth/callback/:provider',
    (request, reply) => handlePostCallback(fastify, request, reply),
  );

  fastify.get('/api/auth/oauth/available-providers', async (_request, reply) => {
    await reply.send({ providers: fastify.oauthConfiguredProviders });
  });

  fastify.get(
    '/api/auth/oauth/providers',
    {
      preHandler: fastify.requireAuthenticatedSession,
    },
    (request, reply) => handleProviders(fastify, request, reply),
  );

  fastify.post<OAuthProviderParams>(
    '/api/auth/oauth/link/:provider',
    {
      preHandler: authenticatedOAuthProviderPreHandler,
    },
    (request, reply) => handleLink(fastify, request, reply),
  );

  fastify.delete<OAuthProviderParams>(
    '/api/auth/oauth/link/:provider',
    {
      preHandler: authenticatedOAuthProviderPreHandler,
    },
    (request, reply) => handleUnlink(fastify, request, reply),
  );
}
