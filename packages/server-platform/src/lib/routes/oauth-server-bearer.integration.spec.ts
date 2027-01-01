import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { createServerPlatform } from '../createServerPlatform';
import { platformPostgresMigrations } from '../plugins/database/platformPostgresMigrations';
import { createScopedPostgresTestDatabase } from '../plugins/database/scopedPostgresTestDatabase';
import { generatePKCE } from '../plugins/oauth/pkce';
import { OAUTH_ACCESS_TOKEN_PREFIX } from '../plugins/oauth-server/types';
import { loginForAccessTokenTest } from './access-tokens-test-fixture.test-utils';

const baseUrl = process.env.SERVER_PLATFORM_POSTGRES_TEST_URL;

interface TestHandle {
  server: FastifyInstance;
  cleanup: () => Promise<void>;
}

async function createBearerTestServer(options?: {
  enabled?: boolean;
  publicOrigin?: string;
}): Promise<TestHandle> {
  const scoped = await createScopedPostgresTestDatabase({
    url: baseUrl!,
    migrations: platformPostgresMigrations,
    schemaPrefix: 'oauth_bearer',
  });
  const server = Fastify();
  await createServerPlatform(server, {
    project: {
      projectId: 'oauth-bearer-test',
      tenancy: { enabled: true },
      database: { backend: 'postgres', connectionString: scoped.scopedUrl, seedInitialUser: false },
      auth: { rateLimit: { max: 200, timeWindow: 60_000 } },
    },
    oauthServer:
      options?.enabled === false
        ? undefined
        : { enabled: true, publicOrigin: options?.publicOrigin },
  });
  await server.authStore.createUser('user@example.com', 'Test', 'User', 'password1234');
  return {
    server,
    cleanup: async () => {
      await server.close();
      await scoped.close();
    },
  };
}

describe.skipIf(!baseUrl)('OAuth bearer authentication in requireAuthenticatedSession', () => {
  const handles: TestHandle[] = [];

  afterEach(async () => {
    const toClean = handles.splice(0, handles.length);
    await Promise.all(toClean.map((h) => h.cleanup()));
  });

  it('authenticates bearer routes with oat_ tokens, enforces scope, bearerOnly, and bearerChallenge', async () => {
    const handle = await createBearerTestServer({ publicOrigin: 'https://recipes.example.com' });
    handles.push(handle);
    const { server } = handle;

    server.post(
      '/api/test/oauth-write',
      { config: { tokenAccess: 'write' }, preHandler: server.requireAuthenticatedSession },
      async (_request, reply) => reply.send({ ok: true }),
    );
    server.post(
      '/api/test/bearer-only',
      {
        config: { tokenAccess: 'read', bearerOnly: true, bearerChallenge: true },
        preHandler: server.requireAuthenticatedSession,
      },
      async (request, reply) =>
        reply.send({
          userId: request.authenticatedSession?.userId,
          scopes: request.authenticatedTokenScopes,
        }),
    );

    const reg = (
      await server.inject({
        method: 'POST',
        url: '/api/oauth/register',
        payload: {
          client_name: 'Reader',
          redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
        },
      })
    ).json<{ client_id: string }>();

    const cookies = await loginForAccessTokenTest(server, 'user@example.com', 'password1234');
    const pkce = generatePKCE();
    const approve = (
      await server.inject({
        method: 'POST',
        url: '/api/oauth/authorize/decision',
        cookies,
        payload: {
          client_id: reg.client_id,
          redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
          response_type: 'code',
          code_challenge: pkce.codeChallenge,
          code_challenge_method: 'S256',
          scope: 'read',
          decision: 'approve',
        },
      })
    ).json<{ redirectTo: string }>();
    const code = new URL(approve.redirectTo).searchParams.get('code')!;

    const { access_token } = (
      await server.inject({
        method: 'POST',
        url: '/api/oauth/token',
        payload: {
          grant_type: 'authorization_code',
          code,
          redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
          client_id: reg.client_id,
          code_verifier: pkce.codeVerifier,
        },
      })
    ).json<{ access_token: string }>();

    const tenantsRes = await server.inject({
      method: 'GET',
      url: '/api/tenants',
      headers: { Authorization: `Bearer ${access_token}` },
    });
    expect(tenantsRes.statusCode).toBe(200);

    const writeDenied = await server.inject({
      method: 'POST',
      url: '/api/test/oauth-write',
      headers: { Authorization: `Bearer ${access_token}` },
    });
    expect(writeDenied.statusCode).toBe(403);

    const cookieOnBearerOnly = await server.inject({
      method: 'POST',
      url: '/api/test/bearer-only',
      cookies,
    });
    expect(cookieOnBearerOnly.statusCode).toBe(401);
    expect(cookieOnBearerOnly.headers['www-authenticate']).toBe(
      'Bearer resource_metadata="https://recipes.example.com/.well-known/oauth-protected-resource"',
    );

    const bearerOk = await server.inject({
      method: 'POST',
      url: '/api/test/bearer-only',
      headers: { Authorization: `Bearer ${access_token}` },
    });
    expect(bearerOk.statusCode).toBe(200);
    expect(bearerOk.json<{ scopes: string[] }>().scopes).toEqual(['read']);

    await server.inject({
      method: 'POST',
      url: '/api/oauth/revoke',
      payload: { token: access_token },
    });
    const afterRevoke = await server.inject({
      method: 'GET',
      url: '/api/tenants',
      headers: { Authorization: `Bearer ${access_token}` },
    });
    expect(afterRevoke.statusCode).toBe(401);
  });

  it('rejects oat_ tokens when oauthServer is disabled', async () => {
    const handle = await createBearerTestServer({ enabled: false });
    handles.push(handle);

    const res = await handle.server.inject({
      method: 'GET',
      url: '/api/tenants',
      headers: { Authorization: `Bearer ${OAUTH_ACCESS_TOKEN_PREFIX}some-token` },
    });
    expect(res.statusCode).toBe(401);
  });
});
