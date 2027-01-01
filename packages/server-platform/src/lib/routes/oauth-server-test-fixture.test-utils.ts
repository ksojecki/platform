import Fastify, { type FastifyInstance } from 'fastify';
import { createServerPlatform } from '../createServerPlatform';
import { createScopedPostgresTestDatabase } from '../plugins/database/scopedPostgresTestDatabase';
import { platformPostgresMigrations } from '../plugins/database/platformPostgresMigrations';

export const baseUrl = process.env.SERVER_PLATFORM_POSTGRES_TEST_URL;

export interface TestHandle {
  server: FastifyInstance;
  databaseUrl: string;
  cleanup: () => Promise<void>;
}

export async function createOAuthTestServer(options?: {
  enabled?: boolean;
  publicOrigin?: string;
  maxClients?: number;
}): Promise<TestHandle> {
  const scoped = await createScopedPostgresTestDatabase({
    url: baseUrl!,
    migrations: platformPostgresMigrations,
    schemaPrefix: 'oauth_srv',
  });
  const server = Fastify();
  await createServerPlatform(server, {
    project: {
      projectId: 'oauth-test',
      tenancy: { enabled: true },
      database: { backend: 'postgres', connectionString: scoped.scopedUrl, seedInitialUser: false },
      auth: { rateLimit: { max: 200, timeWindow: 60_000 } },
    },
    oauthServer:
      options?.enabled === false
        ? undefined
        : {
            enabled: true,
            publicOrigin: options?.publicOrigin,
            maxClients: options?.maxClients,
          },
  });
  await server.authStore.createUser('user@example.com', 'Test', 'User', 'password1234');
  return {
    server,
    databaseUrl: scoped.scopedUrl,
    cleanup: async () => {
      await server.close();
      await scoped.close();
    },
  };
}

export async function registerTestClient(
  server: FastifyInstance,
  name: string,
): Promise<{ statusCode: number; json<T = unknown>(): T }> {
  return server.inject({
    method: 'POST',
    url: '/api/oauth/register',
    payload: {
      client_name: name,
      redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
      token_endpoint_auth_method: 'none',
    },
  });
}
