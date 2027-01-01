import { randomUUID } from 'node:crypto';
import type { PersonalAccessTokenScope, UserRole } from '@ksojecki/platform-shared';
import { generateOpaqueToken, hashOpaqueToken } from '../../opaqueToken';
import { safeInteger, type PostgresDatabase } from '../database/postgres';
import type { AuthenticatedAccessToken } from '../database/postgresAccessTokens';
import { AVATAR_VERSION, toAvatarUrl } from '../database/postgresUsers';
import { verifyPkceS256 } from './oauthValidation';
import {
  OAUTH_ACCESS_TOKEN_PREFIX,
  OAUTH_ACCESS_TOKEN_TTL_SECONDS,
  OAUTH_CLIENT_PRUNE_GRACE_SECONDS,
  OAUTH_REFRESH_TOKEN_PREFIX,
  OAUTH_REFRESH_TOKEN_TTL_SECONDS,
  type ExchangeCodeResult,
  type IssuedOAuthTokens,
  type OAuthClientRecord,
  type RefreshTokenResult,
  type RegisterClientResult,
} from './types';

export interface QueryExecutor {
  query: PostgresDatabase['query'];
}

export interface ClientRow {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
  created_at: string;
}

interface CodeRow {
  code_hash: string;
  client_id: string;
  user_id: string;
  redirect_uri: string;
  scopes: PersonalAccessTokenScope[];
  code_challenge: string;
  expires_at: string;
}

interface RefreshTokenRow {
  token_id: string;
  family_id: string;
  client_id: string;
  user_id: string;
  scopes: PersonalAccessTokenScope[];
  refresh_expires_at: string;
  rotated_at: string | null;
  revoked_at: string | null;
}

export interface ActiveOAuthTokenJoinRow {
  token_id: string;
  user_id: string;
  scopes: PersonalAccessTokenScope[];
  access_expires_at: string;
  email: string;
  first_name: string;
  last_name: string;
  display_name: string;
  role: UserRole;
  avatar_version: string | null;
}

export function toClientRecord(row: ClientRow): OAuthClientRecord {
  return {
    clientId: row.client_id,
    clientName: row.client_name,
    redirectUris: [...row.redirect_uris],
    createdAt: safeInteger(row.created_at, 'created_at') * 1000,
  };
}

export function toAuthenticatedToken(row: ActiveOAuthTokenJoinRow): AuthenticatedAccessToken {
  return {
    tokenId: row.token_id,
    scopes: [...row.scopes],
    session: {
      token: `oat:${row.token_id}`,
      userId: row.user_id,
      expiresAt: safeInteger(row.access_expires_at, 'access_expires_at') * 1000,
      userEmail: row.email,
      userName: row.first_name,
      userSurname: row.last_name,
      userDisplayName: row.display_name,
      userAvatarUrl: toAvatarUrl(row.user_id, row.avatar_version),
      userRole: row.role,
    },
  };
}

export const ACTIVE_OAUTH_TOKEN_SELECT = `
  SELECT t.token_id, t.user_id, t.scopes, t.access_expires_at,
         u.email, u.first_name, u.last_name, u.display_name, u.role, ${AVATAR_VERSION}
  FROM oauth_tokens t
  JOIN users u ON u.id = t.user_id
  WHERE t.access_token_hash = $1
    AND t.revoked_at IS NULL
    AND t.access_expires_at > $2`;

async function insertTokenPair(
  client: QueryExecutor,
  params: {
    familyId: string;
    clientId: string;
    userId: string;
    scopes: PersonalAccessTokenScope[];
    currentSeconds: number;
  },
): Promise<IssuedOAuthTokens> {
  const accessToken = generateOpaqueToken(OAUTH_ACCESS_TOKEN_PREFIX);
  const refreshToken = generateOpaqueToken(OAUTH_REFRESH_TOKEN_PREFIX);
  await client.query(
    `INSERT INTO oauth_tokens
       (token_id, family_id, client_id, user_id, scopes,
        access_token_hash, access_expires_at, refresh_token_hash, refresh_expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      randomUUID(),
      params.familyId,
      params.clientId,
      params.userId,
      params.scopes,
      hashOpaqueToken(accessToken),
      params.currentSeconds + OAUTH_ACCESS_TOKEN_TTL_SECONDS,
      hashOpaqueToken(refreshToken),
      params.currentSeconds + OAUTH_REFRESH_TOKEN_TTL_SECONDS,
      params.currentSeconds,
    ],
  );
  return {
    status: 'issued',
    accessToken,
    refreshToken,
    expiresIn: OAUTH_ACCESS_TOKEN_TTL_SECONDS,
    scopes: [...params.scopes],
  };
}

async function countClients(client: QueryExecutor): Promise<number> {
  const result = await client.query<{ total: string }>(
    'SELECT count(*)::text AS total FROM oauth_clients',
  );
  return Number(result.rows[0]?.total ?? 0);
}

async function pruneUnusedClients(client: QueryExecutor, currentSeconds: number): Promise<void> {
  await client.query(
    `DELETE FROM oauth_clients c
     WHERE c.created_at <= $2
       AND NOT EXISTS (
       SELECT 1 FROM oauth_tokens t
       WHERE t.client_id = c.client_id
         AND t.revoked_at IS NULL
         AND (t.access_expires_at > $1 OR (t.rotated_at IS NULL AND t.refresh_expires_at > $1))
     )
       AND NOT EXISTS (
         SELECT 1 FROM oauth_codes oc
         WHERE oc.client_id = c.client_id AND oc.consumed_at IS NULL AND oc.expires_at > $1
       )`,
    [currentSeconds, currentSeconds - OAUTH_CLIENT_PRUNE_GRACE_SECONDS],
  );
}

export async function registerClientInTx(
  client: QueryExecutor,
  input: { clientName: string; redirectUris: string[]; currentSeconds: number; maxClients: number },
): Promise<RegisterClientResult> {
  let total = await countClients(client);
  if (total >= input.maxClients) {
    await pruneUnusedClients(client, input.currentSeconds);
    total = await countClients(client);
  }
  if (total >= input.maxClients) {
    return { status: 'limit_reached' };
  }
  const { rows } = await client.query<ClientRow>(
    `INSERT INTO oauth_clients (client_id, client_name, redirect_uris, created_at)
     VALUES ($1, $2, $3::jsonb, $4)
     RETURNING client_id, client_name, redirect_uris, created_at`,
    [
      `oac_${randomUUID()}`,
      input.clientName,
      JSON.stringify(input.redirectUris),
      input.currentSeconds,
    ],
  );
  const created = rows[0];
  if (!created) {
    throw new Error('Failed to register OAuth client.');
  }
  return { status: 'created', client: toClientRecord(created) };
}

function isCodeRowValid(
  row: CodeRow,
  input: { clientId: string; redirectUri: string; codeVerifier: string },
  currentSeconds: number,
): boolean {
  if (safeInteger(row.expires_at, 'expires_at') <= currentSeconds) {
    return false;
  }
  if (row.client_id !== input.clientId || row.redirect_uri !== input.redirectUri) {
    return false;
  }
  return verifyPkceS256(input.codeVerifier, row.code_challenge);
}

export async function exchangeCodeInTx(
  client: QueryExecutor,
  input: {
    code: string;
    clientId: string;
    redirectUri: string;
    codeVerifier: string;
    currentSeconds: number;
  },
): Promise<ExchangeCodeResult> {
  const { rows } = await client.query<CodeRow>(
    `UPDATE oauth_codes
     SET consumed_at = $2
     WHERE code_hash = $1 AND consumed_at IS NULL
     RETURNING code_hash, client_id, user_id, redirect_uri, scopes, code_challenge, expires_at`,
    [hashOpaqueToken(input.code), input.currentSeconds],
  );
  const row = rows[0];
  if (!row || !isCodeRowValid(row, input, input.currentSeconds)) {
    return { status: 'invalid_grant' };
  }
  return insertTokenPair(client, {
    familyId: randomUUID(),
    clientId: row.client_id,
    userId: row.user_id,
    scopes: row.scopes,
    currentSeconds: input.currentSeconds,
  });
}

async function lockRefreshTokenFamily(
  client: QueryExecutor,
  tokenHash: string,
): Promise<RefreshTokenRow | undefined> {
  const initial = await client.query<{ family_id: string }>(
    'SELECT family_id FROM oauth_tokens WHERE refresh_token_hash = $1',
    [tokenHash],
  );
  const familyId = initial.rows[0]?.family_id;
  if (!familyId) {
    return undefined;
  }
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [familyId]);
  const { rows } = await client.query<RefreshTokenRow>(
    `SELECT token_id, family_id, client_id, user_id, scopes,
            refresh_expires_at, rotated_at, revoked_at
     FROM oauth_tokens
     WHERE refresh_token_hash = $1
     FOR UPDATE`,
    [tokenHash],
  );
  return rows[0];
}

export async function refreshTokenInTx(
  client: QueryExecutor,
  input: { refreshToken: string; clientId?: string; currentSeconds: number },
): Promise<RefreshTokenResult> {
  const row = await lockRefreshTokenFamily(client, hashOpaqueToken(input.refreshToken));
  if (!row || (input.clientId !== undefined && row.client_id !== input.clientId)) {
    return { status: 'invalid_grant' };
  }
  if (row.rotated_at !== null) {
    await client.query(
      'UPDATE oauth_tokens SET revoked_at = COALESCE(revoked_at, $2) WHERE family_id = $1',
      [row.family_id, input.currentSeconds],
    );
    return { status: 'invalid_grant' };
  }
  if (
    row.revoked_at !== null ||
    safeInteger(row.refresh_expires_at, 'refresh_expires_at') <= input.currentSeconds
  ) {
    return { status: 'invalid_grant' };
  }
  await client.query('UPDATE oauth_tokens SET rotated_at = $2 WHERE token_id = $1', [
    row.token_id,
    input.currentSeconds,
  ]);
  return insertTokenPair(client, {
    familyId: row.family_id,
    clientId: row.client_id,
    userId: row.user_id,
    scopes: row.scopes,
    currentSeconds: input.currentSeconds,
  });
}
