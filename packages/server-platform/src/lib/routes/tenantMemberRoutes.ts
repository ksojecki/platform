import {
  TENANT_ERROR_CODES,
  type TenantRole,
  type UpdateTenantMemberRoleRequestBody,
} from '@ksojecki/platform-shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

function isTenantRole(value: unknown): value is TenantRole {
  return value === 'owner' || value === 'editor' || value === 'viewer';
}

async function handleMemberRoleUpdate(
  fastify: FastifyInstance,
  request: FastifyRequest<{
    Params: { tenantId: string; userId: string };
    Body: UpdateTenantMemberRoleRequestBody;
  }>,
  reply: FastifyReply,
): Promise<void> {
  const role =
    typeof request.body === 'object' && request.body !== null ? request.body.role : undefined;
  if (!isTenantRole(role)) {
    await reply.status(400).send({ message: 'Valid role (owner, editor, or viewer) is required.' });
    return;
  }
  const result = await fastify.tenantStore.updateMemberRole(
    request.params.tenantId,
    request.params.userId,
    role,
  );
  switch (result.status) {
    case 'updated':
      await reply.send(result.member);
      return;
    case 'not_found':
      await reply.status(404).send({ message: 'Member not found.' });
      return;
    case 'personal_owner_immutable':
      await reply.status(409).send({ message: 'Personal space owner role cannot be changed.' });
      return;
    case 'personal_owner_forbidden':
      await reply
        .status(400)
        .send({ message: 'Collaborators in a personal space cannot be promoted to owner.' });
      return;
    case 'last_owner':
      await reply.status(409).send({ message: 'A space must retain at least one owner.' });
      return;
  }
}

async function handleMemberRemoval(
  fastify: FastifyInstance,
  request: FastifyRequest<{ Params: { tenantId: string; userId: string } }>,
  reply: FastifyReply,
): Promise<void> {
  const membership = request.tenantMembership;
  const session = request.authenticatedSession;
  if (!membership || !session) {
    return;
  }
  const isSelf = session.userId === request.params.userId;
  if (membership.role !== 'owner' && !isSelf) {
    await reply.status(403).send({
      code: TENANT_ERROR_CODES.roleRequired,
      message: 'You do not have permission to remove this member.',
    });
    return;
  }

  const result = await fastify.tenantStore.removeMember(
    request.params.tenantId,
    request.params.userId,
  );
  switch (result.status) {
    case 'removed':
      await reply.status(204).send();
      return;
    case 'not_found':
      await reply.status(404).send({ message: 'Member not found.' });
      return;
    case 'personal_owner_immutable':
      await reply.status(409).send({ message: 'Personal space owner cannot be removed.' });
      return;
    case 'last_owner':
      await reply.status(409).send({ message: 'A space must retain at least one owner.' });
      return;
  }
}

export function registerTenantMemberRoutes(fastify: FastifyInstance) {
  fastify.get<{ Params: { tenantId: string } }>(
    '/api/tenants/:tenantId/members',
    { preHandler: fastify.requireTenantMembership('owner') },
    async (request, reply) => {
      const members = await fastify.tenantStore.listMembers(request.params.tenantId);
      await reply.send({ members });
    },
  );

  fastify.patch<{
    Params: { tenantId: string; userId: string };
    Body: UpdateTenantMemberRoleRequestBody;
  }>(
    '/api/tenants/:tenantId/members/:userId',
    { preHandler: fastify.requireTenantMembership('owner') },
    (request, reply) => handleMemberRoleUpdate(fastify, request, reply),
  );

  fastify.delete<{ Params: { tenantId: string; userId: string } }>(
    '/api/tenants/:tenantId/members/:userId',
    { preHandler: fastify.requireTenantMembership('viewer') },
    (request, reply) => handleMemberRemoval(fastify, request, reply),
  );
}
