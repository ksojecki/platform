import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyPostgresMigrations,
  assertPostgresSchema,
  getPostgresMigrationStatus,
} from './migrations';
import type { PostgresMigration } from './migrations-state';

const baseUrl = process.env.SERVER_PLATFORM_POSTGRES_TEST_URL;
let pool: Pool | undefined;
const schemas: string[] = [];

async function createSchema(): Promise<string> {
  const schema = `migration_test_${randomUUID().replaceAll('-', '')}`;
  await pool!.query(`CREATE SCHEMA "${schema}"`);
  schemas.push(schema);
  return schema;
}

const migrations: readonly PostgresMigration[] = [
  {
    scope: 'platform',
    version: 1,
    name: 'create_migration_items',
    sql: 'CREATE TABLE migration_items (id integer PRIMARY KEY)',
  },
  {
    scope: 'platform',
    version: 2,
    name: 'add_migration_item_label',
    sql: "ALTER TABLE migration_items ADD COLUMN label text NOT NULL DEFAULT 'fresh'",
  },
];

describe.skipIf(!baseUrl)('PostgreSQL migration runner (SERVER_PLATFORM_POSTGRES_TEST_URL)', () => {
  beforeAll(async () => {
    pool = new Pool({
      connectionString: baseUrl,
      connectionTimeoutMillis: 2_000,
      query_timeout: 2_000,
      statement_timeout: 2_000,
    });
  });

  afterAll(async () => {
    if (!pool) {
      return;
    }
    try {
      await Promise.all(
        schemas.map((schema) => pool!.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)),
      );
    } finally {
      await pool.end();
    }
  });

  it('applies each migration once and supports read-only status and schema assertions', async () => {
    const schema = await createSchema();
    const options = { schema };
    expect(
      (await getPostgresMigrationStatus(baseUrl!, migrations, options)).every(
        (row) => !row.applied,
      ),
    ).toBe(true);
    const historyBeforeApply = await pool!.query<{ exists: boolean }>(
      'SELECT to_regclass($1) IS NOT NULL AS exists',
      [`${schema}.schema_migrations`],
    );
    expect(historyBeforeApply.rows[0].exists).toBe(false);
    expect(
      (await applyPostgresMigrations(baseUrl!, migrations, options)).every((row) => row.applied),
    ).toBe(true);
    expect(
      (await applyPostgresMigrations(baseUrl!, migrations, options)).every((row) => row.applied),
    ).toBe(true);
    const status = await getPostgresMigrationStatus(baseUrl!, migrations, options);
    await expect(assertPostgresSchema(pool!, migrations, options)).resolves.toBeUndefined();
    expect(status.map((row) => row.applied)).toEqual([true, true]);
    const table = await pool!.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM "${schema}".schema_migrations`,
    );
    expect(table.rows[0].count).toBe(2);
    await pool!.query(
      `INSERT INTO "${schema}".schema_migrations (scope, version, name, checksum) VALUES ('demo', 1, 'demo_one', 'independent')`,
    );
    expect(
      (
        await getPostgresMigrationStatus(baseUrl!, migrations, {
          schema,
          scopes: ['platform'],
        })
      ).every((row) => row.applied),
    ).toBe(true);
  });

  it('serializes concurrent runners and lets the second runner observe the completed history', async () => {
    const schema = await createSchema();
    const result = await Promise.all([
      applyPostgresMigrations(baseUrl!, migrations, { schema }),
      applyPostgresMigrations(baseUrl!, migrations, { schema }),
    ]);
    expect(result.every((status) => status.every((row) => row.applied))).toBe(true);
  });

  it('upgrades a tracked schema while preserving rows', async () => {
    const schema = await createSchema();
    await applyPostgresMigrations(baseUrl!, migrations.slice(0, 1), { schema });
    await pool!.query(`INSERT INTO "${schema}".migration_items (id) VALUES (7)`);
    await applyPostgresMigrations(baseUrl!, migrations, { schema });
    const result = await pool!.query<{ id: number; label: string }>(
      `SELECT id, label FROM "${schema}".migration_items`,
    );
    expect(result.rows).toEqual([{ id: 7, label: 'fresh' }]);
  });

  it('bounds lock acquisition and recovers after the other session releases it', async () => {
    const schema = await createSchema();
    const held = await pool!.connect();
    const lockName = `server-platform:migrations:${schema}`;
    try {
      await held.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [lockName]);
      await expect(applyPostgresMigrations(baseUrl!, migrations, { schema })).rejects.toThrow(
        'lock acquisition timed out',
      );
    } finally {
      await held.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [lockName]);
      held.release();
    }
    await expect(applyPostgresMigrations(baseUrl!, migrations, { schema })).resolves.toMatchObject([
      { applied: true },
      { applied: true },
    ]);
  }, 10_000);

  it('rolls back a failed migration without recording it', async () => {
    const schema = await createSchema();
    const failing: readonly PostgresMigration[] = [
      {
        scope: 'platform',
        version: 1,
        name: 'create_then_fail',
        sql: 'CREATE TABLE rolled_back (id integer); SELECT 1 / 0',
      },
    ];
    await expect(applyPostgresMigrations(baseUrl!, failing, { schema })).rejects.toThrow(
      'platform:1 failed',
    );
    const result = await pool!.query<{ table_name: string | null }>(
      'SELECT to_regclass($1) AS table_name',
      [`${schema}.rolled_back`],
    );
    expect(result.rows[0].table_name).toBeNull();
    expect((await getPostgresMigrationStatus(baseUrl!, failing, { schema }))[0].applied).toBe(
      false,
    );
    await expect(
      applyPostgresMigrations(
        baseUrl!,
        [{ ...failing[0], sql: 'CREATE TABLE rolled_back (id integer)' }],
        { schema },
      ),
    ).resolves.toMatchObject([{ applied: true, version: 1 }]);
  });

  it('rejects unknown history, checksum drift, gaps, missing schemas, and existing untracked tables', async () => {
    const unknownSchema = await createSchema();
    await applyPostgresMigrations(baseUrl!, migrations, {
      schema: unknownSchema,
    });
    await pool!.query(
      `INSERT INTO "${unknownSchema}".schema_migrations (scope, version, name, checksum) VALUES ('platform', 3, 'unknown', 'x')`,
    );
    await expect(
      getPostgresMigrationStatus(baseUrl!, migrations, {
        schema: unknownSchema,
      }),
    ).rejects.toThrow('unknown migration');

    const driftSchema = await createSchema();
    await applyPostgresMigrations(baseUrl!, migrations, {
      schema: driftSchema,
    });
    await expect(
      getPostgresMigrationStatus(baseUrl!, [{ ...migrations[0], sql: 'SELECT 1' }, migrations[1]], {
        schema: driftSchema,
      }),
    ).rejects.toThrow('does not match');

    const gapSchema = await createSchema();
    await applyPostgresMigrations(baseUrl!, migrations, {
      schema: gapSchema,
    });
    await pool!.query(
      `DELETE FROM "${gapSchema}".schema_migrations WHERE scope='platform' AND version=1`,
    );
    await expect(
      getPostgresMigrationStatus(baseUrl!, migrations, { schema: gapSchema }),
    ).rejects.toThrow('version gap');

    await expect(
      getPostgresMigrationStatus(baseUrl!, migrations, {
        schema: 'missing_migration_test_schema',
      }),
    ).rejects.toThrow('schema does not exist');

    const untrackedSchema = await createSchema();
    await pool!.query(`CREATE TABLE "${untrackedSchema}".migration_items (id integer PRIMARY KEY)`);
    await expect(
      applyPostgresMigrations(baseUrl!, migrations, {
        schema: untrackedSchema,
      }),
    ).rejects.toThrow('platform:1 failed');
    expect(
      await pool!
        .query<{
          exists: boolean;
        }>('SELECT to_regclass($1) IS NOT NULL AS exists', [`${untrackedSchema}.schema_migrations`])
        .then((result) => result.rows[0].exists),
    ).toBe(true);
    expect(
      (
        await getPostgresMigrationStatus(baseUrl!, migrations, {
          schema: untrackedSchema,
        })
      ).every((row) => !row.applied),
    ).toBe(true);
  });
});
