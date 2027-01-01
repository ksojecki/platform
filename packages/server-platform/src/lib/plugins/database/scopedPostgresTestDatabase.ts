import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { applyPostgresMigrations } from './migrations';
import type { PostgresMigration, PostgresMigrationOptions } from './migrations-state';

interface ScopedPostgresTestDatabaseOptions {
  readonly url: string;
  readonly migrations: readonly PostgresMigration[];
  readonly schemaPrefix?: string;
  readonly migrationOptions?: Omit<PostgresMigrationOptions, 'schema'>;
  readonly searchPathOptions?: string;
}

export async function createScopedPostgresTestDatabase({
  url,
  migrations,
  schemaPrefix = 'test',
  migrationOptions,
  searchPathOptions,
}: ScopedPostgresTestDatabaseOptions) {
  const schema = `${schemaPrefix}_${randomUUID().replaceAll('-', '')}`;
  const scopedUrl = new URL(url);
  scopedUrl.searchParams.set(
    'options',
    `-c search_path=${schema}${searchPathOptions ? ` ${searchPathOptions}` : ''}`,
  );
  const admin = new Pool({
    connectionString: url,
    connectionTimeoutMillis: 2_000,
    query_timeout: 2_000,
    statement_timeout: 2_000,
  });

  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await applyPostgresMigrations(url, migrations, { ...migrationOptions, schema });
  } catch (error) {
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await admin.end();
    throw error;
  }

  let closed = false;
  return {
    schema,
    scopedUrl: scopedUrl.toString(),
    async close() {
      if (closed) {
        return;
      }
      closed = true;
      try {
        await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await admin.end();
      }
    },
  };
}
