import { generateOpaqueToken, hashOpaqueToken } from '../../opaqueToken';
import type { PostgresDatabase } from '../database/postgres';
import { runTransaction } from '../database/postgresUsers';
import {
  ACTIVE_OAUTH_TOKEN_SELECT,
  exchangeCodeInTx,
  refreshTokenInTx,
  registerClientInTx,
  toAuthenticatedToken,
  toClientRecord,
  type ActiveOAuthTokenJoinRow,
  type ClientRow,
} from './oauthServerQueries';
import { OAUTH_CODE_TTL_SECONDS, OAUTH_MAX_CLIENTS, type OAuthServerStore } from './types';

function nowSeconds(now?: number): number {
  return Math.floor((now ?? Date.now()) / 1000);
}

async function revokeTokenRecord(
  database: Pick<PostgresDatabase, 'query'>,
  token: string,
  currentSeconds: number,
): Promise<void> {
  const tokenHash = hashOpaqueToken(token);
  const { rows } = await database.query<{
    token_id: string;
    family_id: string;
    is_refresh: boolean;
  }>(
    `SELECT token_id, family_id, (refresh_token_hash = $1) AS is_refresh
     FROM oauth_tokens
     WHERE access_token_hash = $1 OR refresh_token_hash = $1`,
    [tokenHash],
  );
  const match = rows[0];
  if (!match) {
    return;
  }
  const sql = match.is_refresh
    ? 'UPDATE oauth_tokens SET revoked_at = COALESCE(revoked_at, $2) WHERE family_id = $1'
    : 'UPDATE oauth_tokens SET revoked_at = COALESCE(revoked_at, $2) WHERE token_id = $1';
  await database.query(sql, [match.is_refresh ? match.family_id : match.token_id, currentSeconds]);
}

async function createCodeRecord(
  database: Pick<PostgresDatabase, 'query'>,
  input: Parameters<OAuthServerStore['createAuthorizationCode']>[0],
): Promise<{ code: string; expiresAt: number }> {
  const expiresAt = nowSeconds(input.now) + OAUTH_CODE_TTL_SECONDS;
  const code = generateOpaqueToken();
  await database.query(
    `INSERT INTO oauth_codes
       (code_hash, client_id, user_id, redirect_uri, scopes, code_challenge, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      hashOpaqueToken(code),
      input.clientId,
      input.userId,
      input.redirectUri,
      input.scopes,
      input.codeChallenge,
      expiresAt,
    ],
  );
  return { code, expiresAt: expiresAt * 1000 };
}

export function createPostgresOAuthServerStore(
  database: Pick<PostgresDatabase, 'query' | 'withClient'>,
  options?: { maxClients?: number },
): OAuthServerStore {
  const maxClients = options?.maxClients ?? OAUTH_MAX_CLIENTS;

  return {
    registerClient(input) {
      const currentSeconds = nowSeconds(input.now);
      return database.withClient((client) =>
        runTransaction(client, () =>
          registerClientInTx(client, {
            clientName: input.clientName,
            redirectUris: input.redirectUris,
            currentSeconds,
            maxClients,
          }),
        ),
      );
    },

    async findClientById(clientId) {
      const { rows } = await database.query<ClientRow>(
        'SELECT client_id, client_name, redirect_uris, created_at FROM oauth_clients WHERE client_id = $1',
        [clientId],
      );
      return rows[0] ? toClientRecord(rows[0]) : undefined;
    },

    createAuthorizationCode: (input) => createCodeRecord(database, input),

    exchangeAuthorizationCode(input) {
      const currentSeconds = nowSeconds(input.now);
      return database.withClient((client) =>
        runTransaction(client, () => exchangeCodeInTx(client, { ...input, currentSeconds })),
      );
    },

    refreshAccessToken(input) {
      const currentSeconds = nowSeconds(input.now);
      return database.withClient((client) =>
        runTransaction(client, () => refreshTokenInTx(client, { ...input, currentSeconds })),
      );
    },

    revokeToken: (input) => revokeTokenRecord(database, input.token, nowSeconds(input.now)),

    async findActiveAccessTokenByHash(tokenHash, now) {
      const { rows } = await database.query<ActiveOAuthTokenJoinRow>(ACTIVE_OAUTH_TOKEN_SELECT, [
        tokenHash,
        nowSeconds(now),
      ]);
      return rows[0] ? toAuthenticatedToken(rows[0]) : undefined;
    },
  };
}
