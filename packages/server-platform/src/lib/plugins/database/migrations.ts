import { forEachSequential } from '@ksojecki/platform-shared';
import { Client } from 'pg';
import {
  HISTORY_TABLE,
  assertSchemaExists,
  migrationChecksum,
  quoteIdentifier,
  resolveSchema,
  selectManifest,
  validateHistory,
  type PostgresMigration,
  type PostgresMigrationOptions,
  type PostgresMigrationQuery,
  type PostgresMigrationStatus,
} from './migrations-state';

export const POSTGRES_MIGRATION_CONNECTION_TIMEOUT_MS = 2_000;
export const POSTGRES_MIGRATION_LOCK_TIMEOUT_MS = 5_000;
export const POSTGRES_MIGRATION_STATEMENT_TIMEOUT_MS = 60_000;
const LOCK_RETRY_MS = 50;

async function runMigrationTask<T>(
  task: (stage: (name: string) => void) => Promise<T>,
  failureMessage: string,
): Promise<T> {
  let stage = 'connect';
  const setStage = (name: string) => {
    stage = name;
  };
  try {
    return await task(setStage);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('PostgreSQL migration')) {
      throw error;
    }
    throw new Error(`${failureMessage} during ${stage}.`, { cause: error });
  }
}

export async function getPostgresMigrationStatus(
  url: string,
  migrations: readonly PostgresMigration[],
  options: PostgresMigrationOptions = {},
): Promise<PostgresMigrationStatus[]> {
  const schema = resolveSchema(options.schema);
  const manifest = selectManifest(migrations, options.scopes);
  const client = createMigrationClient(url);
  try {
    return await runMigrationTask(async (stage) => {
      stage('connect');
      await client.connect();
      stage('schema');
      await assertSchemaExists(client, schema);
      stage('history');
      return validateHistory(client, schema, manifest);
    }, 'PostgreSQL migration status query failed');
  } finally {
    await client.end().catch(() => undefined);
  }
}

export async function assertPostgresSchema(
  query: PostgresMigrationQuery,
  migrations: readonly PostgresMigration[],
  options: PostgresMigrationOptions = {},
): Promise<void> {
  const schema = resolveSchema(options.schema);
  const manifest = selectManifest(migrations, options.scopes);
  await assertSchemaExists(query, schema);
  const status = await validateHistory(query, schema, manifest);
  if (status.some((migration) => !migration.applied)) {
    throw new Error('PostgreSQL schema is missing required migrations.');
  }
}

function createMigrationClient(url: string): Client {
  try {
    const client = new Client({
      connectionString: url,
      connectionTimeoutMillis: POSTGRES_MIGRATION_CONNECTION_TIMEOUT_MS,
      query_timeout: POSTGRES_MIGRATION_STATEMENT_TIMEOUT_MS,
      statement_timeout: POSTGRES_MIGRATION_STATEMENT_TIMEOUT_MS,
    });
    client.on('error', () => undefined);
    return client;
  } catch {
    throw new Error('PostgreSQL migration connection configuration is invalid.');
  }
}

async function acquireLock(client: Client, schema: string): Promise<void> {
  const deadline = Date.now() + POSTGRES_MIGRATION_LOCK_TIMEOUT_MS;
  // Poll sequentially so this one session owns the acquired advisory lock.
  const attemptLock = async (): Promise<boolean> => {
    const result = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked',
      [`server-platform:migrations:${schema}`],
    );
    if (result.rows[0]?.locked) {
      return true;
    }
    if (Date.now() >= deadline) {
      return false;
    }
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(LOCK_RETRY_MS, deadline - Date.now())),
    );
    return Date.now() < deadline ? attemptLock() : false;
  };
  if (!(await attemptLock())) {
    throw new Error('PostgreSQL migration lock acquisition timed out.');
  }
}

async function ensureHistoryTable(client: Client, schema: string): Promise<void> {
  await client.query(`SET search_path TO ${quoteIdentifier(schema)}`);
  await client.query(
    `CREATE TABLE IF NOT EXISTS ${quoteIdentifier(HISTORY_TABLE)} (
        scope text NOT NULL,
        version integer NOT NULL CHECK (version > 0),
        name text NOT NULL,
        checksum text NOT NULL,
        applied_at bigint NOT NULL DEFAULT floor(extract(epoch from now()))::bigint,
        PRIMARY KEY (scope, version)
      )`,
  );
}

async function applyMigration(client: Client, migration: PostgresMigration): Promise<void> {
  await client.query('BEGIN');
  try {
    await client.query(migration.sql);
    await client.query(
      `INSERT INTO ${quoteIdentifier(HISTORY_TABLE)} (scope, version, name, checksum) VALUES ($1, $2, $3, $4)`,
      [migration.scope, migration.version, migration.name, migrationChecksum(migration.sql)],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw new Error(`PostgreSQL migration ${migration.scope}:${migration.version} failed.`, {
      cause: error,
    });
  }
}

function isMigrationApplied(
  status: readonly PostgresMigrationStatus[],
  migration: PostgresMigration,
): boolean {
  return (
    status.find((entry) => entry.scope === migration.scope && entry.version === migration.version)
      ?.applied ?? false
  );
}

async function applyPendingMigrations(
  client: Client,
  schema: string,
  manifest: readonly PostgresMigration[],
  stage: (name: string) => void,
): Promise<PostgresMigrationStatus[]> {
  let status = await validateHistory(client, schema, manifest);
  // Keep migrations serial and each migration plus its history row atomic.
  await forEachSequential(manifest, async (migration) => {
    if (isMigrationApplied(status, migration)) {
      return;
    }
    stage(`migration ${migration.scope}:${migration.version}`);
    await applyMigration(client, migration);
    // Revalidate before advancing to the next migration.
    stage('history');
    status = await validateHistory(client, schema, manifest);
  });
  return status;
}

async function unlockMigrationLock(client: Client, schema: string): Promise<void> {
  await client
    .query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [
      `server-platform:migrations:${schema}`,
    ])
    .catch(() => undefined);
}

export async function applyPostgresMigrations(
  url: string,
  migrations: readonly PostgresMigration[],
  options: PostgresMigrationOptions = {},
): Promise<PostgresMigrationStatus[]> {
  const schema = resolveSchema(options.schema);
  const manifest = selectManifest(migrations, options.scopes);
  const client = createMigrationClient(url);
  let locked = false;
  try {
    return await runMigrationTask(async (stage) => {
      stage('connect');
      await client.connect();
      stage('schema');
      await assertSchemaExists(client, schema);
      stage('lock');
      await acquireLock(client, schema);
      locked = true;
      stage('history');
      await ensureHistoryTable(client, schema);
      return applyPendingMigrations(client, schema, manifest, stage);
    }, 'PostgreSQL migration runner failed');
  } finally {
    if (locked) {
      await unlockMigrationLock(client, schema);
    }
    await client.end().catch(() => undefined);
  }
}
