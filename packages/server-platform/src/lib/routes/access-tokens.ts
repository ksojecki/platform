import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  PERSONAL_ACCESS_TOKEN_DEFAULT_TTL_DAYS,
  PERSONAL_ACCESS_TOKEN_MAX_ACTIVE,
  PERSONAL_ACCESS_TOKEN_MAX_TTL_DAYS,
  PERSONAL_ACCESS_TOKEN_NAME_MAX_LENGTH,
  PERSONAL_ACCESS_TOKEN_SCOPES,
  type CreatePersonalAccessTokenRequestBody,
  type CreatePersonalAccessTokenResponseBody,
  type PersonalAccessTokenScope,
  type PersonalAccessTokensListResponseBody,
} from '@ksojecki/platform-shared';

const VALID_SCOPES = new Set<string>(PERSONAL_ACCESS_TOKEN_SCOPES);

interface ParsedCreateTokenInput {
  name: string;
  scopes: PersonalAccessTokenScope[];
  expiresInDays: number;
}

function readTokenName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > PERSONAL_ACCESS_TOKEN_NAME_MAX_LENGTH) {
    return undefined;
  }
  return trimmed;
}

function readTokenScopes(raw: unknown): PersonalAccessTokenScope[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) {
    return undefined;
  }
  const unique = new Set<PersonalAccessTokenScope>();
  for (const item of raw) {
    if (typeof item !== 'string' || !VALID_SCOPES.has(item)) {
      return undefined;
    }
    unique.add(item as PersonalAccessTokenScope);
  }
  return [...unique];
}

function readExpiresInDays(raw: unknown): number | undefined {
  if (raw === undefined) {
    return PERSONAL_ACCESS_TOKEN_DEFAULT_TTL_DAYS;
  }
  if (
    typeof raw !== 'number' ||
    !Number.isInteger(raw) ||
    raw < 1 ||
    raw > PERSONAL_ACCESS_TOKEN_MAX_TTL_DAYS
  ) {
    return undefined;
  }
  return raw;
}

function parseCreateTokenInput(body: unknown): ParsedCreateTokenInput | { error: string } {
  const record =
    typeof body === 'object' && body !== null
      ? (body as Partial<CreatePersonalAccessTokenRequestBody>)
      : undefined;

  const name = readTokenName(record?.name);
  if (name === undefined) {
    return {
      error: `Token name is required and must be at most ${PERSONAL_ACCESS_TOKEN_NAME_MAX_LENGTH} characters.`,
    };
  }

  const scopes = readTokenScopes(record?.scopes);
  if (scopes === undefined) {
    return { error: 'Select at least one valid scope (read or write).' };
  }

  const expiresInDays = readExpiresInDays(record?.expiresInDays);
  if (expiresInDays === undefined) {
    return {
      error: `Expiry must be an integer between 1 and ${PERSONAL_ACCESS_TOKEN_MAX_TTL_DAYS} days.`,
    };
  }

  return { name, scopes, expiresInDays };
}

async function handleCreateAccessToken(
  fastify: FastifyInstance,
  request: FastifyRequest<{ Body: CreatePersonalAccessTokenRequestBody }>,
  reply: FastifyReply,
): Promise<void> {
  const session = request.authenticatedSession;
  if (session === undefined) {
    return;
  }

  const parsed = parseCreateTokenInput(request.body);
  if ('error' in parsed) {
    return reply.status(400).send({ message: parsed.error });
  }

  const result = await fastify.authStore.createAccessToken({
    userId: session.userId,
    ...parsed,
  });
  if (result.status === 'limit_reached') {
    return reply.status(409).send({
      message: `You can have at most ${PERSONAL_ACCESS_TOKEN_MAX_ACTIVE} active access tokens.`,
    });
  }

  reply.header('Cache-Control', 'no-store');
  return reply.status(201).send({
    token: result.token,
    plaintext: result.plaintext,
  } satisfies CreatePersonalAccessTokenResponseBody);
}

export default function accessTokenRoutes(fastify: FastifyInstance): void {
  fastify.get(
    '/api/auth/tokens',
    { preHandler: fastify.requireAuthenticatedSession },
    async (request, reply) => {
      const session = request.authenticatedSession;
      if (session === undefined) {
        return;
      }

      const tokens = await fastify.authStore.listAccessTokens(session.userId);
      const response: PersonalAccessTokensListResponseBody = { tokens };
      reply.header('Cache-Control', 'no-store');
      await reply.send(response);
    },
  );

  fastify.post<{ Body: CreatePersonalAccessTokenRequestBody }>(
    '/api/auth/tokens',
    { preHandler: fastify.requireAuthenticatedSession },
    (request, reply) => handleCreateAccessToken(fastify, request, reply),
  );

  fastify.delete<{ Params: { id: string } }>(
    '/api/auth/tokens/:id',
    { preHandler: fastify.requireAuthenticatedSession },
    async (request, reply) => {
      const session = request.authenticatedSession;
      if (session === undefined) {
        return;
      }

      const revoked = await fastify.authStore.revokeAccessToken(session.userId, request.params.id);
      if (!revoked) {
        await reply.status(404).send({ message: 'Access token not found.' });
        return;
      }
      await reply.status(204).send();
    },
  );
}
