import type { FastifyInstance, FastifyReply } from 'fastify';
import type { OAuthCallbackResponseBody, OAuthProviderType } from '@ksojecki/platform-shared';
import { createRedirectUrl, isOAuthProviderType, type CompletedOAuthFlow } from './oauth-flow';

export type OAuthCallbackQuery = { code: string; state: string; error?: string };

export async function resolveProviderOrReject(
  fastify: FastifyInstance,
  provider: string,
  reply: FastifyReply,
): Promise<OAuthProviderType | undefined> {
  if (!isOAuthProviderType(provider)) {
    await reply.status(400).send({ message: 'Invalid OAuth provider.' });
    return undefined;
  }

  if (!fastify.oauthConfiguredProviders.includes(provider)) {
    await reply.status(400).send({ message: 'OAuth provider is not configured.' });
    return undefined;
  }

  return provider;
}

export async function rejectInvalidCallbackQuery(
  reply: FastifyReply,
  query: OAuthCallbackQuery,
): Promise<boolean> {
  if (query.error) {
    await reply.status(400).send({ message: `OAuth authorization denied: ${query.error}` });
    return true;
  }

  if (!query.state || !query.code) {
    await reply.status(400).send({ message: 'Missing state or code parameter.' });
    return true;
  }

  return false;
}

export async function rejectMissingCode(
  reply: FastifyReply,
  code: string | undefined,
  state: string | undefined,
): Promise<boolean> {
  if (!code || !state) {
    await reply.status(400).send({ message: 'Missing state or code parameter.' });
    return true;
  }

  return false;
}

export async function redirectAfterCallback(
  reply: FastifyReply,
  result: CompletedOAuthFlow,
): Promise<void> {
  if (result.sessionUserId !== undefined) {
    await reply.startSession(result.sessionUserId);
  }

  await reply.redirect(createRedirectUrl(result.redirectTo));
}

export async function sendCallbackResponse(
  reply: FastifyReply,
  result: CompletedOAuthFlow,
): Promise<void> {
  if (result.sessionUserId !== undefined) {
    await reply.startSession(result.sessionUserId);
  }

  const response: OAuthCallbackResponseBody = {
    intent: result.intent,
    redirectTo: result.redirectTo,
    message: result.message,
  };

  await reply.send(response);
}
