import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  MIN_PASSWORD_LENGTH,
  TENANT_ERROR_CODES,
  type RegisterFromInvitationRequestBody,
} from '@ksojecki/platform-shared';
import { toAuthUser } from './auth-user';
import { isValidEmailAddress } from './emailValidation';

export interface InvitationRouteOptions {
  rateLimit?: { max: number; timeWindow: number };
}

const DEFAULT_INVITATION_RATE_LIMIT = { max: 20, timeWindow: 15 * 60 * 1000 };

function rateLimitedResponse() {
  return { statusCode: 429, message: 'Too many attempts. Try again later.' };
}

function sendUnavailable(reply: FastifyReply) {
  return reply.status(410).send({
    message: 'This invitation is invalid, expired, or has already been used.',
    code: TENANT_ERROR_CODES.invitationUnavailable,
  });
}

function readTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readRegisterBody(body: unknown): RegisterFromInvitationRequestBody | undefined {
  if (typeof body !== 'object' || body === null) {
    return undefined;
  }
  const record = body as Partial<RegisterFromInvitationRequestBody>;
  const email = readTrimmedString(record.email);
  const name = readTrimmedString(record.name);
  const surname = readTrimmedString(record.surname);
  const password =
    typeof record.password === 'string' && record.password.length > 0 ? record.password : undefined;
  if (!email || !name || !surname || !password) {
    return undefined;
  }
  return { email, name, surname, password };
}

async function handleInspectInvitation(
  fastify: FastifyInstance,
  request: FastifyRequest<{ Params: { token: string } }>,
  reply: FastifyReply,
): Promise<void> {
  reply.header('Cache-Control', 'no-store');
  const info = await fastify.tenantStore.inspectInvitation(request.params.token);
  if (!info) {
    await sendUnavailable(reply);
    return;
  }
  await reply.send(info);
}

async function handleAcceptInvitation(
  fastify: FastifyInstance,
  request: FastifyRequest<{ Params: { token: string } }>,
  reply: FastifyReply,
): Promise<void> {
  reply.header('Cache-Control', 'no-store');
  const session = request.authenticatedSession;
  if (!session) {
    return;
  }
  const result = await fastify.tenantStore.acceptInvitation(
    request.params.token,
    session.userId,
    session.userEmail,
  );
  switch (result.status) {
    case 'accepted':
      await reply.send({ tenant: result.tenant });
      return;
    case 'unavailable':
      await sendUnavailable(reply);
      return;
    case 'email_mismatch':
      await reply.status(403).send({
        message: 'This invitation is restricted to a different email address.',
        code: TENANT_ERROR_CODES.invitationEmailMismatch,
      });
      return;
    case 'already_member':
      await reply.status(409).send({
        message: 'You are already a member of this space.',
        code: TENANT_ERROR_CODES.invitationAlreadyMember,
      });
      return;
  }
}

function validateRegisterPayload(
  body: unknown,
): { ok: true; payload: RegisterFromInvitationRequestBody } | { ok: false; message: string } {
  const payload = readRegisterBody(body);
  if (!payload) {
    return { ok: false, message: 'Email, name, surname, and password are required.' };
  }
  if (!isValidEmailAddress(payload.email)) {
    return { ok: false, message: 'A valid email address is required.' };
  }
  if (payload.password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      message: `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    };
  }
  return { ok: true, payload };
}

async function handleRegisterFromInvitation(
  fastify: FastifyInstance,
  request: FastifyRequest<{ Params: { token: string }; Body: RegisterFromInvitationRequestBody }>,
  reply: FastifyReply,
): Promise<void> {
  reply.header('Cache-Control', 'no-store');
  const validated = validateRegisterPayload(request.body);
  if (!validated.ok) {
    await reply.status(400).send({ message: validated.message });
    return;
  }

  const result = await fastify.tenantStore.registerFromInvitation(
    request.params.token,
    validated.payload,
  );
  switch (result.status) {
    case 'registered':
      await reply.startSession(result.user.id);
      await reply.status(201).send({
        user: await toAuthUser(fastify, result.user),
        tenant: result.tenant,
      });
      return;
    case 'unavailable':
      await sendUnavailable(reply);
      return;
    case 'email_mismatch':
      await reply.status(403).send({
        message: 'This invitation is restricted to a different email address.',
        code: TENANT_ERROR_CODES.invitationEmailMismatch,
      });
      return;
    case 'email_exists':
      await reply.status(409).send({
        message: 'A user with this email already exists. Sign in to accept this invitation.',
      });
      return;
  }
}

export default function invitationRoutes(
  fastify: FastifyInstance,
  options: InvitationRouteOptions = {},
) {
  const rateLimitConfig = {
    rateLimit: {
      ...(options.rateLimit ?? DEFAULT_INVITATION_RATE_LIMIT),
      errorResponseBuilder: rateLimitedResponse,
    },
  };

  fastify.register(async (limited) => {
    await limited.register(rateLimit, { global: false });

    limited.get<{ Params: { token: string } }>(
      '/api/invitations/:token',
      { config: rateLimitConfig },
      (request, reply) => handleInspectInvitation(fastify, request, reply),
    );

    limited.post<{ Params: { token: string } }>(
      '/api/invitations/:token/accept',
      {
        config: rateLimitConfig,
        preHandler: fastify.requireAuthenticatedSession,
      },
      (request, reply) => handleAcceptInvitation(fastify, request, reply),
    );

    limited.post<{ Params: { token: string }; Body: RegisterFromInvitationRequestBody }>(
      '/api/invitations/:token/register',
      { config: rateLimitConfig },
      (request, reply) => handleRegisterFromInvitation(fastify, request, reply),
    );
  });
}
