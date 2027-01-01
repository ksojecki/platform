import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  CreatePersonalAccessTokenResponseBody,
  PersonalAccessTokensListResponseBody,
  TenantsListResponse,
} from '@ksojecki/platform-shared';
import {
  createAccessTokenTestServer,
  loginForAccessTokenTest,
} from './access-tokens-test-fixture.test-utils';

describe.skipIf(!process.env.SERVER_PLATFORM_POSTGRES_TEST_URL)(
  'personal access token authentication, revocation, and isolation',
  () => {
    const servers: FastifyInstance[] = [];

    afterEach(async () => {
      const toClose = servers.splice(0, servers.length);
      await Promise.all(toClose.map((server) => server.close()));
    });

    it('rejects expired, revoked, malformed, or unknown tokens with 401 without cookie fallback or clearing cookies', async () => {
      const server = await createAccessTokenTestServer();
      servers.push(server);
      const cookies = await loginForAccessTokenTest(server, 'admin@example.test', 'admin1234');

      const created = (
        await server.inject({
          method: 'POST',
          url: '/api/auth/tokens',
          cookies,
          payload: { name: 'to-revoke', scopes: ['read'] },
        })
      ).json<CreatePersonalAccessTokenResponseBody>();

      const revokeRes = await server.inject({
        method: 'DELETE',
        url: `/api/auth/tokens/${created.token.id}`,
        cookies,
      });
      expect(revokeRes.statusCode).toBe(204);

      const revokedRes = await server.inject({
        method: 'GET',
        url: '/api/tenants',
        cookies,
        headers: { Authorization: `Bearer ${created.plaintext}` },
      });
      expect(revokedRes.statusCode).toBe(401);
      expect(revokedRes.json()).toEqual({ message: 'Not authenticated.' });
      expect(revokedRes.headers['set-cookie']).toBeUndefined();

      const malformedRes = await server.inject({
        method: 'GET',
        url: '/api/tenants',
        cookies,
        headers: { Authorization: 'Bearer not-a-pat' },
      });
      expect(malformedRes.statusCode).toBe(401);
      expect(malformedRes.headers['set-cookie']).toBeUndefined();

      const stillSignedIn = await server.inject({
        method: 'GET',
        url: '/api/auth/session',
        cookies,
      });
      expect(stillSignedIn.statusCode).toBe(200);

      const expCreated = (
        await server.inject({
          method: 'POST',
          url: '/api/auth/tokens',
          cookies,
          payload: { name: 'expiring', scopes: ['read'], expiresInDays: 1 },
        })
      ).json<CreatePersonalAccessTokenResponseBody>();
      await server.databaseBackend.query(
        'UPDATE personal_access_tokens SET expires_at = 1 WHERE id = $1',
        [expCreated.token.id],
      );

      const expiredRes = await server.inject({
        method: 'GET',
        url: '/api/tenants',
        headers: { Authorization: `Bearer ${expCreated.plaintext}` },
      });
      expect(expiredRes.statusCode).toBe(401);
      expect(expiredRes.json()).toEqual({ message: 'Not authenticated.' });
    });

    it('isolates tokens between users, cascades on user delete, keeps non-opted-in routes cookie-only, and survives password change', async () => {
      const server = await createAccessTokenTestServer();
      servers.push(server);
      const adminCookies = await loginForAccessTokenTest(server, 'admin@example.test', 'admin1234');

      const otherUser = await server.authStore.createUser(
        'other@example.com',
        'Other',
        'User',
        'other1234',
      );
      const otherCookies = await loginForAccessTokenTest(server, 'other@example.com', 'other1234');

      const adminToken = (
        await server.inject({
          method: 'POST',
          url: '/api/auth/tokens',
          cookies: adminCookies,
          payload: { name: 'admin-rw', scopes: ['read', 'write'] },
        })
      ).json<CreatePersonalAccessTokenResponseBody>();

      const otherToken = (
        await server.inject({
          method: 'POST',
          url: '/api/auth/tokens',
          cookies: otherCookies,
          payload: { name: 'other-r', scopes: ['read'] },
        })
      ).json<CreatePersonalAccessTokenResponseBody>();

      const otherList = await server.inject({
        method: 'GET',
        url: '/api/auth/tokens',
        cookies: otherCookies,
      });
      expect(otherList.json<PersonalAccessTokensListResponseBody>().tokens).toHaveLength(1);
      expect(otherList.json<PersonalAccessTokensListResponseBody>().tokens[0]?.id).toBe(
        otherToken.token.id,
      );

      const crossRevoke = await server.inject({
        method: 'DELETE',
        url: `/api/auth/tokens/${adminToken.token.id}`,
        cookies: otherCookies,
      });
      expect(crossRevoke.statusCode).toBe(404);

      const mintWithToken = await server.inject({
        method: 'POST',
        url: '/api/auth/tokens',
        headers: { Authorization: `Bearer ${adminToken.plaintext}` },
        payload: { name: 'nested', scopes: ['read'] },
      });
      expect(mintWithToken.statusCode).toBe(401);

      const adminTenants = (
        await server.inject({
          method: 'GET',
          url: '/api/tenants',
          cookies: adminCookies,
        })
      ).json<TenantsListResponse>().tenants;
      const inviteWithToken = await server.inject({
        method: 'POST',
        url: `/api/tenants/${adminTenants[0]!.id}/invitations`,
        headers: { Authorization: `Bearer ${adminToken.plaintext}` },
        payload: { role: 'editor' },
      });
      expect(inviteWithToken.statusCode).toBe(401);

      const pwChange = await server.inject({
        method: 'POST',
        url: '/api/auth/password',
        cookies: adminCookies,
        payload: {
          currentPassword: 'admin1234',
          newPassword: 'newpassword1234',
          signOutOtherSessions: true,
        },
      });
      expect(pwChange.statusCode).toBe(204);

      const afterPwChange = await server.inject({
        method: 'GET',
        url: '/api/tenants',
        headers: { Authorization: `Bearer ${adminToken.plaintext}` },
      });
      expect(afterPwChange.statusCode).toBe(200);

      const logoutRes = await server.inject({
        method: 'POST',
        url: '/api/auth/logout',
        cookies: adminCookies,
        headers: { Authorization: `Bearer ${adminToken.plaintext}` },
      });
      expect(logoutRes.statusCode).toBe(204);

      const sessionAfterLogout = await server.inject({
        method: 'GET',
        url: '/api/auth/session',
        cookies: adminCookies,
      });
      expect(sessionAfterLogout.statusCode).toBe(401);

      const tokenAfterLogout = await server.inject({
        method: 'GET',
        url: '/api/tenants',
        headers: { Authorization: `Bearer ${adminToken.plaintext}` },
      });
      expect(tokenAfterLogout.statusCode).toBe(200);

      await server.databaseBackend.query('DELETE FROM users WHERE id = $1', [otherUser.id]);
      const countRes = await server.databaseBackend.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM personal_access_tokens WHERE user_id = $1',
        [otherUser.id],
      );
      expect(Number(countRes.rows[0]?.count)).toBe(0);
    });
  },
);
