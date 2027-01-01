import Fastify, { type FastifyInstance } from 'fastify';
import { expect } from 'vitest';
import { registerPostgresTestDatabase } from '../plugins/database/postgres-test-helper.test-utils';
import sessionPlugin from '../plugins/session';
import { SESSION_COOKIE_NAME } from '../plugins/session/types';
import tenantsPlugin from '../plugins/tenants';
import accessTokenRoutes from './access-tokens';
import authRoutes from './auth';
import tenantRoutes from './tenants';

export const DAY_MS = 24 * 60 * 60 * 1000;

export async function createAccessTokenTestServer(): Promise<FastifyInstance> {
  const server = Fastify();
  await server.register(sessionPlugin);
  await registerPostgresTestDatabase(server);
  await server.register(tenantsPlugin, { enabled: true });
  server.decorate('authPolicy', {
    allowRegistration: true,
    allowOAuthAutoProvisioning: true,
  });

  authRoutes(server, { rateLimit: { max: 100, timeWindow: 60_000 } });
  accessTokenRoutes(server);
  tenantRoutes(server);

  server.post(
    '/api/test/write-route',
    {
      config: { tokenAccess: 'write' },
      preHandler: server.requireAuthenticatedSession,
    },
    async (request, reply) => {
      await reply.send({
        userId: request.authenticatedSession?.userId,
        token: request.authenticatedSession?.token,
      });
    },
  );

  server.post<{ Params: { tenantId: string } }>(
    '/api/tenants/:tenantId/test-editor-route',
    {
      config: { tokenAccess: 'write' },
      preHandler: server.requireTenantMembership('editor'),
    },
    async (request, reply) => {
      await reply.send({ tenantId: request.params.tenantId });
    },
  );

  return server;
}

export async function loginForAccessTokenTest(
  server: FastifyInstance,
  email: string,
  password: string,
): Promise<Record<string, string>> {
  const res = await server.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password },
  });
  expect(res.statusCode).toBe(200);
  const cookie = res.cookies.find((item) => item.name === SESSION_COOKIE_NAME);
  expect(cookie).toBeDefined();
  return { [SESSION_COOKIE_NAME]: cookie?.value ?? '' };
}
