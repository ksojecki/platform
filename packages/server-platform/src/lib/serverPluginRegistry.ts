import { forEachSequential } from '@ksojecki/platform-shared';
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import type {
  ServerPlatformAuthStore,
  ServerPlatformPlugin,
  ServerPlatformPluginContext,
} from './contracts/plugin.contract';
import type { AuthStore } from './plugins/database/types';

/** Creates a Fastify plugin that registers the given ServerPlatformPlugin list in order. */
export function createPluginRegistrar(plugins: ServerPlatformPlugin[]) {
  return fp(async function serverPluginRegistrar(fastify: FastifyInstance) {
    // Plugin registration order is part of the runtime contract.
    await forEachSequential(plugins, async (plugin) => {
      await fastify.register(
        fp(async function serverPlugin(instance: FastifyInstance) {
          const ctx: ServerPlatformPluginContext = {
            fastify: instance,
            services: {
              authStore: createAuthStoreAdapter(instance.authStore),
              database: instance.databaseBackend,
              logger: instance.log,
            },
          };

          // Migrations must run in order for each plugin.
          await forEachSequential(plugin.migrations ?? [], async (migration) => {
            await migration.up(ctx);
          });

          await plugin.register(ctx);
        }),
      );
    });
  });
}

function createAuthStoreAdapter(authStore: AuthStore): ServerPlatformAuthStore {
  return {
    async findUserById(id: string) {
      const user = await authStore.findUserById(id);
      if (user === undefined) {
        return undefined;
      }
      return {
        id: user.id,
        email: user.email,
        role: user.role,
        displayName: user.displayName,
      };
    },
  };
}
