import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createServerPlatform } from '../createServerPlatform';
import { platformPostgresMigrations } from '../plugins/database/platformPostgresMigrations';
import { createScopedPostgresTestDatabase } from '../plugins/database/scopedPostgresTestDatabase';
import { generatePKCE } from '../plugins/oauth/pkce';
import { loginForAccessTokenTest } from '../routes/access-tokens-test-fixture.test-utils';
import { defineMcpTool, registerMcpEndpoint } from './registerMcpEndpoint';

const baseUrl = process.env.SERVER_PLATFORM_POSTGRES_TEST_URL;

interface TestHandle {
  server: FastifyInstance;
  cleanup: () => Promise<void>;
}

async function createMcpTestServer(
  tools: Parameters<typeof registerMcpEndpoint>[1]['tools'],
): Promise<TestHandle> {
  const scoped = await createScopedPostgresTestDatabase({
    url: baseUrl!,
    migrations: platformPostgresMigrations,
    schemaPrefix: 'mcp_host',
  });
  const server = Fastify();
  await createServerPlatform(server, {
    project: {
      projectId: 'mcp-test',
      tenancy: { enabled: true },
      database: { backend: 'postgres', connectionString: scoped.scopedUrl, seedInitialUser: false },
      auth: { rateLimit: { max: 200, timeWindow: 60_000 } },
    },
    oauthServer: { enabled: true, publicOrigin: 'https://mcp.example.com' },
  });
  registerMcpEndpoint(server, { path: '/mcp', name: 'test-mcp', tools });
  return {
    server,
    cleanup: async () => {
      await server.close();
      await scoped.close();
    },
  };
}

function mcpPost(
  server: FastifyInstance,
  token: string | undefined,
  body: Record<string, unknown>,
  cookies?: Record<string, string>,
) {
  return server.inject({
    method: 'POST',
    url: '/mcp',
    cookies,
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    payload: body,
  });
}

describe.skipIf(!baseUrl)('registerMcpEndpoint', () => {
  const handles: TestHandle[] = [];

  afterEach(async () => {
    const toClean = handles.splice(0, handles.length);
    await Promise.all(toClean.map((h) => h.cleanup()));
  });

  it('returns 405 on GET/DELETE, enforces bearer-only + challenge, and enforces per-tool scope and tenantRole', async () => {
    const readSpy = vi.fn<
      (ctx: { input: { tenantId: string; query?: string }; tenantId: string | undefined }) => {
        readOk: boolean;
        tenantId: string | undefined;
        q: string | undefined;
      }
    >(({ input, tenantId }) => ({ readOk: true, tenantId, q: input.query }));
    const writeSpy = vi.fn<
      (ctx: { input: { tenantId: string; title: string }; tenantId: string | undefined }) => {
        wrote: string;
        tenantId: string | undefined;
      }
    >(({ input, tenantId }) => ({ wrote: input.title, tenantId }));

    const handle = await createMcpTestServer([
      defineMcpTool({
        name: 'fake_read',
        description: 'Reads from a tenant',
        scope: 'read',
        tenantRole: 'viewer',
        inputSchema: { tenantId: z.string(), query: z.string().optional() },
        handler: readSpy,
      }),
      defineMcpTool({
        name: 'fake_write',
        description: 'Writes to a tenant',
        scope: 'write',
        tenantRole: 'editor',
        inputSchema: { tenantId: z.string(), title: z.string() },
        handler: writeSpy,
      }),
    ]);
    handles.push(handle);
    const { server } = handle;

    const getRes = await server.inject({ method: 'GET', url: '/mcp' });
    expect(getRes.statusCode).toBe(405);
    expect(getRes.headers.allow).toBe('POST');

    const delRes = await server.inject({ method: 'DELETE', url: '/mcp' });
    expect(delRes.statusCode).toBe(405);
    expect(delRes.headers.allow).toBe('POST');

    const owner = await server.authStore.createUser(
      'owner@example.com',
      'Owner',
      'User',
      'password1234',
    );
    const viewer = await server.authStore.createUser(
      'viewer@example.com',
      'Viewer',
      'User',
      'password1234',
    );
    const ownerCookies = await loginForAccessTokenTest(server, 'owner@example.com', 'password1234');
    const viewerCookies = await loginForAccessTokenTest(
      server,
      'viewer@example.com',
      'password1234',
    );

    const sharedTenant = await server.tenantStore.createSharedTenant(owner.id, 'Shared Space');
    const invite = await server.tenantStore.createInvitation({
      tenantId: sharedTenant.id,
      role: 'viewer',
      invitedByUserId: owner.id,
    });
    if (invite.status !== 'created') {
      throw new Error('Expected invitation to be created');
    }
    await server.tenantStore.acceptInvitation(invite.token, viewer.id, viewer.email);
    const otherTenant = await server.tenantStore.createSharedTenant(owner.id, 'Private Space');

    const unauthRes = await mcpPost(server, undefined, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    expect(unauthRes.statusCode).toBe(401);
    expect(unauthRes.headers['www-authenticate']).toBe(
      'Bearer resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource"',
    );

    const cookieOnlyRes = await mcpPost(
      server,
      undefined,
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      ownerCookies,
    );
    expect(cookieOnlyRes.statusCode).toBe(401);

    const patReadOnly = (
      await server.inject({
        method: 'POST',
        url: '/api/auth/tokens',
        cookies: ownerCookies,
        payload: { name: 'mcp-read', scopes: ['read'] },
      })
    ).json<{ plaintext: string }>().plaintext;

    const viewerPatWrite = (
      await server.inject({
        method: 'POST',
        url: '/api/auth/tokens',
        cookies: viewerCookies,
        payload: { name: 'viewer-write', scopes: ['read', 'write'] },
      })
    ).json<{ plaintext: string }>().plaintext;

    const reg = (
      await server.inject({
        method: 'POST',
        url: '/api/oauth/register',
        payload: { client_name: 'MCP Client', redirect_uris: ['https://claude.ai/cb'] },
      })
    ).json<{ client_id: string }>();
    const pkce = generatePKCE();
    const approve = (
      await server.inject({
        method: 'POST',
        url: '/api/oauth/authorize/decision',
        cookies: ownerCookies,
        payload: {
          client_id: reg.client_id,
          redirect_uri: 'https://claude.ai/cb',
          response_type: 'code',
          code_challenge: pkce.codeChallenge,
          code_challenge_method: 'S256',
          scope: 'read write',
          decision: 'approve',
        },
      })
    ).json<{ redirectTo: string }>();
    const oauthWriteToken = (
      await server.inject({
        method: 'POST',
        url: '/api/oauth/token',
        payload: {
          grant_type: 'authorization_code',
          code: new URL(approve.redirectTo).searchParams.get('code'),
          redirect_uri: 'https://claude.ai/cb',
          client_id: reg.client_id,
          code_verifier: pkce.codeVerifier,
        },
      })
    ).json<{ access_token: string }>().access_token;

    const listRes = await mcpPost(server, patReadOnly, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    expect(listRes.statusCode).toBe(200);
    const listBody = listRes.json<{ result: { tools: Array<{ name: string }> } }>();
    expect(listBody.result.tools.map((t) => t.name)).toEqual(['fake_read', 'fake_write']);

    const readDeniedWrite = await mcpPost(server, patReadOnly, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'fake_write', arguments: { tenantId: sharedTenant.id, title: 'Nope' } },
    });
    expect(readDeniedWrite.statusCode).toBe(200);
    expect(readDeniedWrite.json<{ result: { isError?: boolean } }>().result.isError).toBe(true);
    expect(writeSpy).not.toHaveBeenCalled();

    const viewerDeniedWrite = await mcpPost(server, viewerPatWrite, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'fake_write', arguments: { tenantId: sharedTenant.id, title: 'Nope' } },
    });
    expect(viewerDeniedWrite.statusCode).toBe(200);
    expect(viewerDeniedWrite.json<{ result: { isError?: boolean } }>().result.isError).toBe(true);
    expect(writeSpy).not.toHaveBeenCalled();

    const nonMemberRes = await mcpPost(server, viewerPatWrite, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'fake_read', arguments: { tenantId: otherTenant.id } },
    });
    const missingTenantRes = await mcpPost(server, viewerPatWrite, {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'fake_read', arguments: { tenantId: 'does-not-exist' } },
    });
    expect(
      nonMemberRes.json<{ result: { isError?: boolean; content: unknown[] } }>().result,
    ).toEqual(
      missingTenantRes.json<{ result: { isError?: boolean; content: unknown[] } }>().result,
    );
    expect(readSpy).not.toHaveBeenCalled();

    const ownerWriteRes = await mcpPost(server, oauthWriteToken, {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'fake_write', arguments: { tenantId: sharedTenant.id, title: 'Bread' } },
    });
    expect(ownerWriteRes.statusCode).toBe(200);
    const ownerWriteBody = ownerWriteRes.json<{
      result: { isError?: boolean; content: Array<{ text: string }> };
    }>();
    expect(ownerWriteBody.result.isError).toBeUndefined();
    expect(JSON.parse(ownerWriteBody.result.content[0]!.text)).toEqual({
      wrote: 'Bread',
      tenantId: sharedTenant.id,
    });
    expect(writeSpy).toHaveBeenCalledTimes(1);
  });
});
