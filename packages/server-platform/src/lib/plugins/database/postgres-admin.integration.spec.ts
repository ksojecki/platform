import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyPostgresMigrations } from './migrations';
import { platformPostgresMigrations } from './platformPostgresMigrations';
import { provisionPostgresAdministrator } from './postgresAdmin';

const url = process.env.SERVER_PLATFORM_POSTGRES_TEST_URL;
let pool: Pool | undefined;
const schemas: string[] = [];

async function freshSchema() {
  const schema = `admin_test_${randomUUID().replaceAll('-', '')}`;
  await pool!.query(`CREATE SCHEMA "${schema}"`);
  schemas.push(schema);
  await applyPostgresMigrations(url!, platformPostgresMigrations, { schema, scopes: ['platform'] });
  return schema;
}

describe.skipIf(!url)('PostgreSQL administrator provisioning', () => {
  beforeAll(() => {
    pool = new Pool({
      connectionString: url,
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

  it('creates once, preserves an existing administrator, and refuses unsafe role changes', async () => {
    const schema = await freshSchema();
    expect(
      await provisionPostgresAdministrator(url!, 'owner@example.com', 'first password 123', schema),
    ).toBe('created');
    await pool!.query(
      `UPDATE "${schema}".users SET display_name = 'Primary demo owner' WHERE email = $1`,
      ['owner@example.com'],
    );
    await pool!.query(
      `UPDATE "${schema}".user_settings s SET preferred_language = 'pl'
       FROM "${schema}".users u WHERE s.user_id = u.id AND u.email = $1`,
      ['owner@example.com'],
    );
    const first = await pool!.query<{
      id: string;
      password_hash: string;
      role: string;
      display_name: string;
      preferred_language: string;
    }>(
      `SELECT u.id, u.password_hash, u.role, u.display_name, s.preferred_language
       FROM "${schema}".users u
       JOIN "${schema}".user_settings s ON s.user_id = u.id
       WHERE u.email = $1`,
      ['owner@example.com'],
    );
    expect(await provisionPostgresAdministrator(url!, 'owner@example.com', undefined, schema)).toBe(
      'unchanged',
    );
    const second = await pool!.query(
      `SELECT u.id, u.password_hash, u.role, u.display_name, s.preferred_language
       FROM "${schema}".users u
       JOIN "${schema}".user_settings s ON s.user_id = u.id
       WHERE u.email = $1`,
      ['owner@example.com'],
    );
    expect(second.rows).toEqual(first.rows);
    await pool!.query(
      `INSERT INTO "${schema}".users
       (id,email,password_hash,first_name,last_name,display_name,role)
       VALUES ($1,$2,$3,'Member','','Member','user')`,
      [randomUUID(), 'member@example.com', 'not-a-real-hash'],
    );
    await expect(
      provisionPostgresAdministrator(url!, 'member@example.com', 'third password 789', schema),
    ).rejects.toThrow('refused');
    await expect(
      provisionPostgresAdministrator(url!, 'different@example.com', 'third password 789', schema),
    ).rejects.toThrow('refused');
  });

  it('normalizes the email and rejects weak credentials before connecting', async () => {
    const schema = await freshSchema();
    expect(
      await provisionPostgresAdministrator(
        url!,
        '  OWNER@Example.COM ',
        'first password 123',
        schema,
      ),
    ).toBe('created');
    const owner = await pool!.query<{ email: string }>(
      `SELECT email FROM "${schema}".users WHERE role = 'admin'`,
    );
    expect(owner.rows[0]?.email).toBe('owner@example.com');

    await expect(
      provisionPostgresAdministrator('postgresql://invalid', 'owner@example.com', 'short', schema),
    ).rejects.toThrow('at least 12 characters');
    await expect(
      provisionPostgresAdministrator(
        'postgresql://invalid',
        'owner@localhost',
        'long enough password',
        schema,
      ),
    ).rejects.toThrow('non-local address');
  });

  it('refuses a missing initial password without inserting an administrator', async () => {
    const schema = await freshSchema();
    await expect(
      provisionPostgresAdministrator(url!, 'owner@example.com', undefined, schema),
    ).rejects.toThrow('Initial administrator password is required.');
    const owners = await pool!.query(
      `SELECT count(*)::int AS count FROM "${schema}".users WHERE role = 'admin'`,
    );
    expect(owners.rows[0]?.count).toBe(0);
  });

  it('refuses to provision before core history exists without creating schema objects', async () => {
    const schema = `admin_test_${randomUUID().replaceAll('-', '')}`;
    await pool!.query(`CREATE SCHEMA "${schema}"`);
    schemas.push(schema);
    await expect(
      provisionPostgresAdministrator(url!, 'owner@example.com', 'first password 123', schema),
    ).rejects.toThrow('provisioning failed');
    const objects = await pool!.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1',
      [schema],
    );
    expect(objects.rows[0]?.count).toBe(0);
  });

  it('serializes concurrent provisioning and produces one administrator', async () => {
    const schema = await freshSchema();
    const results = await Promise.all([
      provisionPostgresAdministrator(url!, 'concurrent@example.com', 'first password 123', schema),
      provisionPostgresAdministrator(url!, 'concurrent@example.com', 'second password 456', schema),
    ]);
    expect(results).toContain('created');
    expect(results).toContain('unchanged');
    const count = await pool!.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM "${schema}".users WHERE role = 'admin'`,
    );
    expect(count.rows[0]?.count).toBe(1);
  });
});
