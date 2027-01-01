import type { OAuthIntent, OAuthProviderType } from '@ksojecki/platform-shared';
import { safeInteger, type PostgresDatabase } from './postgres';
import type { OAuthStateRecord } from './types';

type OAuthStateRow = {
  state: string;
  provider: OAuthProviderType;
  code_verifier: string;
  intent: OAuthIntent;
  redirect_to: string;
  user_id: string | null;
  expires_at: string | number;
};

function toOAuthState(row: OAuthStateRow): OAuthStateRecord {
  return {
    state: row.state,
    provider: row.provider,
    codeVerifier: row.code_verifier,
    intent: row.intent,
    redirectTo: row.redirect_to,
    userId: row.user_id ?? undefined,
    expiresAt: safeInteger(row.expires_at, 'expires_at'),
  };
}

export async function insertOAuthState(
  database: PostgresDatabase,
  input: OAuthStateRecord,
): Promise<void> {
  await database.query('DELETE FROM oauth_states WHERE expires_at <= $1', [Date.now()]);
  await database.query(
    'INSERT INTO oauth_states (state,provider,code_verifier,intent,redirect_to,user_id,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [
      input.state,
      input.provider,
      input.codeVerifier,
      input.intent,
      input.redirectTo,
      input.userId ?? null,
      input.expiresAt,
    ],
  );
}

export async function consumeOAuthStateRecord(
  database: PostgresDatabase,
  state: string,
  now: number,
): Promise<OAuthStateRecord | undefined> {
  // One statement removes the row and returns it, so a state can be consumed only once.
  const { rows } = await database.query<OAuthStateRow>(
    'DELETE FROM oauth_states WHERE state=$1 AND expires_at > $2 RETURNING state,provider,code_verifier,intent,redirect_to,user_id,expires_at',
    [state, now],
  );
  return rows[0] ? toOAuthState(rows[0]) : undefined;
}
