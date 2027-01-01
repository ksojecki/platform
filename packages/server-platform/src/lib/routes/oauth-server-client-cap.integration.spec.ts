import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { OAUTH_CLIENT_PRUNE_GRACE_SECONDS } from '../plugins/oauth-server/types';
import {
  baseUrl,
  createOAuthTestServer,
  registerTestClient,
  type TestHandle,
} from './oauth-server-test-fixture.test-utils';

const OLD_SECONDS = OAUTH_CLIENT_PRUNE_GRACE_SECONDS + 60;
const REDIRECT_URI = 'https://claude.ai/api/mcp/auth_callback';

async function clientNames(pool: Pool): Promise<string[]> {
  const { rows } = await pool.query<{ client_name: string }>(
    'SELECT client_name FROM oauth_clients ORDER BY client_name',
  );
  return rows.map((row) => row.client_name);
}

async function ageClients(pool: Pool, clientNamesToAge: string[]): Promise<void> {
  await pool.query(
    'UPDATE oauth_clients SET created_at = created_at - $2 WHERE client_name = ANY($1)',
    [clientNamesToAge, OLD_SECONDS],
  );
}

async function clientIdFor(pool: Pool, clientName: string): Promise<string> {
  const { rows } = await pool.query<{ client_id: string }>(
    'SELECT client_id FROM oauth_clients WHERE client_name = $1',
    [clientName],
  );
  return rows[0]!.client_id;
}

describe.skipIf(!baseUrl)('OAuth client cap pruning', () => {
  const handles: TestHandle[] = [];
  const pools: Pool[] = [];

  afterEach(async () => {
    await Promise.all(pools.splice(0, pools.length).map((pool) => pool.end()));
    const toClean = handles.splice(0, handles.length);
    await Promise.all(toClean.map((handle) => handle.cleanup()));
  });

  async function startServer(maxClients: number): Promise<{
    server: FastifyInstance;
    pool: Pool;
  }> {
    const handle = await createOAuthTestServer({ maxClients });
    handles.push(handle);
    const pool = new Pool({ connectionString: handle.databaseUrl });
    handles.push({
      server: handle.server,
      databaseUrl: handle.databaseUrl,
      cleanup: () => pool.end(),
    });
    return { server: handle.server, pool };
  }

  it('keeps a fresh unused client and returns limit_reached at the cap', async () => {
    const { server, pool } = await startServer(2);

    expect((await registerTestClient(server, 'First')).statusCode).toBe(201);
    expect((await registerTestClient(server, 'Second')).statusCode).toBe(201);

    const limited = await registerTestClient(server, 'Third');
    expect(limited.statusCode).toBe(429);
    expect(limited.json<{ error: string }>().error).toBe('invalid_client_metadata');
    expect(await clientNames(pool)).toEqual(['First', 'Second']);
  });

  it('prunes an old unused client at the cap', async () => {
    const { server, pool } = await startServer(2);

    await registerTestClient(server, 'Old');
    await registerTestClient(server, 'Recent');
    await ageClients(pool, ['Old']);

    expect((await registerTestClient(server, 'Third')).statusCode).toBe(201);
    expect(await clientNames(pool)).toEqual(['Recent', 'Third']);
  });

  it('keeps old clients that hold a live token or a pending code', async () => {
    const { server, pool } = await startServer(3);

    await registerTestClient(server, 'WithToken');
    await registerTestClient(server, 'WithCode');
    await registerTestClient(server, 'Unused');
    await ageClients(pool, ['WithToken', 'WithCode', 'Unused']);

    const userId = (await pool.query<{ id: string }>('SELECT id FROM users LIMIT 1')).rows[0]!.id;
    const future = Math.floor(Date.now() / 1000) + 3600;
    await pool.query(
      `INSERT INTO oauth_tokens (token_id, family_id, client_id, user_id, scopes,
         access_token_hash, access_expires_at, refresh_token_hash, refresh_expires_at)
       VALUES ('tok-live', 'fam-live', $1, $2, ARRAY['read'], 'acc-live', $3, 'ref-live', $3)`,
      [await clientIdFor(pool, 'WithToken'), userId, future],
    );
    await pool.query(
      `INSERT INTO oauth_codes (code_hash, client_id, user_id, redirect_uri, scopes,
         code_challenge, expires_at)
       VALUES ('code-pending', $1, $2, $3, ARRAY['read'], 'challenge', $4)`,
      [await clientIdFor(pool, 'WithCode'), userId, REDIRECT_URI, future],
    );

    expect((await registerTestClient(server, 'Fourth')).statusCode).toBe(201);
    expect(await clientNames(pool)).toEqual(['Fourth', 'WithCode', 'WithToken']);
  });
});
