import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { TENANT_ERROR_CODES } from '@ksojecki/platform-shared';
import { registerPostgresTestDatabase } from '../plugins/database/postgres-test-helper.test-utils';
import sessionPlugin from '../plugins/session';
import { SESSION_COOKIE_NAME } from '../plugins/session/types';
import tenantsPlugin from '../plugins/tenants';
import authRoutes from './auth';
import tenantRoutes from './tenants';
import invitationRoutes from './invitations';

async function createMultitenantServer() {
  const server = Fastify();
  await server.register(sessionPlugin);
  await registerPostgresTestDatabase(server);
  await server.register(tenantsPlugin, { enabled: true });
  server.decorate('authPolicy', {
    allowRegistration: false,
    allowOAuthAutoProvisioning: false,
  });
  authRoutes(server, { rateLimit: { max: 100, timeWindow: 60_000 } });
  tenantRoutes(server);
  invitationRoutes(server, { rateLimit: { max: 100, timeWindow: 60_000 } });
  return server;
}

function getSessionCookie(response: { cookies: Array<{ name: string; value: string }> }): string {
  const cookie = response.cookies.find((c) => c.name === SESSION_COOKIE_NAME);
  if (!cookie) {
    throw new Error('Missing session cookie');
  }
  return cookie.value;
}

describe.skipIf(!process.env.SERVER_PLATFORM_POSTGRES_TEST_URL)(
  'tenant and invitation routes (integration)',
  () => {
    it('provisions personal space, creates shared space, invites guest with closed registration, and revokes immediately', async () => {
      const server = await createMultitenantServer();
      try {
        const login = await server.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: { email: 'admin@example.test', password: 'admin1234' },
        });
        expect(login.statusCode).toBe(200);
        const ownerCookie = getSessionCookie(login);

        // Personal space exists
        const initialTenants = await server.inject({
          method: 'GET',
          url: '/api/tenants',
          cookies: { [SESSION_COOKIE_NAME]: ownerCookie },
        });
        expect(initialTenants.statusCode).toBe(200);
        expect(initialTenants.json().tenants).toHaveLength(1);
        expect(initialTenants.json().tenants[0].kind).toBe('personal');

        // Create shared space
        const created = await server.inject({
          method: 'POST',
          url: '/api/tenants',
          cookies: { [SESSION_COOKIE_NAME]: ownerCookie },
          payload: { name: 'Bistro Roma' },
        });
        expect(created.statusCode).toBe(201);
        const bistroId: string = created.json().id;

        // Create invitation for guest
        const inviteRes = await server.inject({
          method: 'POST',
          url: `/api/tenants/${bistroId}/invitations`,
          cookies: { [SESSION_COOKIE_NAME]: ownerCookie },
          payload: { role: 'viewer', email: 'chef@example.com' },
        });
        expect(inviteRes.statusCode).toBe(201);
        expect(inviteRes.headers['cache-control']).toBe('no-store');
        const token: string = inviteRes.json().token;

        // Public inspect
        const inspect = await server.inject({ method: 'GET', url: `/api/invitations/${token}` });
        expect(inspect.statusCode).toBe(200);
        expect(inspect.json()).toMatchObject({
          tenantId: bistroId,
          tenantName: 'Bistro Roma',
          role: 'viewer',
          email: 'chef@example.com',
        });

        // Wrong email rejected
        const wrongEmail = await server.inject({
          method: 'POST',
          url: `/api/invitations/${token}/register`,
          payload: {
            email: 'other@example.com',
            name: 'Other',
            surname: 'User',
            password: 'password123',
          },
        });
        expect(wrongEmail.statusCode).toBe(403);
        expect(wrongEmail.json().code).toBe(TENANT_ERROR_CODES.invitationEmailMismatch);

        // Guest registers via invite even with allowRegistration: false
        const reg = await server.inject({
          method: 'POST',
          url: `/api/invitations/${token}/register`,
          payload: {
            email: 'chef@example.com',
            name: 'Chef',
            surname: 'Mario',
            password: 'password123',
          },
        });
        expect(reg.statusCode).toBe(201);
        const chefId: string = reg.json().user.id;
        const chefCookie = getSessionCookie(reg);

        // Token is single-use
        const reused = await server.inject({ method: 'GET', url: `/api/invitations/${token}` });
        expect(reused.statusCode).toBe(410);

        // Owner can list members; non-owner chef cannot list members or rename
        const membersAsOwner = await server.inject({
          method: 'GET',
          url: `/api/tenants/${bistroId}/members`,
          cookies: { [SESSION_COOKIE_NAME]: ownerCookie },
        });
        expect(membersAsOwner.statusCode).toBe(200);

        const membersAsChef = await server.inject({
          method: 'GET',
          url: `/api/tenants/${bistroId}/members`,
          cookies: { [SESSION_COOKIE_NAME]: chefCookie },
        });
        expect(membersAsChef.statusCode).toBe(403);
        expect(membersAsChef.json().code).toBe(TENANT_ERROR_CODES.roleRequired);

        const renameAsChef = await server.inject({
          method: 'PATCH',
          url: `/api/tenants/${bistroId}`,
          cookies: { [SESSION_COOKIE_NAME]: chefCookie },
          payload: { name: 'Hacked' },
        });
        expect(renameAsChef.statusCode).toBe(403);
        expect(renameAsChef.json().code).toBe(TENANT_ERROR_CODES.roleRequired);

        // Owner revokes chef's access
        const revoke = await server.inject({
          method: 'DELETE',
          url: `/api/tenants/${bistroId}/members/${chefId}`,
          cookies: { [SESSION_COOKIE_NAME]: ownerCookie },
        });
        expect(revoke.statusCode).toBe(204);

        // Chef immediately loses access
        const afterRevoke = await server.inject({
          method: 'GET',
          url: `/api/tenants/${bistroId}/members`,
          cookies: { [SESSION_COOKIE_NAME]: chefCookie },
        });
        expect(afterRevoke.statusCode).toBe(403);
        expect(afterRevoke.json().code).toBe(TENANT_ERROR_CODES.accessDenied);
      } finally {
        await server.close();
      }
    });
  },
);
