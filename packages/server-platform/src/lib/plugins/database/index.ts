import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import {
  type ServerPlatformProjectConfig,
  resolveDatabaseConfig,
} from '../../contracts/bootstrap.contract';
import { PostgresDatabase } from './postgres';
import { createPostgresAuthStore } from './postgresStore';
import { createPostgresProfileStore } from './postgresProfileStore';
import { createPostgresTenantStore } from './postgresTenantStore';
import { createPostgresUserSettingsStore } from './postgresUserSettingsStore';
import { assertPostgresSchema } from './migrations';
import { platformPostgresMigrations } from './platformPostgresMigrations';

interface DatabasePluginOptions {
  project: ServerPlatformProjectConfig;
}

/**
 * Registers PostgreSQL stores for authentication, sessions, and user settings.
 */
export default fp<DatabasePluginOptions>(async function databasePlugin(
  fastify: FastifyInstance,
  opts,
) {
  if (!opts?.project) {
    throw new Error('databasePlugin requires opts.project with a database backend configuration.');
  }

  const config = resolveDatabaseConfig(opts.project.database);
  if (config.seedInitialUser) {
    throw new Error('PostgreSQL initial-user seeding is not supported by this runtime adapter.');
  }
  const db = new PostgresDatabase(
    config.url,
    undefined,
    (code) => {
      fastify.log.warn({ code }, 'PostgreSQL idle client error');
    },
    (context) => {
      fastify.log.error({ err: context.error, query: context.query }, 'Database query failed');
    },
  );
  const init = async () => {
    await probeOrThrow(db);
    try {
      const schema = await resolveCurrentSchema(db);
      await assertPostgresSchema(db, platformPostgresMigrations, {
        schema,
        scopes: ['platform'],
      });
      fastify.decorate('authStore', createPostgresAuthStore(db));
      fastify.decorate('profileStore', createPostgresProfileStore(db));
      fastify.decorate('tenantStore', createPostgresTenantStore(db));
      fastify.decorate('userSettingsStore', createPostgresUserSettingsStore(db));
      fastify.decorate('databaseBackend', db);
    } catch {
      await db.close().catch(() => undefined);
      throw new Error(
        'PostgreSQL startup failed: required platform migrations are missing or incompatible. Run controlled PostgreSQL migrations before starting the application.',
      );
    }
  };
  fastify.addHook('onClose', async () => db.close());
  await init();
});

async function probeOrThrow(db: PostgresDatabase): Promise<void> {
  try {
    await db.probe();
  } catch {
    await db.close().catch(() => undefined);
    throw new Error('PostgreSQL database startup probe failed.');
  }
}

async function resolveCurrentSchema(db: PostgresDatabase): Promise<string> {
  const { rows } = await db.query<{ schema: string | null }>('SELECT current_schema() AS schema');
  const schema = rows[0]?.schema;
  if (!schema) {
    throw new Error('PostgreSQL current schema is unavailable.');
  }
  return schema;
}
