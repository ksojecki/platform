import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  forEachSequential,
  type CreatePersonalAccessTokenResponseBody,
  type PersonalAccessTokensListResponseBody,
  type TenantsListResponse,
} from '@ksojecki/platform-shared';
import {
  createAccessTokenTestServer,
  DAY_MS,
  loginForAccessTokenTest,
} from './access-tokens-test-fixture.test-utils';

describe.skipIf(!process.env.SERVER_PLATFORM_POSTGRES_TEST_URL)(
  'personal access token routes and authentication',
  () => {
    const servers: FastifyInstance[] = [];

    afterEach(async () => {
      const toClose = servers.splice(0, servers.length);
      await Promise.all(toClose.map((server) => server.close()));
    });

    it('creates, lists without exposing plaintext or hash, and enforces the 20-token limit', async () => {
      const server = await createAccessTokenTestServer();
      servers.push(server);
      const cookies = await loginForAccessTokenTest(server, 'admin@example.test', 'admin1234');

      const beforeCreate = Date.now();
      const createRes = await server.inject({
        method: 'POST',
        url: '/api/auth/tokens',
        cookies,
        payload: { name: 'recipe import', scopes: ['read', 'write'] },
      });

      expect(createRes.statusCode).toBe(201);
      expect(createRes.headers['cache-control']).toBe('no-store');
      const created = createRes.json<CreatePersonalAccessTokenResponseBody>();
      expect(created.plaintext).toMatch(/^rmpat_[A-Za-z0-9_-]{43}$/);
      expect(created.token.name).toBe('recipe import');
      expect(created.token.scopes).toEqual(['read', 'write']);
      expect(created.token.prefix).toBe(created.plaintext.slice(0, 12));
      expect(created.token.lastUsedAt).toBeNull();
      expect(created.token.revokedAt).toBeNull();
      expect(created.token.expiresAt - created.token.createdAt).toBe(7 * DAY_MS);
      expect(created.token.createdAt).toBeGreaterThanOrEqual(beforeCreate - 2000);

      const listRes = await server.inject({
        method: 'GET',
        url: '/api/auth/tokens',
        cookies,
      });
      expect(listRes.statusCode).toBe(200);
      const listBody = listRes.json<PersonalAccessTokensListResponseBody>();
      expect(listBody.tokens).toHaveLength(1);
      expect(listBody.tokens[0]).toEqual(created.token);
      expect(JSON.stringify(listBody)).not.toContain(created.plaintext);
      expect(Object.keys(listBody.tokens[0] ?? {})).not.toContain('tokenHash');

      // Create 19 more active tokens to reach the limit of 20.
      const indices = Array.from({ length: 19 }, (_, idx) => idx + 2);
      await forEachSequential(indices, async (index) => {
        const res = await server.inject({
          method: 'POST',
          url: '/api/auth/tokens',
          cookies,
          payload: { name: `token-${index}`, scopes: ['read'] },
        });
        expect(res.statusCode).toBe(201);
      });

      const overLimitRes = await server.inject({
        method: 'POST',
        url: '/api/auth/tokens',
        cookies,
        payload: { name: 'token-21', scopes: ['read'] },
      });
      expect(overLimitRes.statusCode).toBe(409);

      const listAfterLimit = await server.inject({
        method: 'GET',
        url: '/api/auth/tokens',
        cookies,
      });
      expect(listAfterLimit.json<PersonalAccessTokensListResponseBody>().tokens).toHaveLength(20);
    });

    it('rejects invalid expiry, scopes, and names with 400', async () => {
      const server = await createAccessTokenTestServer();
      servers.push(server);
      const cookies = await loginForAccessTokenTest(server, 'admin@example.test', 'admin1234');

      const invalidPayloads = [
        { name: 'x', scopes: ['read'], expiresInDays: null },
        { name: 'x', scopes: ['read'], expiresInDays: 0 },
        { name: 'x', scopes: ['read'], expiresInDays: -5 },
        { name: 'x', scopes: ['read'], expiresInDays: 1.5 },
        { name: 'x', scopes: ['read'], expiresInDays: 400 },
        { name: 'x', scopes: [] },
        { name: 'x', scopes: ['admin'] },
        { name: '   ', scopes: ['read'] },
        { name: 'a'.repeat(81), scopes: ['read'] },
      ];

      await forEachSequential(invalidPayloads, async (payload) => {
        const res = await server.inject({
          method: 'POST',
          url: '/api/auth/tokens',
          cookies,
          payload,
        });
        expect(res.statusCode).toBe(400);
      });

      const listRes = await server.inject({
        method: 'GET',
        url: '/api/auth/tokens',
        cookies,
      });
      expect(listRes.json<PersonalAccessTokensListResponseBody>().tokens).toHaveLength(0);
    });

    it('authenticates opted-in routes, enforces scopes and tenant roles, and records throttled lastUsedAt', async () => {
      const server = await createAccessTokenTestServer();
      servers.push(server);
      const adminCookies = await loginForAccessTokenTest(server, 'admin@example.test', 'admin1234');

      const readTokenRes = await server.inject({
        method: 'POST',
        url: '/api/auth/tokens',
        cookies: adminCookies,
        payload: { name: 'read-only', scopes: ['read'] },
      });
      const readToken = readTokenRes.json<CreatePersonalAccessTokenResponseBody>();

      const writeTokenRes = await server.inject({
        method: 'POST',
        url: '/api/auth/tokens',
        cookies: adminCookies,
        payload: { name: 'write-only', scopes: ['write'] },
      });
      const writeToken = writeTokenRes.json<CreatePersonalAccessTokenResponseBody>();

      // Read token reaches GET /api/tenants
      const tenantsRes = await server.inject({
        method: 'GET',
        url: '/api/tenants',
        headers: { Authorization: `Bearer ${readToken.plaintext}` },
      });
      expect(tenantsRes.statusCode).toBe(200);
      const tenants = tenantsRes.json<TenantsListResponse>().tenants;
      expect(tenants.length).toBeGreaterThanOrEqual(1);

      // Wait briefly for fire-and-forget touchAccessTokenLastUsed
      await new Promise((resolve) => setTimeout(resolve, 50));
      const listAfterUse = await server.inject({
        method: 'GET',
        url: '/api/auth/tokens',
        cookies: adminCookies,
      });
      const readSummary = listAfterUse
        .json<PersonalAccessTokensListResponseBody>()
        .tokens.find((t) => t.id === readToken.token.id);
      expect(readSummary?.lastUsedAt).not.toBeNull();

      // Throttle check: calling touch within 60s does not advance lastUsedAt; after 60s does.
      const firstLastUsed = readSummary!.lastUsedAt!;
      await server.authStore.touchAccessTokenLastUsed(readToken.token.id, firstLastUsed + 30_000);
      const tokensWithinMinute = await server.authStore.listAccessTokens('initial-admin-user');
      expect(tokensWithinMinute.find((t) => t.id === readToken.token.id)?.lastUsedAt).toBe(
        firstLastUsed,
      );
      await server.authStore.touchAccessTokenLastUsed(readToken.token.id, firstLastUsed + 61_000);
      const tokensAfterMinute = await server.authStore.listAccessTokens('initial-admin-user');
      expect(tokensAfterMinute.find((t) => t.id === readToken.token.id)?.lastUsedAt).toBe(
        firstLastUsed + 61_000,
      );

      // Read-only token on write route -> 403
      const readOnWrite = await server.inject({
        method: 'POST',
        url: '/api/test/write-route',
        headers: { Authorization: `Bearer ${readToken.plaintext}` },
      });
      expect(readOnWrite.statusCode).toBe(403);

      // Write-only token on GET /api/tenants -> 403 (write does not imply read)
      const writeOnRead = await server.inject({
        method: 'GET',
        url: '/api/tenants',
        headers: { Authorization: `Bearer ${writeToken.plaintext}` },
      });
      expect(writeOnRead.statusCode).toBe(403);

      // Write-only token on write route -> 200 with synthetic pat:<id> session
      const writeOnWrite = await server.inject({
        method: 'POST',
        url: '/api/test/write-route',
        headers: { Authorization: `Bearer ${writeToken.plaintext}` },
      });
      expect(writeOnWrite.statusCode).toBe(200);
      expect(writeOnWrite.json()).toEqual({
        userId: 'initial-admin-user',
        token: `pat:${writeToken.token.id}`,
      });

      // Role limits still apply: viewer user with write token gets 403 on editor route
      const viewer = await server.authStore.createUser(
        'viewer@example.com',
        'View',
        'Er',
        'viewer1234',
      );
      const sharedTenant = await server.tenantStore.createSharedTenant(
        'initial-admin-user',
        'Shared Space',
      );
      await server.databaseBackend.query(
        'INSERT INTO tenant_memberships (tenant_id, user_id, role) VALUES ($1, $2, $3)',
        [sharedTenant.id, viewer.id, 'viewer'],
      );
      const viewerCookies = await loginForAccessTokenTest(
        server,
        'viewer@example.com',
        'viewer1234',
      );
      const viewerTokenRes = await server.inject({
        method: 'POST',
        url: '/api/auth/tokens',
        cookies: viewerCookies,
        payload: { name: 'viewer-write', scopes: ['write'] },
      });
      const viewerToken = viewerTokenRes.json<CreatePersonalAccessTokenResponseBody>();

      const viewerOnEditor = await server.inject({
        method: 'POST',
        url: `/api/tenants/${sharedTenant.id}/test-editor-route`,
        headers: { Authorization: `Bearer ${viewerToken.plaintext}` },
      });
      expect(viewerOnEditor.statusCode).toBe(403);
    });
  },
);
