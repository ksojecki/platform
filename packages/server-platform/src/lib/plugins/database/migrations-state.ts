import { createHash } from 'node:crypto';
import type { QueryResultRow } from 'pg';
export const HISTORY_TABLE = 'schema_migrations';

export interface PostgresMigration {
  readonly scope: string;
  readonly version: number;
  readonly name: string;
  readonly sql: string;
}

export interface PostgresMigrationStatus {
  readonly scope: string;
  readonly version: number;
  readonly name: string;
  readonly checksum: string;
  readonly applied: boolean;
}

export interface PostgresMigrationOptions {
  readonly schema?: string;
  readonly scopes?: readonly string[];
}

export interface PostgresMigrationQuery {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[] }>;
}

interface MigrationRow extends QueryResultRow {
  scope: string;
  version: number;
  name: string;
  checksum: string;
}

export function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

export function resolveSchema(schema = 'public'): string {
  if (
    !/^[a-z][a-z0-9_]{0,62}$/.test(schema) ||
    schema.startsWith('pg_') ||
    schema === 'information_schema'
  ) {
    throw new Error('PostgreSQL migration schema must be a valid identifier.');
  }
  return schema;
}

export function migrationChecksum(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}

function assertManifestEntryValid(migration: PostgresMigration, keys: Set<string>): void {
  if (!/^[a-z][a-z0-9_-]*$/.test(migration.scope)) {
    throw new Error('PostgreSQL migration scope is invalid.');
  }
  if (!Number.isSafeInteger(migration.version) || migration.version < 1) {
    throw new Error('PostgreSQL migration version must be a positive safe integer.');
  }
  if (!migration.name.trim() || !migration.sql.trim()) {
    throw new Error('PostgreSQL migrations require a name and SQL.');
  }
  const key = `${migration.scope}:${migration.version}`;
  if (keys.has(key)) {
    throw new Error('PostgreSQL migration manifest contains a duplicate version.');
  }
  keys.add(key);
}

function assertContiguousVersion(
  migration: PostgresMigration,
  nextVersionByScope: Map<string, number>,
): void {
  const expectedVersion = nextVersionByScope.get(migration.scope) ?? 1;
  if (migration.version !== expectedVersion) {
    throw new Error('PostgreSQL migration versions must be contiguous and ordered from 1.');
  }
  nextVersionByScope.set(migration.scope, expectedVersion + 1);
}

function resolveSelectedScopes(scopes?: readonly string[]): Set<string> | undefined {
  const selectedScopes = scopes ? new Set(scopes) : undefined;
  if (selectedScopes && selectedScopes.size !== scopes!.length) {
    throw new Error('PostgreSQL migration scopes must be unique.');
  }
  return selectedScopes;
}

function filterScopedManifest(
  manifest: readonly PostgresMigration[],
  selectedScopes: Set<string> | undefined,
): PostgresMigration[] {
  const selected = manifest.filter(
    (migration) => !selectedScopes || selectedScopes.has(migration.scope),
  );
  if (selected.length === 0) {
    throw new Error('PostgreSQL migration manifest must not be empty.');
  }
  return selected;
}

export function selectManifest(
  manifest: readonly PostgresMigration[],
  scopes?: readonly string[],
): PostgresMigration[] {
  const selectedScopes = resolveSelectedScopes(scopes);
  const selected = filterScopedManifest(manifest, selectedScopes);
  const keys = new Set<string>();
  const nextVersionByScope = new Map<string, number>();
  for (const migration of selected) {
    assertManifestEntryValid(migration, keys);
    assertContiguousVersion(migration, nextVersionByScope);
  }
  if (selectedScopes && [...selectedScopes].some((scope) => !nextVersionByScope.has(scope))) {
    throw new Error('A selected PostgreSQL migration scope has no migrations.');
  }
  return selected;
}

export function schemaTable(schema: string): string {
  return `${quoteIdentifier(schema)}.${quoteIdentifier(HISTORY_TABLE)}`;
}

export async function assertSchemaExists(
  query: PostgresMigrationQuery,
  schema: string,
): Promise<void> {
  const result = await query.query<{ exists: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = $1) AS exists',
    [schema],
  );
  if (!result.rows[0]?.exists) {
    throw new Error('PostgreSQL migration schema does not exist.');
  }
}

async function readApplied(query: PostgresMigrationQuery, schema: string): Promise<MigrationRow[]> {
  const exists = await query.query<{ table_name: string | null }>(
    'SELECT to_regclass($1) AS table_name',
    [`${quoteIdentifier(schema)}.${quoteIdentifier(HISTORY_TABLE)}`],
  );
  if (!exists.rows[0]?.table_name) {
    return [];
  }
  const result = await query.query<MigrationRow>(
    `SELECT scope, version, name, checksum FROM ${schemaTable(schema)} ORDER BY scope, version`,
  );
  return result.rows;
}

function recordAppliedMigration(
  row: MigrationRow,
  selectedScopes: Set<string>,
  manifestByKey: Map<string, PostgresMigration>,
  appliedByScope: Map<string, number[]>,
): void {
  if (!selectedScopes.has(row.scope)) {
    return;
  }
  const migration = manifestByKey.get(`${row.scope}:${row.version}`);
  if (!migration) {
    throw new Error('PostgreSQL migration history contains an unknown migration.');
  }
  if (row.name !== migration.name || row.checksum !== migrationChecksum(migration.sql)) {
    throw new Error('PostgreSQL migration history does not match the supplied migration.');
  }
  const versions = appliedByScope.get(row.scope) ?? [];
  versions.push(row.version);
  appliedByScope.set(row.scope, versions);
}

function assertNoVersionGaps(appliedByScope: Map<string, number[]>): void {
  for (const versions of appliedByScope.values()) {
    if (versions.some((version, index) => version !== index + 1)) {
      throw new Error('PostgreSQL migration history contains a version gap.');
    }
  }
}

export async function validateHistory(
  query: PostgresMigrationQuery,
  schema: string,
  manifest: readonly PostgresMigration[],
): Promise<PostgresMigrationStatus[]> {
  const appliedRows = await readApplied(query, schema);
  const manifestByKey = new Map(
    manifest.map((migration) => [`${migration.scope}:${migration.version}`, migration]),
  );
  const selectedScopes = new Set(manifest.map((migration) => migration.scope));
  const appliedByScope = new Map<string, number[]>();
  for (const row of appliedRows) {
    recordAppliedMigration(row, selectedScopes, manifestByKey, appliedByScope);
  }
  assertNoVersionGaps(appliedByScope);
  return manifest.map((migration) => ({
    scope: migration.scope,
    version: migration.version,
    name: migration.name,
    checksum: migrationChecksum(migration.sql),
    applied: appliedByScope.get(migration.scope)?.includes(migration.version) ?? false,
  }));
}
