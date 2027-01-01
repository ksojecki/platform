import type { PostgresMigration, ServerPlatformPlugin } from '@ksojecki/platform-server-platform';
import { assertPostgresSchema } from '@ksojecki/platform-server-platform';
import { createPageStore } from './store';
import { registerPagesRoutes } from './routes';

/** Creates the pages server plugin descriptor; the host application supplies the migration manifest. */
export function pagesServerPlugin({
  migrations,
}: {
  migrations: readonly PostgresMigration[];
}): ServerPlatformPlugin {
  return {
    meta: {
      id: 'pages',
      version: '0.0.1',
      description: 'Content pages feature plugin',
    },
    async register(ctx) {
      if (ctx.services.database.backend !== 'postgres') {
        throw new Error('Pages requires PostgreSQL.');
      }
      const { rows } = await ctx.services.database.query<{ schema: string | null }>(
        'SELECT current_schema() AS schema',
      );
      const schema = rows[0]?.schema;
      if (!schema) {
        throw new Error('PostgreSQL current schema is unavailable.');
      }
      try {
        await assertPostgresSchema(ctx.services.database, migrations, {
          schema,
          scopes: ['platform', 'pages'],
        });
      } catch {
        throw new Error(
          'PostgreSQL startup failed: required pages migrations are missing or incompatible. Run controlled PostgreSQL migrations before starting the application.',
        );
      }
      const pageStore = createPageStore(ctx.services.database);
      registerPagesRoutes(ctx.fastify, pageStore);
    },
  };
}
