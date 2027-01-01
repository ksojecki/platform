import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { PersonalAccessTokenScope } from '@ksojecki/platform-shared';
import { isValidCodeChallenge, parseOAuthScopes } from '../plugins/oauth-server/oauthValidation';
import type { OAuthClientRecord } from '../plugins/oauth-server/types';

interface AuthorizeParams {
  client_id?: string;
  redirect_uri?: string;
  response_type?: string;
  scope?: string;
  state?: string;
  code_challenge?: string;
  code_challenge_method?: string;
}

interface AuthorizeDecisionBody extends AuthorizeParams {
  decision?: string;
}

interface ValidatedAuthorizeRequest {
  client: OAuthClientRecord;
  redirectUri: string;
  scopes: PersonalAccessTokenScope[];
  codeChallenge: string;
  state: string | undefined;
}

type ValidationResult =
  | { ok: true; value: ValidatedAuthorizeRequest }
  | {
      ok: false;
      error: string;
      errorDescription: string;
      canRedirect: boolean;
      redirectUri?: string;
    };

async function validateAuthorizeParams(
  fastify: FastifyInstance,
  params: AuthorizeParams,
): Promise<ValidationResult> {
  const clientId = typeof params.client_id === 'string' ? params.client_id.trim() : '';
  const redirectUri = typeof params.redirect_uri === 'string' ? params.redirect_uri : '';
  const client = clientId ? await fastify.oauthServerStore?.findClientById(clientId) : undefined;
  if (!client || !client.redirectUris.includes(redirectUri)) {
    return {
      ok: false,
      error: 'invalid_client',
      errorDescription: 'Unknown client or redirect URI.',
      canRedirect: false,
    };
  }
  return validateAuthorizeDetails(client, redirectUri, params);
}

function parseValidatedScopes(
  rawScope: unknown,
  redirectUri: string,
): { ok: true; scopes: PersonalAccessTokenScope[] } | Extract<ValidationResult, { ok: false }> {
  if (rawScope !== undefined && typeof rawScope !== 'string') {
    return {
      ok: false,
      error: 'invalid_request',
      errorDescription: 'Duplicate or invalid scope parameter.',
      canRedirect: true,
      redirectUri,
    };
  }
  const scopes = parseOAuthScopes(rawScope);
  if (!scopes) {
    return {
      ok: false,
      error: 'invalid_scope',
      errorDescription: 'Requested scope is not supported.',
      canRedirect: true,
      redirectUri,
    };
  }
  return { ok: true, scopes };
}

function validateAuthorizeDetails(
  client: OAuthClientRecord,
  redirectUri: string,
  params: AuthorizeParams,
): ValidationResult {
  if (params.response_type !== 'code') {
    return {
      ok: false,
      error: 'unsupported_response_type',
      errorDescription: 'Only response_type=code is supported.',
      canRedirect: true,
      redirectUri,
    };
  }
  const challenge = typeof params.code_challenge === 'string' ? params.code_challenge : '';
  if (params.code_challenge_method !== 'S256' || !isValidCodeChallenge(challenge)) {
    return {
      ok: false,
      error: 'invalid_request',
      errorDescription: 'PKCE S256 code_challenge is required.',
      canRedirect: true,
      redirectUri,
    };
  }
  const scopeResult = parseValidatedScopes(params.scope, redirectUri);
  if (!scopeResult.ok) {
    return scopeResult;
  }
  if (params.state !== undefined && typeof params.state !== 'string') {
    return {
      ok: false,
      error: 'invalid_request',
      errorDescription: 'Duplicate or invalid state parameter.',
      canRedirect: true,
      redirectUri,
    };
  }
  const state = params.state && params.state.length > 0 ? params.state : undefined;
  return {
    ok: true,
    value: { client, redirectUri, scopes: scopeResult.scopes, codeChallenge: challenge, state },
  };
}

function buildRedirectUrl(redirectUri: string, params: Record<string, string | undefined>): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      url.searchParams.set(key, value);
    }
  }
  return url.toString();
}

function sendValidationError(
  reply: FastifyReply,
  result: Extract<ValidationResult, { ok: false }>,
) {
  return reply.status(400).send({
    error: result.error,
    error_description: result.errorDescription,
    canRedirect: result.canRedirect,
    ...(result.redirectUri ? { redirectUri: result.redirectUri } : {}),
  });
}

export function registerOAuthAuthorizeRoutes(fastify: FastifyInstance): void {
  fastify.get<{ Querystring: AuthorizeParams }>(
    '/api/oauth/authorize/context',
    { preHandler: fastify.requireAuthenticatedSession },
    async (request: FastifyRequest<{ Querystring: AuthorizeParams }>, reply) => {
      const validation = await validateAuthorizeParams(fastify, request.query ?? {});
      if (!validation.ok) {
        return sendValidationError(reply, validation);
      }
      const { client, redirectUri, scopes, state } = validation.value;
      return reply.status(200).send({
        clientId: client.clientId,
        clientName: client.clientName,
        redirectUri,
        redirectHost: new URL(redirectUri).host,
        scopes,
        state: state ?? null,
      });
    },
  );

  fastify.post<{ Body: AuthorizeDecisionBody }>(
    '/api/oauth/authorize/decision',
    { preHandler: fastify.requireAuthenticatedSession },
    async (request: FastifyRequest<{ Body: AuthorizeDecisionBody }>, reply) => {
      const body = request.body ?? {};
      const validation = await validateAuthorizeParams(fastify, body);
      if (!validation.ok) {
        return sendValidationError(reply, validation);
      }
      if (body.decision !== 'approve' && body.decision !== 'deny') {
        return reply.status(400).send({
          error: 'invalid_request',
          error_description: 'Decision must be approve or deny.',
          canRedirect: false,
        });
      }
      const { client, redirectUri, scopes, codeChallenge, state } = validation.value;
      if (body.decision === 'deny') {
        return reply.status(200).send({
          redirectTo: buildRedirectUrl(redirectUri, { error: 'access_denied', state }),
        });
      }
      const userId = request.authenticatedSession!.userId;
      const { code } = await fastify.oauthServerStore!.createAuthorizationCode({
        clientId: client.clientId,
        userId,
        redirectUri,
        scopes,
        codeChallenge,
      });
      return reply.status(200).send({
        redirectTo: buildRedirectUrl(redirectUri, { code, state }),
      });
    },
  );
}
