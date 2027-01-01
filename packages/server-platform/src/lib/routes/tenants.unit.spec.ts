import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { TENANT_ERROR_CODES } from '@ksojecki/platform-shared';
import tenantsPlugin from '../plugins/tenants';
import tenantRoutes from './tenants';
import invitationRoutes from './invitations';
import profileRoutes from './profile';

function mockSession(userId: string, email = 'user@example.com') {
  return {
    token: 'tok',
    userId,
    expiresAt: Date.now() + 60_000,
    userEmail: email,
    userName: 'Test',
    userSurname: 'User',
    userDisplayName: 'Test User',
    userAvatarUrl: null,
    userRole: 'user' as const,
  };
}

describe('tenant & invitation routes (unit)', () => {
  it('returns TENANT_ACCESS_DENIED for non-members and TENANT_ROLE_REQUIRED for insufficient role', async () => {
    const server = Fastify();
    const getMembership = vi.fn<(tenantId: string) => Promise<unknown>>(async (tenantId: string) =>
      tenantId === 't-viewer'
        ? {
            tenantId: 't-viewer',
            userId: 'u-1',
            role: 'viewer' as const,
            tenantKind: 'shared' as const,
            tenantName: 'Bistro',
            ownerUserId: 'u-owner',
          }
        : undefined,
    );
    server.decorate('tenantStore', {
      getMembership,
      listMembers: vi.fn<() => Promise<unknown[]>>(async () => []),
    } as never);
    server.decorate('requireAuthenticatedSession', async (request) => {
      request.authenticatedSession = mockSession('u-1');
    });
    await server.register(tenantsPlugin, { enabled: true });
    tenantRoutes(server);

    try {
      const denied = await server.inject({ method: 'GET', url: '/api/tenants/t-other/members' });
      expect(denied.statusCode).toBe(403);
      expect(denied.json()).toMatchObject({ code: TENANT_ERROR_CODES.accessDenied });

      const viewerMembersBlocked = await server.inject({
        method: 'GET',
        url: '/api/tenants/t-viewer/members',
      });
      expect(viewerMembersBlocked.statusCode).toBe(403);
      expect(viewerMembersBlocked.json()).toMatchObject({ code: TENANT_ERROR_CODES.roleRequired });

      const roleBlocked = await server.inject({
        method: 'PATCH',
        url: '/api/tenants/t-viewer',
        payload: { name: 'Renamed' },
      });
      expect(roleBlocked.statusCode).toBe(403);
      expect(roleBlocked.json()).toMatchObject({ code: TENANT_ERROR_CODES.roleRequired });
    } finally {
      await server.close();
    }
  });

  it('sets Cache-Control: no-store and maps invitation error codes', async () => {
    const server = Fastify();
    const inspectInvitation = vi.fn<() => Promise<undefined>>(async () => undefined);
    const acceptInvitation = vi
      .fn<() => Promise<{ status: string }>>()
      .mockResolvedValueOnce({ status: 'already_member' })
      .mockResolvedValueOnce({ status: 'email_mismatch' })
      .mockResolvedValueOnce({ status: 'unavailable' });
    const registerFromInvitation = vi.fn<() => void>();

    server.decorate('tenantStore', {
      inspectInvitation,
      acceptInvitation,
      registerFromInvitation,
    } as never);
    server.decorate('requireAuthenticatedSession', async (request) => {
      request.authenticatedSession = mockSession('u-1');
    });
    invitationRoutes(server);

    try {
      const inspect = await server.inject({ method: 'GET', url: '/api/invitations/bad-token' });
      expect(inspect.statusCode).toBe(410);
      expect(inspect.headers['cache-control']).toBe('no-store');
      expect(inspect.json()).toMatchObject({ code: TENANT_ERROR_CODES.invitationUnavailable });

      const already = await server.inject({
        method: 'POST',
        url: '/api/invitations/tok/accept',
      });
      expect(already.statusCode).toBe(409);
      expect(already.headers['cache-control']).toBe('no-store');
      expect(already.json()).toMatchObject({ code: TENANT_ERROR_CODES.invitationAlreadyMember });

      const mismatch = await server.inject({
        method: 'POST',
        url: '/api/invitations/tok/accept',
      });
      expect(mismatch.statusCode).toBe(403);
      expect(mismatch.json()).toMatchObject({
        code: TENANT_ERROR_CODES.invitationEmailMismatch,
      });

      const unavailable = await server.inject({
        method: 'POST',
        url: '/api/invitations/tok/accept',
      });
      expect(unavailable.statusCode).toBe(410);
      expect(unavailable.json()).toMatchObject({
        code: TENANT_ERROR_CODES.invitationUnavailable,
      });

      const badEmail = await server.inject({
        method: 'POST',
        url: '/api/invitations/tok/register',
        payload: {
          email: 'not-an-email',
          name: 'Ada',
          surname: 'Lovelace',
          password: 'password123',
        },
      });
      expect(badEmail.statusCode).toBe(400);

      const incompatibleEmail = await server.inject({
        method: 'POST',
        url: '/api/invitations/tok/register',
        payload: {
          email: 'sam!alerts@example.com',
          name: 'Sam',
          surname: 'Alerts',
          password: 'password123',
        },
      });
      expect(incompatibleEmail.statusCode).toBe(400);
      expect(registerFromInvitation).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });

  it('isolates GET /api/users/:id/avatar across tenants when tenancy is enabled', async () => {
    const server = Fastify();
    const usersShareTenant = vi.fn<(a: string, b: string) => Promise<boolean>>(
      async (_a: string, b: string) => b === 'u-teammate',
    );
    const getAvatar = vi.fn<() => Promise<Buffer>>(async () => Buffer.from('fake-webp'));
    server.decorate('tenantStore', { usersShareTenant } as never);
    server.decorate('profileStore', { getAvatar } as never);
    server.decorate('requireAuthenticatedSession', async (request) => {
      request.authenticatedSession = mockSession('u-self');
    });
    await server.register(tenantsPlugin, { enabled: true });
    profileRoutes(server);

    try {
      const selfRes = await server.inject({ method: 'GET', url: '/api/users/u-self/avatar' });
      expect(selfRes.statusCode).toBe(200);

      const teammateRes = await server.inject({
        method: 'GET',
        url: '/api/users/u-teammate/avatar',
      });
      expect(teammateRes.statusCode).toBe(200);

      const strangerRes = await server.inject({
        method: 'GET',
        url: '/api/users/u-stranger/avatar',
      });
      expect(strangerRes.statusCode).toBe(404);
    } finally {
      await server.close();
    }
  });
});
