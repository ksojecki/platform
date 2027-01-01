import { randomUUID } from 'node:crypto';
import type {
  PersonalAccessTokenScope,
  PersonalAccessTokenSummary,
  UserRole,
} from '@ksojecki/platform-shared';
import {
  PERSONAL_ACCESS_TOKEN_MAX_ACTIVE,
  PERSONAL_ACCESS_TOKEN_PREFIX,
} from '@ksojecki/platform-shared';
import { generateOpaqueToken, hashOpaqueToken } from '../../opaqueToken';
import { safeInteger, type PostgresDatabase } from './postgres';
import { AVATAR_VERSION, runTransaction, toAvatarUrl } from './postgresUsers';
import type { AuthStoreSession } from './types';

const DAY_SECONDS = 24 * 60 * 60;
const LAST_USED_THROTTLE_SECONDS = 60;
const TOKEN_DISPLAY_PREFIX_LENGTH = 12;

export interface CreateAccessTokenInput {
  userId: string;
  name: string;
  scopes: PersonalAccessTokenScope[];
  expiresInDays: number;
  now?: number;
}

export type CreateAccessTokenResult =
  | { status: 'created'; token: PersonalAccessTokenSummary; plaintext: string }
  | { status: 'limit_reached' };

export interface AuthenticatedAccessToken {
  tokenId: string;
  scopes: PersonalAccessTokenScope[];
  session: AuthStoreSession;
}

interface AccessTokenRow {
  id: string;
  name: string;
  token_prefix: string;
  scopes: PersonalAccessTokenScope[];
  created_at: string;
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

interface ActiveAccessTokenJoinRow {
  id: string;
  user_id: string;
  scopes: PersonalAccessTokenScope[];
  expires_at: string;
  email: string;
  first_name: string;
  last_name: string;
  display_name: string;
  role: UserRole;
  avatar_version: string | null;
}

function nowSeconds(now?: number): number {
  return Math.floor((now ?? Date.now()) / 1000);
}

function toAccessTokenSummary(row: AccessTokenRow): PersonalAccessTokenSummary {
  return {
    id: row.id,
    name: row.name,
    scopes: [...row.scopes],
    prefix: row.token_prefix,
    createdAt: safeInteger(row.created_at, 'created_at') * 1000,
    expiresAt: safeInteger(row.expires_at, 'expires_at') * 1000,
    lastUsedAt:
      row.last_used_at === null ? null : safeInteger(row.last_used_at, 'last_used_at') * 1000,
    revokedAt: row.revoked_at === null ? null : safeInteger(row.revoked_at, 'revoked_at') * 1000,
  };
}

async function insertAccessTokenRow(
  client: { query: PostgresDatabase['query'] },
  input: CreateAccessTokenInput,
  currentSeconds: number,
  expiresAtSeconds: number,
): Promise<CreateAccessTokenResult> {
  const plaintext = generateOpaqueToken(PERSONAL_ACCESS_TOKEN_PREFIX);
  const { rows } = await client.query<AccessTokenRow>(
    `INSERT INTO personal_access_tokens
       (id, user_id, name, token_hash, token_prefix, scopes, created_at, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, name, token_prefix, scopes, created_at, expires_at, last_used_at, revoked_at`,
    [
      randomUUID(),
      input.userId,
      input.name,
      hashOpaqueToken(plaintext),
      plaintext.slice(0, TOKEN_DISPLAY_PREFIX_LENGTH),
      input.scopes,
      currentSeconds,
      expiresAtSeconds,
    ],
  );
  const created = rows[0];
  if (!created) {
    throw new Error('Failed to create personal access token.');
  }

  return {
    status: 'created',
    token: toAccessTokenSummary(created),
    plaintext,
  };
}

export async function createAccessTokenRecord(
  database: PostgresDatabase,
  input: CreateAccessTokenInput,
): Promise<CreateAccessTokenResult> {
  const currentSeconds = nowSeconds(input.now);
  const expiresAtSeconds = currentSeconds + input.expiresInDays * DAY_SECONDS;

  return database.withClient((client) =>
    runTransaction(client, async () => {
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [input.userId]);
      const countResult = await client.query<{ active_count: string }>(
        `SELECT count(*)::text AS active_count
         FROM personal_access_tokens
         WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > $2`,
        [input.userId, currentSeconds],
      );
      if (Number(countResult.rows[0]?.active_count ?? 0) >= PERSONAL_ACCESS_TOKEN_MAX_ACTIVE) {
        return { status: 'limit_reached' };
      }

      return insertAccessTokenRow(client, input, currentSeconds, expiresAtSeconds);
    }),
  );
}

export async function listAccessTokenRecords(
  database: PostgresDatabase,
  userId: string,
  now?: number,
): Promise<PersonalAccessTokenSummary[]> {
  const currentSeconds = nowSeconds(now);
  const { rows } = await database.query<AccessTokenRow>(
    `SELECT id, name, token_prefix, scopes, created_at, expires_at, last_used_at, revoked_at
     FROM personal_access_tokens
     WHERE user_id = $1 AND (revoked_at IS NULL OR expires_at > $2)
     ORDER BY created_at DESC, id DESC`,
    [userId, currentSeconds],
  );
  return rows.map(toAccessTokenSummary);
}

export async function revokeAccessTokenRecord(
  database: PostgresDatabase,
  userId: string,
  tokenId: string,
  now?: number,
): Promise<boolean> {
  const currentSeconds = nowSeconds(now);
  const result = await database.query(
    `UPDATE personal_access_tokens
     SET revoked_at = COALESCE(revoked_at, $3)
     WHERE id = $1 AND user_id = $2`,
    [tokenId, userId, currentSeconds],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function findActiveAccessTokenByHashRecord(
  database: PostgresDatabase,
  tokenHash: string,
  now?: number,
): Promise<AuthenticatedAccessToken | undefined> {
  const currentSeconds = nowSeconds(now);
  const { rows } = await database.query<ActiveAccessTokenJoinRow>(
    `SELECT t.id, t.user_id, t.scopes, t.expires_at,
            u.email, u.first_name, u.last_name, u.display_name, u.role, ${AVATAR_VERSION}
     FROM personal_access_tokens t
     JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1 AND t.revoked_at IS NULL AND t.expires_at > $2`,
    [tokenHash, currentSeconds],
  );
  const row = rows[0];
  if (!row) {
    return undefined;
  }

  return {
    tokenId: row.id,
    scopes: [...row.scopes],
    session: {
      token: `pat:${row.id}`,
      userId: row.user_id,
      expiresAt: safeInteger(row.expires_at, 'expires_at') * 1000,
      userEmail: row.email,
      userName: row.first_name,
      userSurname: row.last_name,
      userDisplayName: row.display_name,
      userAvatarUrl: toAvatarUrl(row.user_id, row.avatar_version),
      userRole: row.role,
    },
  };
}

export async function touchAccessTokenLastUsedRecord(
  database: PostgresDatabase,
  tokenId: string,
  now?: number,
): Promise<void> {
  const currentSeconds = nowSeconds(now);
  const thresholdSeconds = currentSeconds - LAST_USED_THROTTLE_SECONDS;
  await database.query(
    `UPDATE personal_access_tokens
     SET last_used_at = $2
     WHERE id = $1 AND (last_used_at IS NULL OR last_used_at <= $3)`,
    [tokenId, currentSeconds, thresholdSeconds],
  );
}
