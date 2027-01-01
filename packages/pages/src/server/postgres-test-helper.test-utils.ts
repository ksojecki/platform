import {
  createScopedPostgresTestDatabase,
  PostgresDatabase,
  platformPostgresMigrations,
} from '@ksojecki/platform-server-platform';
import { createPagesTitleMigration, pagesSchemaMigrations } from './migrations';

export const postgresTestUrl = process.env.SERVER_PLATFORM_POSTGRES_TEST_URL;

/** Migration manifest the pages schema tests run against (no seed rows). */
export const pagesTestMigrations = [
  ...platformPostgresMigrations,
  ...pagesSchemaMigrations,
  createPagesTitleMigration(2),
];

export async function createPagesTestDatabase() {
  if (!postgresTestUrl) {
    throw new Error('SERVER_PLATFORM_POSTGRES_TEST_URL is required.');
  }
  const testDatabase = await createScopedPostgresTestDatabase({
    url: postgresTestUrl,
    migrations: pagesTestMigrations,
    schemaPrefix: 'pages',
  });
  const db = new PostgresDatabase(testDatabase.scopedUrl);
  return {
    schema: testDatabase.schema,
    scopedUrl: testDatabase.scopedUrl,
    db,
    async close() {
      try {
        await db.close();
      } finally {
        await testDatabase.close();
      }
    },
  };
}

export async function createPlatformOnlyPagesTestDatabase() {
  if (!postgresTestUrl) {
    throw new Error('SERVER_PLATFORM_POSTGRES_TEST_URL is required.');
  }
  const testDatabase = await createScopedPostgresTestDatabase({
    url: postgresTestUrl,
    migrations: platformPostgresMigrations,
    schemaPrefix: 'pages',
  });
  const db = new PostgresDatabase(testDatabase.scopedUrl);
  return {
    schema: testDatabase.schema,
    scopedUrl: testDatabase.scopedUrl,
    db,
    async close() {
      try {
        await db.close();
      } finally {
        await testDatabase.close();
      }
    },
  };
}
