import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  TENANT_NAME_MAX_LENGTH,
  type CreateTenantInvitationRequestBody,
  type CreateTenantRequestBody,
  type TenantRole,
  type UpdateTenantRequestBody,
} from '@ksojecki/platform-shared';
import { isValidEmailAddress } from './emailValidation';
import { registerTenantMemberRoutes } from './tenantMemberRoutes';

const VALID_TENANT_ROLES: readonly TenantRole[] = ['owner', 'editor', 'viewer'];

function readTenantName(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null || !('name' in body)) {
    return undefined;
  }
  const { name } = body as Partial<CreateTenantRequestBody>;
  if (typeof name !== 'string') {
    return undefined;
  }
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > TENANT_NAME_MAX_LENGTH) {
    return undefined;
  }
  return trimmed;
}

function isTenantRole(value: unknown): value is TenantRole {
  return typeof value === 'string' && VALID_TENANT_ROLES.includes(value as TenantRole);
}

function parseCreateInvitationInput(
  body: unknown,
): { error: string } | { role: TenantRole; email: string | undefined; expiresInDays?: number } {
  const record =
    typeof body === 'object' && body !== null
      ? (body as Partial<CreateTenantInvitationRequestBody>)
      : undefined;
  if (!record || !isTenantRole(record.role)) {
    return { error: 'Valid role (owner, editor, or viewer) is required.' };
  }
  const email = readOptionalEmail(record.email);
  if (email === null) {
    return { error: 'Enter a valid email address.' };
  }
  return { role: record.role, email, expiresInDays: record.expiresInDays };
}

async function handleCreateInvitation(
  fastify: FastifyInstance,
  request: FastifyRequest<{
    Params: { tenantId: string };
    Body: CreateTenantInvitationRequestBody;
  }>,
  reply: FastifyReply,
): Promise<void> {
  const session = request.authenticatedSession;
  if (!session) {
    return;
  }
  const parsed = parseCreateInvitationInput(request.body);
  if ('error' in parsed) {
    await reply.status(400).send({ message: parsed.error });
    return;
  }
  const result = await fastify.tenantStore.createInvitation({
    tenantId: request.params.tenantId,
    invitedByUserId: session.userId,
    ...parsed,
  });
  await sendCreateInvitationResult(reply, result);
}

async function sendCreateInvitationResult(
  reply: FastifyReply,
  result: Awaited<ReturnType<FastifyInstance['tenantStore']['createInvitation']>>,
): Promise<void> {
  if (result.status === 'not_found') {
    await reply.status(404).send({ message: 'Space not found.' });
    return;
  }
  if (result.status === 'personal_owner_forbidden') {
    await reply
      .status(400)
      .send({ message: 'Personal space invitations cannot grant the owner role.' });
    return;
  }
  reply.header('Cache-Control', 'no-store');
  await reply.status(201).send({ invitation: result.invitation, token: result.token });
}

function readOptionalEmail(value: unknown): string | undefined | null {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (!isValidEmailAddress(trimmed)) {
    return null;
  }
  return trimmed;
}

function registerTenantCrudRoutes(fastify: FastifyInstance) {
  fastify.get(
    '/api/tenants',
    {
      config: { tokenAccess: 'read' },
      preHandler: fastify.requireAuthenticatedSession,
    },
    async (request, reply) => {
      const session = request.authenticatedSession;
      if (!session) {
        return;
      }
      const tenants = await fastify.tenantStore.listUserTenants(session.userId);
      await reply.send({ tenants });
    },
  );

  fastify.post<{ Body: CreateTenantRequestBody }>(
    '/api/tenants',
    { preHandler: fastify.requireAuthenticatedSession },
    async (request, reply) => {
      const session = request.authenticatedSession;
      if (!session) {
        return;
      }
      const name = readTenantName(request.body);
      if (name === undefined) {
        await reply.status(400).send({
          message: `Space name is required and must be at most ${TENANT_NAME_MAX_LENGTH} characters.`,
        });
        return;
      }
      const tenant = await fastify.tenantStore.createSharedTenant(session.userId, name);
      await reply.status(201).send(tenant);
    },
  );

  fastify.patch<{ Params: { tenantId: string }; Body: UpdateTenantRequestBody }>(
    '/api/tenants/:tenantId',
    { preHandler: fastify.requireTenantMembership('owner') },
    async (request, reply) => {
      const name = readTenantName(request.body);
      if (name === undefined) {
        await reply.status(400).send({
          message: `Space name is required and must be at most ${TENANT_NAME_MAX_LENGTH} characters.`,
        });
        return;
      }
      const updated = await fastify.tenantStore.updateTenantName(request.params.tenantId, name);
      if (!updated) {
        await reply.status(404).send({ message: 'Space not found.' });
        return;
      }
      await reply.send(updated);
    },
  );

  fastify.delete<{ Params: { tenantId: string } }>(
    '/api/tenants/:tenantId',
    { preHandler: fastify.requireTenantMembership('owner') },
    async (request, reply) => {
      const result = await fastify.tenantStore.deleteSharedTenant(request.params.tenantId);
      if (result === 'personal_forbidden') {
        await reply.status(409).send({ message: 'Personal space cannot be deleted.' });
        return;
      }
      if (result === 'not_found') {
        await reply.status(404).send({ message: 'Space not found.' });
        return;
      }
      await reply.status(204).send();
    },
  );
}

function registerTenantInvitationManagementRoutes(fastify: FastifyInstance) {
  const ownerPre = { preHandler: fastify.requireTenantMembership('owner') };
  fastify.get<{ Params: { tenantId: string } }>(
    '/api/tenants/:tenantId/invitations',
    ownerPre,
    async (request, reply) => {
      await reply.send({
        invitations: await fastify.tenantStore.listPendingInvitations(request.params.tenantId),
      });
    },
  );
  fastify.post<{ Params: { tenantId: string }; Body: CreateTenantInvitationRequestBody }>(
    '/api/tenants/:tenantId/invitations',
    ownerPre,
    (request, reply) => handleCreateInvitation(fastify, request, reply),
  );
  fastify.delete<{ Params: { tenantId: string; invitationId: string } }>(
    '/api/tenants/:tenantId/invitations/:invitationId',
    ownerPre,
    async (request, reply) => {
      const revoked = await fastify.tenantStore.revokeInvitation(
        request.params.tenantId,
        request.params.invitationId,
      );
      await (revoked
        ? reply.status(204).send()
        : reply.status(404).send({ message: 'Invitation not found.' }));
    },
  );
}

export default function tenantRoutes(fastify: FastifyInstance) {
  registerTenantCrudRoutes(fastify);
  registerTenantMemberRoutes(fastify);
  registerTenantInvitationManagementRoutes(fastify);
}
