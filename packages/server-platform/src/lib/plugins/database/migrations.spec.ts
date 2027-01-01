import { describe, expect, it } from 'vitest';
import { assertPostgresSchema, getPostgresMigrationStatus } from './migrations';
import type { PostgresMigration, PostgresMigrationQuery } from './migrations-state';

const migration: PostgresMigration = {
  scope: 'platform',
  version: 1,
  name: 'create_platform_table',
  sql: 'CREATE TABLE platform_example (id integer PRIMARY KEY)',
};

function queryWithRows(responses: unknown[][]): PostgresMigrationQuery {
  return {
    async query() {
      return { rows: (responses.shift() ?? []) as never[] };
    },
  };
}

describe('PostgreSQL migrations', () => {
  it('rejects duplicate, noncontiguous, and invalid manifests before connecting', async () => {
    await expect(getPostgresMigrationStatus('invalid', [])).rejects.toThrow('must not be empty');
    await expect(getPostgresMigrationStatus('invalid', [migration, migration])).rejects.toThrow(
      'duplicate version',
    );
    await expect(
      getPostgresMigrationStatus('invalid', [{ ...migration, version: 2 }]),
    ).rejects.toThrow('contiguous and ordered from 1');
    await expect(
      getPostgresMigrationStatus('invalid', [{ ...migration, version: 2 }, migration]),
    ).rejects.toThrow('contiguous and ordered from 1');
    await expect(
      getPostgresMigrationStatus('invalid', [migration], {
        schema: 'x"; DROP SCHEMA public',
      }),
    ).rejects.toThrow('valid identifier');
  });

  it.each(['pg_catalog', 'pg_temp_1', 'information_schema'])(
    'rejects PostgreSQL system schema %s before connecting',
    async (schema) => {
      await expect(getPostgresMigrationStatus('invalid', [migration], { schema })).rejects.toThrow(
        'valid identifier',
      );
    },
  );

  it('asserts migration state through a runtime-compatible query interface', async () => {
    const query = queryWithRows([
      [{ exists: true }],
      [{ table_name: 'schema_migrations' }],
      [
        {
          scope: 'platform',
          version: 1,
          name: migration.name,
          checksum: 'bad',
        },
      ],
    ]);
    await expect(assertPostgresSchema(query, [migration])).rejects.toThrow('does not match');
  });

  it('reports migrations as pending when the history table does not exist', async () => {
    const query = queryWithRows([[{ exists: true }], [{ table_name: null }]]);
    await expect(assertPostgresSchema(query, [migration])).rejects.toThrow('missing required');
  });
});
