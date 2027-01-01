import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { applyPostgresMigrations } from './migrations';
import { platformPostgresMigrations } from './platformPostgresMigrations';
import { hashPasswordAsync } from './password';
import databasePlugin from './index';

const baseUrl = process.env.SERVER_PLATFORM_POSTGRES_TEST_URL;

export async function registerPostgresTestDatabase(
  server: FastifyInstance,
  projectId = 'platform-integration-test',
  seedAdministrator = true,
): Promise<void> {
  if (!baseUrl) {
    throw new Error('Set SERVER_PLATFORM_POSTGRES_TEST_URL to run integration tests.');
  }
  const schema = `platform_test_${randomUUID().replaceAll('-', '')}`;
  const controlPool = new Pool({
    connectionString: baseUrl,
    connectionTimeoutMillis: 2_000,
    query_timeout: 2_000,
    statement_timeout: 2_000,
  });
  try {
    await controlPool.query(`CREATE SCHEMA "${schema}"`);
    await applyPostgresMigrations(baseUrl, platformPostgresMigrations, { schema });
    if (seedAdministrator) {
      await controlPool.query(
        `INSERT INTO "${schema}".users (id,email,password_hash,first_name,last_name,display_name,role)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          'initial-admin-user',
          'admin@example.test',
          await hashPasswordAsync('admin1234'),
          'Administrator',
          '',
          'Administrator',
          'admin',
        ],
      );
    }
    const scopedUrl = new URL(baseUrl);
    scopedUrl.searchParams.set('options', `-c search_path=${schema}`);
    const previousUrl = process.env.DATABASE_URL;
    const previousBackend = process.env.DATABASE_BACKEND;
    process.env.DATABASE_URL = scopedUrl.toString();
    process.env.DATABASE_BACKEND = 'postgres';
    try {
      await server.register(databasePlugin, {
        project: {
          projectId,
          database: {
            backend: 'postgres',
            connectionString: scopedUrl.toString(),
            seedInitialUser: false,
          },
        },
      });
    } finally {
      if (previousUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = previousUrl;
      }
      if (previousBackend === undefined) {
        delete process.env.DATABASE_BACKEND;
      } else {
        process.env.DATABASE_BACKEND = previousBackend;
      }
    }
    server.addHook('onClose', async () => {
      try {
        await controlPool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await controlPool.end();
      }
    });
  } catch (error) {
    await controlPool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await controlPool.end();
    throw error;
  }
}
