import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { validateClientName, validateRedirectUris } from '../plugins/oauth-server/oauthValidation';
import { PERSONAL_ACCESS_TOKEN_SCOPES } from '@ksojecki/platform-shared';
import { resolvePublicOrigin } from '../plugins/oauth-server/origin';
import type { IssuedOAuthTokens } from '../plugins/oauth-server/types';
import { registerOAuthAuthorizeRoutes } from './oauth-server-authorize';

interface RegisterClientBody {
  client_name?: unknown;
  redirect_uris?: unknown;
  token_endpoint_auth_method?: unknown;
}

interface TokenRequestBody {
  grant_type?: unknown;
  code?: unknown;
  redirect_uri?: unknown;
  client_id?: unknown;
  code_verifier?: unknown;
  refresh_token?: unknown;
}

interface RevokeRequestBody {
  token?: unknown;
}

function readNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function sendTokenSuccess(reply: FastifyReply, issued: IssuedOAuthTokens) {
  return reply
    .header('Cache-Control', 'no-store')
    .header('Pragma', 'no-cache')
    .status(200)
    .send({
      access_token: issued.accessToken,
      token_type: 'Bearer',
      expires_in: issued.expiresIn,
      scope: issued.scopes.join(' '),
      refresh_token: issued.refreshToken,
    });
}

function sendTokenError(reply: FastifyReply, error: string, description: string) {
  return reply
    .header('Cache-Control', 'no-store')
    .header('Pragma', 'no-cache')
    .status(400)
    .send({ error, error_description: description });
}

async function handleAuthorizationCodeGrant(
  fastify: FastifyInstance,
  body: TokenRequestBody,
  reply: FastifyReply,
) {
  const code = readNonEmptyString(body.code);
  const redirectUri = typeof body.redirect_uri === 'string' ? body.redirect_uri : undefined;
  const clientId = readNonEmptyString(body.client_id);
  const codeVerifier = readNonEmptyString(body.code_verifier);
  if (!code || !redirectUri || !clientId || !codeVerifier) {
    return sendTokenError(
      reply,
      'invalid_request',
      'Missing required authorization_code parameters.',
    );
  }
  const result = await fastify.oauthServerStore!.exchangeAuthorizationCode({
    code,
    clientId,
    redirectUri,
    codeVerifier,
  });
  if (result.status !== 'issued') {
    return sendTokenError(reply, 'invalid_grant', 'Authorization code is invalid or expired.');
  }
  return sendTokenSuccess(reply, result);
}

async function handleRefreshTokenGrant(
  fastify: FastifyInstance,
  body: TokenRequestBody,
  reply: FastifyReply,
) {
  const refreshToken = readNonEmptyString(body.refresh_token);
  const clientId = readNonEmptyString(body.client_id);
  if (!refreshToken) {
    return sendTokenError(reply, 'invalid_request', 'Missing refresh_token.');
  }
  const result = await fastify.oauthServerStore!.refreshAccessToken({ refreshToken, clientId });
  if (result.status !== 'issued') {
    return sendTokenError(reply, 'invalid_grant', 'Refresh token is invalid or expired.');
  }
  return sendTokenSuccess(reply, result);
}

function registerDiscoveryRoutes(fastify: FastifyInstance): void {
  fastify.get('/.well-known/oauth-protected-resource', async (request, reply) => {
    const origin = resolvePublicOrigin(request, fastify.oauthServerPublicOrigin);
    return reply.status(200).send({
      resource: origin,
      authorization_servers: [origin],
      bearer_methods_supported: ['header'],
      scopes_supported: [...PERSONAL_ACCESS_TOKEN_SCOPES],
    });
  });

  fastify.get('/.well-known/oauth-authorization-server', async (request, reply) => {
    const origin = resolvePublicOrigin(request, fastify.oauthServerPublicOrigin);
    return reply.status(200).send({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      revocation_endpoint: `${origin}/api/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [...PERSONAL_ACCESS_TOKEN_SCOPES],
    });
  });
}

type ParsedRegistration =
  | { ok: true; clientName: string; redirectUris: string[] }
  | { ok: false; error: string; description: string };

function parseRegisterClientBody(body: RegisterClientBody): ParsedRegistration {
  if (body.token_endpoint_auth_method !== undefined && body.token_endpoint_auth_method !== 'none') {
    return {
      ok: false,
      error: 'invalid_client_metadata',
      description: 'Only public clients (token_endpoint_auth_method: "none") are supported.',
    };
  }
  const redirectUris = validateRedirectUris(body.redirect_uris);
  if (!redirectUris) {
    return {
      ok: false,
      error: 'invalid_redirect_uri',
      description:
        'redirect_uris must contain only https:// or loopback http:// URIs without fragments.',
    };
  }
  const clientName = validateClientName(body.client_name, redirectUris[0]!);
  if (!clientName) {
    return {
      ok: false,
      error: 'invalid_client_metadata',
      description: 'client_name must be a non-empty string up to 100 characters.',
    };
  }
  return { ok: true, clientName, redirectUris };
}

function registerClientRegistrationRoute(fastify: FastifyInstance): void {
  fastify.post<{ Body: RegisterClientBody }>(
    '/api/oauth/register',
    async (request: FastifyRequest<{ Body: RegisterClientBody }>, reply) => {
      const parsed = parseRegisterClientBody(request.body ?? {});
      if (!parsed.ok) {
        return reply.status(400).send({
          error: parsed.error,
          error_description: parsed.description,
        });
      }
      const result = await fastify.oauthServerStore!.registerClient({
        clientName: parsed.clientName,
        redirectUris: parsed.redirectUris,
      });
      if (result.status === 'limit_reached') {
        return reply.status(429).send({
          error: 'invalid_client_metadata',
          error_description: 'Client registration limit reached.',
        });
      }
      return reply.status(201).send({
        client_id: result.client.clientId,
        client_name: result.client.clientName,
        redirect_uris: result.client.redirectUris,
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        client_id_issued_at: Math.floor(result.client.createdAt / 1000),
      });
    },
  );
}

/** Registers RFC 9728, RFC 8414, RFC 7591, OAuth 2.1 authorize/token, and RFC 7009 revoke routes. */
export default async function oauthServerRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (_request, body, done) => {
      const text = typeof body === 'string' ? body : body.toString('utf8');
      done(null, Object.fromEntries(new URLSearchParams(text)));
    },
  );

  registerDiscoveryRoutes(fastify);
  registerClientRegistrationRoute(fastify);
  registerOAuthAuthorizeRoutes(fastify);

  fastify.post<{ Body: TokenRequestBody }>(
    '/api/oauth/token',
    async (request: FastifyRequest<{ Body: TokenRequestBody }>, reply) => {
      const body = request.body ?? {};
      if (body.grant_type === 'authorization_code') {
        return handleAuthorizationCodeGrant(fastify, body, reply);
      }
      if (body.grant_type === 'refresh_token') {
        return handleRefreshTokenGrant(fastify, body, reply);
      }
      return sendTokenError(reply, 'unsupported_grant_type', 'Unsupported grant_type.');
    },
  );

  fastify.post<{ Body: RevokeRequestBody }>(
    '/api/oauth/revoke',
    async (request: FastifyRequest<{ Body: RevokeRequestBody }>, reply) => {
      const token = readNonEmptyString(request.body?.token);
      if (token) {
        await fastify.oauthServerStore!.revokeToken({ token });
      }
      return reply.status(200).send({});
    },
  );
}
