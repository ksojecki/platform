import Fastify, { type FastifyInstance } from 'fastify';
import {
  applyProjectRuntimeDefaults,
  getProjectApiPort,
  loadProjectEnv,
  type ProjectId,
} from '@ksojecki/platform-shared';
import type { ServerPlatformProjectConfig } from './contracts/bootstrap.contract';
import type { ServerPlatformPlugin } from './contracts/plugin.contract';
import type { OAuthServerConfig } from './plugins/oauth-server/types';
import type { AuthRouteOptions } from './routes/auth';
import { createServerPlatform } from './createServerPlatform';
import { setupServerTelemetry, shutdownServerTelemetry } from './telemetry';
import {
  registerReadinessRoute,
  resolveServerRuntime,
  validateProductionConfig,
} from './serverRuntime';
import { createRootLogger, redactSensitiveUrl, shutdownLogger } from './logger';

export interface StartServerOptions {
  projectId: ProjectId;
  /** Runs after the project env loads and before the server is created. */
  validate?: () => void;
  register: (server: FastifyInstance) => Promise<void> | void;
}

export interface StartProjectServerOptions {
  projectId: ProjectId;
  project: ServerPlatformProjectConfig;
  plugins?: ServerPlatformPlugin[];
  authRateLimit?: AuthRouteOptions['rateLimit'];
  oauthServer?: OAuthServerConfig;
  registerFeaturePlugins?: (server: FastifyInstance) => Promise<void> | void;
}

function registerShutdown(server: FastifyInstance): () => void {
  const shutdown = () => {
    void server.close().catch((error: unknown) => {
      server.log.error(error, 'Graceful shutdown failed');
      process.exitCode = 1;
    });
  };
  server.addHook('onClose', async () => {
    process.removeListener('SIGINT', shutdown);
    process.removeListener('SIGTERM', shutdown);
    await shutdownServerTelemetry();
    await shutdownLogger(server.log as Parameters<typeof shutdownLogger>[0]);
  });
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return shutdown;
}

/** Starts a Fastify server with local HTTPS, telemetry and graceful signal shutdown; no database or auth. */
export function startServer({ projectId, validate, register }: StartServerOptions): void {
  loadProjectEnv(projectId);
  validate?.();
  applyProjectRuntimeDefaults(projectId);

  const { host, port, https, trustProxy } = resolveServerRuntime(
    process.env,
    getProjectApiPort(projectId),
  );
  const server = (https === undefined
    ? Fastify({ loggerInstance: createRootLogger(projectId), trustProxy })
    : Fastify({
        loggerInstance: createRootLogger(projectId),
        https,
        trustProxy,
      })) as unknown as FastifyInstance;
  setupServerTelemetry(projectId, server);

  server.addHook('onError', async (request, reply, error) => {
    request.log.error(
      {
        err: error,
        method: request.method,
        url: redactSensitiveUrl(request.url),
        statusCode: reply.statusCode,
      },
      'Unhandled route error',
    );
  });

  server.register(async (instance) => {
    await register(instance);
  });

  const shutdown = registerShutdown(server);

  server.listen({ port, host }, (err) => {
    if (err) {
      server.log.error(err);
      process.exitCode = 1;
      shutdown();
      return;
    }
    server.log.info({ host, port }, 'Server ready');
  });
}

export function startProjectServer({
  projectId,
  project,
  plugins = [],
  authRateLimit,
  oauthServer,
  registerFeaturePlugins,
}: StartProjectServerOptions): void {
  startServer({
    projectId,
    validate: () => validateProductionConfig(project),
    async register(instance) {
      await createServerPlatform(instance, { project, plugins, authRateLimit, oauthServer });
      await registerFeaturePlugins?.(instance);
      registerReadinessRoute(instance);
    },
  });
}
