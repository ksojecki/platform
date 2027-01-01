import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import fp from 'fastify-plugin';
import { TENANT_ERROR_CODES, type TenantRole } from '@ksojecki/platform-shared';
import type { TenantMembershipRecord } from '../database/postgresTenantStore';

const ROLE_RANK: Record<TenantRole, number> = {
  viewer: 1,
  editor: 2,
  owner: 3,
};

export interface TenantsPluginOptions {
  enabled: boolean;
}

declare module 'fastify' {
  interface FastifyInstance {
    tenancyEnabled: boolean;
    requireTenantMembership: (minRole: TenantRole) => preHandlerAsyncHookHandler;
  }

  interface FastifyRequest {
    tenantMembership: TenantMembershipRecord | undefined;
  }
}

function extractTenantId(params: unknown): string {
  const candidate = (params as { tenantId?: unknown } | undefined)?.tenantId;
  return typeof candidate === 'string' ? candidate.trim() : '';
}

async function authorizeTenantRequest(
  fastify: FastifyInstance,
  request: Parameters<preHandlerAsyncHookHandler>[0],
  reply: Parameters<preHandlerAsyncHookHandler>[1],
  minRole: TenantRole,
): Promise<void> {
  const tenantId = extractTenantId(request.params);
  if (!tenantId) {
    await reply.status(400).send({ message: 'Tenant id is required.' });
    return;
  }
  const membership = await fastify.tenantStore.getMembership(
    tenantId,
    request.authenticatedSession!.userId,
  );
  if (membership === undefined) {
    await reply.status(403).send({
      message: 'You do not have access to this space.',
      code: TENANT_ERROR_CODES.accessDenied,
    });
    return;
  }
  if (ROLE_RANK[membership.role] < ROLE_RANK[minRole]) {
    await reply.status(403).send({
      message: 'You do not have permission for this action.',
      code: TENANT_ERROR_CODES.roleRequired,
    });
    return;
  }
  request.tenantMembership = membership;
}

export function createRequireTenantMembership(
  fastify: FastifyInstance,
  minRole: TenantRole,
): preHandlerAsyncHookHandler {
  return async function requireTenantMembership(request, reply) {
    if (request.authenticatedSession === undefined) {
      await fastify.requireAuthenticatedSession.call(fastify, request, reply);
      if (reply.sent || request.authenticatedSession === undefined) {
        return;
      }
    }
    await authorizeTenantRequest(fastify, request, reply, minRole);
  };
}

export default fp<TenantsPluginOptions>(async function tenantsPlugin(
  fastify: FastifyInstance,
  opts,
) {
  fastify.decorate('tenancyEnabled', opts.enabled);
  fastify.decorateRequest('tenantMembership', undefined);
  fastify.decorate('requireTenantMembership', (minRole: TenantRole) =>
    createRequireTenantMembership(fastify, minRole),
  );
});
