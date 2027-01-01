import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import databasePlugin from './index';
import { applyPostgresMigrations } from './migrations';
import { migrationChecksum } from './migrations-state';
import { platformPostgresMigrations } from './platformPostgresMigrations';

const baseUrl = process.env.SERVER_PLATFORM_POSTGRES_TEST_URL;
let schema = '';
let schemaCreated = false;
let pool: Pool | undefined;

describe.skipIf(!baseUrl)('platform PostgreSQL core schema migration', () => {
  beforeAll(async () => {
    schema = `platform_core_${randomUUID().replaceAll('-', '')}`;
    pool = new Pool({
      connectionString: baseUrl,
      connectionTimeoutMillis: 2_000,
      query_timeout: 2_000,
      statement_timeout: 2_000,
    });
    await pool.query(`CREATE SCHEMA "${schema}"`);
    schemaCreated = true;
    await applyPostgresMigrations(baseUrl!, platformPostgresMigrations, { schema });
  }, 10_000);

  afterAll(async () => {
    if (pool) {
      try {
        if (schemaCreated) {
          await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        }
      } finally {
        await pool.end();
      }
    }
  });

  it('preserves text IDs, inserts English defaults safely, enforces constraints, and cascades', async () => {
    await pool!.query('SET search_path TO public');
    await pool!.query(
      `INSERT INTO "${schema}".users (id,email,password_hash,display_name) VALUES ('legacy-id','legacy@example.invalid','hash','Legacy')`,
    );
    const settings = await pool!.query<{ preferred_language: string }>(
      `SELECT preferred_language FROM "${schema}".user_settings WHERE user_id='legacy-id'`,
    );
    expect(settings.rows[0].preferred_language).toBe('en');
    await expect(
      pool!.query(
        `UPDATE "${schema}".user_settings SET preferred_language='fr' WHERE user_id='legacy-id'`,
      ),
    ).rejects.toThrow(/user_settings_preferred_language_check/);
    await expect(
      pool!.query(
        `INSERT INTO "${schema}".users (id,email,password_hash,display_name,role) VALUES ('bad-role','bad@example.invalid','hash','Bad','owner')`,
      ),
    ).rejects.toThrow(/users_role_check/);
    await pool!.query(
      `INSERT INTO "${schema}".oauth_providers (id,user_id,provider,provider_user_id) VALUES ('legacy-oauth','legacy-id','google','subject')`,
    );
    await pool!.query(
      `INSERT INTO "${schema}".users (id,email,password_hash,display_name) VALUES ('second-id','second@example.invalid','hash','Second')`,
    );
    await expect(
      pool!.query(
        `INSERT INTO "${schema}".oauth_providers (id,user_id,provider,provider_user_id) VALUES ('duplicate-oauth','legacy-id','google','other-subject')`,
      ),
    ).rejects.toThrow(/oauth_providers_user_id_provider_key/);
    await expect(
      pool!.query(
        `INSERT INTO "${schema}".oauth_providers (id,user_id,provider,provider_user_id) VALUES ('duplicate-identity','second-id','google','subject')`,
      ),
    ).rejects.toThrow(/oauth_providers_provider_provider_user_id_key/);
    await pool!.query(
      `INSERT INTO "${schema}".sessions (token,user_id,expires_at) VALUES ('legacy-session','legacy-id',1)`,
    );
    await pool!.query(
      `INSERT INTO "${schema}".oauth_clients (client_id,client_name,redirect_uris) VALUES ('oauth-client-1','Test MCP','["https://claude.ai/api/mcp/auth_callback"]'::jsonb)`,
    );
    await pool!.query(
      `INSERT INTO "${schema}".oauth_codes (code_hash,client_id,user_id,redirect_uri,scopes,code_challenge,expires_at) VALUES ('code-hash-1','oauth-client-1','legacy-id','https://claude.ai/api/mcp/auth_callback',ARRAY['read'],'challenge-1',1000)`,
    );
    await pool!.query(
      `INSERT INTO "${schema}".oauth_tokens (token_id,family_id,client_id,user_id,scopes,access_token_hash,access_expires_at,refresh_token_hash,refresh_expires_at) VALUES ('tok-1','fam-1','oauth-client-1','legacy-id',ARRAY['read'],'acc-hash-1',1000,'ref-hash-1',2000)`,
    );
    await pool!.query(`DELETE FROM "${schema}".users WHERE id='legacy-id'`);
    const remaining = await pool!.query<{ count: number }>(
      `SELECT ((SELECT count(*) FROM "${schema}".user_settings WHERE user_id='legacy-id') + (SELECT count(*) FROM "${schema}".oauth_providers WHERE user_id='legacy-id') + (SELECT count(*) FROM "${schema}".sessions WHERE user_id='legacy-id') + (SELECT count(*) FROM "${schema}".oauth_codes WHERE user_id='legacy-id') + (SELECT count(*) FROM "${schema}".oauth_tokens WHERE user_id='legacy-id'))::int AS count`,
    );
    expect(remaining.rows[0].count).toBe(0);
  });

  it('rejects a schema without history without creating tables at startup', async () => {
    const missing = `${schema}_missing`;
    await pool!.query(`CREATE SCHEMA "${missing}"`);
    const url = new URL(baseUrl!);
    url.searchParams.set('options', `-c search_path=${missing}`);
    const server = Fastify();
    server.register(databasePlugin, {
      project: {
        projectId: 'postgres-missing-migrations',
        database: { backend: 'postgres', connectionString: url.toString(), seedInitialUser: false },
      },
    });
    try {
      await expect(server.ready()).rejects.toThrow(/Run controlled PostgreSQL migrations/);
      const result = await pool!.query<{ table_name: string | null }>(
        'SELECT to_regclass($1) AS table_name',
        [`${missing}.users`],
      );
      expect(result.rows[0].table_name).toBeNull();
    } finally {
      await server.close();
      await pool!.query(`DROP SCHEMA "${missing}" CASCADE`);
    }
  });

  it('rejects incompatible core migration checksums at runtime', async () => {
    await pool!.query(
      `UPDATE "${schema}".schema_migrations SET checksum='unknown' WHERE scope='platform' AND version=1`,
    );
    const url = new URL(baseUrl!);
    url.searchParams.set('options', `-c search_path=${schema}`);
    const server = Fastify();
    server.register(databasePlugin, {
      project: {
        projectId: 'postgres-incompatible-migrations',
        database: { backend: 'postgres', connectionString: url.toString(), seedInitialUser: false },
      },
    });
    try {
      await expect(server.ready()).rejects.toThrow(/missing or incompatible/);
    } finally {
      await server.close();
      await pool!.query(
        `UPDATE "${schema}".schema_migrations SET checksum=$1 WHERE scope='platform' AND version=1`,
        [migrationChecksum(platformPostgresMigrations[0].sql)],
      );
    }
  });
});
