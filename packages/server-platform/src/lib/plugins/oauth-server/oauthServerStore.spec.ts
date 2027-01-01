import { describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { hashOpaqueToken } from '../../opaqueToken';
import { createPostgresOAuthServerStore } from './oauthServerStore';

interface StoredToken {
  token_id: string;
  family_id: string;
  client_id: string;
  user_id: string;
  scopes: ('read' | 'write')[];
  access_token_hash: string;
  access_expires_at: string;
  refresh_token_hash: string;
  refresh_expires_at: string;
  rotated_at: string | null;
  revoked_at: string | null;
}

function createFakeRotationDb() {
  const tokens: StoredToken[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    if (
      sql.startsWith('BEGIN') ||
      sql.startsWith('COMMIT') ||
      sql.startsWith('ROLLBACK') ||
      sql.includes('pg_advisory_xact_lock')
    ) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('INSERT INTO oauth_tokens')) {
      tokens.push({
        token_id: String(params[0]),
        family_id: String(params[1]),
        client_id: String(params[2]),
        user_id: String(params[3]),
        scopes: params[4] as ('read' | 'write')[],
        access_token_hash: String(params[5]),
        access_expires_at: String(params[6]),
        refresh_token_hash: String(params[7]),
        refresh_expires_at: String(params[8]),
        rotated_at: null,
        revoked_at: null,
      });
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM oauth_tokens') && sql.includes('WHERE refresh_token_hash = $1')) {
      const found = tokens.filter((t) => t.refresh_token_hash === params[0]);
      return { rows: found, rowCount: found.length };
    }
    if (sql.includes('UPDATE oauth_tokens SET rotated_at = $2 WHERE token_id = $1')) {
      for (const token of tokens) {
        if (token.token_id === params[0]) {
          token.rotated_at = String(params[1]);
        }
      }
      return { rows: [], rowCount: 1 };
    }
    if (
      sql.includes(
        'UPDATE oauth_tokens SET revoked_at = COALESCE(revoked_at, $2) WHERE family_id = $1',
      )
    ) {
      for (const token of tokens) {
        if (token.family_id === params[0] && token.revoked_at === null) {
          token.revoked_at = String(params[1]);
        }
      }
      return { rows: [], rowCount: 1 };
    }
    throw new Error(`Unexpected SQL in unit test: ${sql}`);
  };

  return {
    tokens,
    db: {
      query: query as never,
      withClient: async <T>(fn: (client: PoolClient) => Promise<T>) =>
        fn({ query } as unknown as PoolClient),
    },
  };
}

describe('oauthServerStore refresh rotation', () => {
  it('rotates refresh tokens and revokes the whole family on replay', async () => {
    const { tokens, db } = createFakeRotationDb();
    const initialRefresh = 'ort_initial_refresh_token';
    tokens.push({
      token_id: 'tok-1',
      family_id: 'fam-1',
      client_id: 'oac-1',
      user_id: 'user-1',
      scopes: ['read', 'write'],
      access_token_hash: hashOpaqueToken('oat_initial'),
      access_expires_at: '2000',
      refresh_token_hash: hashOpaqueToken(initialRefresh),
      refresh_expires_at: '999999',
      rotated_at: null,
      revoked_at: null,
    });

    const store = createPostgresOAuthServerStore(db);
    const firstRefresh = await store.refreshAccessToken({
      refreshToken: initialRefresh,
      clientId: 'oac-1',
      now: 1000 * 1000,
    });
    expect(firstRefresh.status).toBe('issued');
    expect(tokens).toHaveLength(2);
    expect(tokens[0]?.rotated_at).toBe('1000');

    const replay = await store.refreshAccessToken({
      refreshToken: initialRefresh,
      clientId: 'oac-1',
      now: 1100 * 1000,
    });
    expect(replay).toEqual({ status: 'invalid_grant' });
    expect(tokens[0]?.revoked_at).toBe('1100');
    expect(tokens[1]?.revoked_at).toBe('1100');

    if (firstRefresh.status !== 'issued') {
      throw new Error('Expected initial refresh to issue tokens');
    }
    const followUp = await store.refreshAccessToken({
      refreshToken: firstRefresh.refreshToken,
      clientId: 'oac-1',
      now: 1200 * 1000,
    });
    expect(followUp).toEqual({ status: 'invalid_grant' });
  });
});
