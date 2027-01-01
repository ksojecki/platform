import { randomBytes, randomUUID } from 'node:crypto';
import type { OAuthProviderType, PersonalAccessTokenSummary } from '@ksojecki/platform-shared';
import { verifyPasswordAsync } from './password';
import {
  type AuthStore,
  type AuthStoreSession,
  type OAuthProviderData,
  type OAuthStateRecord,
  createSessionExpiration,
} from './types';
import {
  createAccessTokenRecord,
  findActiveAccessTokenByHashRecord,
  listAccessTokenRecords,
  revokeAccessTokenRecord,
  touchAccessTokenLastUsedRecord,
  type AuthenticatedAccessToken,
  type CreateAccessTokenInput,
  type CreateAccessTokenResult,
} from './postgresAccessTokens';
import { consumeOAuthStateRecord, insertOAuthState } from './postgresOAuthStates';
import { safeInteger, type PostgresDatabase } from './postgres';

import {
  AVATAR_VERSION,
  FIRST_USER_ADVISORY_LOCK_ID,
  USER_FIELDS,
  findLinkedUser,
  insertUser,
  linkProviderRecord,
  normalizeEmail,
  resolveOrCreateUser,
  runTransaction,
  toAvatarUrl,
  toUser,
  type UserRow,
} from './postgresUsers';

class PostgresAuthStore implements AuthStore {
  constructor(private readonly database: PostgresDatabase) {}

  async findUserById(id: string) {
    const { rows } = await this.database.query<UserRow>(
      `SELECT ${USER_FIELDS} FROM users u WHERE u.id = $1`,
      [id],
    );
    return rows[0] ? toUser(rows[0]) : undefined;
  }

  async findUserByEmail(email: string) {
    const { rows } = await this.database.query<UserRow>(
      `SELECT ${USER_FIELDS} FROM users u WHERE u.email = $1`,
      [normalizeEmail(email)],
    );
    return rows[0] ? toUser(rows[0]) : undefined;
  }

  async findUserByOAuthProvider(provider: OAuthProviderType, providerUserId: string) {
    const { rows } = await this.database.query<UserRow>(
      `SELECT ${USER_FIELDS} FROM users u JOIN oauth_providers o ON u.id = o.user_id WHERE o.provider = $1 AND o.provider_user_id = $2`,
      [provider, providerUserId],
    );
    return rows[0] ? toUser(rows[0]) : undefined;
  }

  async createUser(email: string, name: string, surname: string, password: string | null) {
    const normalizedEmail = normalizeEmail(email);
    return this.database.withClient((client) =>
      runTransaction(client, async () => {
        await client.query('SELECT pg_advisory_xact_lock($1)', [FIRST_USER_ADVISORY_LOCK_ID]);
        const existing = await client.query('SELECT 1 FROM users WHERE email = $1', [
          normalizedEmail,
        ]);
        if (existing.rowCount) {
          throw new Error('A user with this email already exists.');
        }
        return insertUser(client, normalizedEmail, name, surname, password);
      }),
    );
  }

  async findOrCreateUserByOAuth(
    provider: OAuthProviderType,
    providerUserId: string,
    email: string,
    name: string,
    surname: string,
    emailVerified: boolean,
  ) {
    const normalizedEmail = normalizeEmail(email);
    return this.database.withClient((client) =>
      runTransaction(client, async () => {
        await client.query('SELECT pg_advisory_xact_lock($1)', [FIRST_USER_ADVISORY_LOCK_ID]);
        const linked = await findLinkedUser(client, provider, providerUserId);
        if (linked) {
          return toUser(linked);
        }
        const user = await resolveOrCreateUser(
          client,
          normalizedEmail,
          name,
          surname,
          emailVerified,
        );
        await linkProviderRecord(client, user.id, provider, providerUserId);
        return { ...user, passwordHash: '' };
      }),
    );
  }

  async linkOAuthProvider(userId: string, provider: OAuthProviderType, providerUserId: string) {
    await this.database.withClient((client) =>
      runTransaction(client, async () => {
        await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [userId]);
        const existing = await client.query(
          'SELECT id,provider_user_id FROM oauth_providers WHERE user_id=$1 AND provider=$2 ORDER BY created_at LIMIT 1',
          [userId, provider],
        );
        if (existing.rows[0]) {
          if (existing.rows[0].provider_user_id !== providerUserId) {
            throw new Error('A different account is already linked for this OAuth provider.');
          }
          return;
        }
        await client.query(
          'INSERT INTO oauth_providers (id,user_id,provider,provider_user_id) VALUES ($1,$2,$3,$4)',
          [randomUUID(), userId, provider, providerUserId],
        );
      }),
    );
  }

  async unlinkOAuthProvider(userId: string, provider: OAuthProviderType) {
    await this.database.query('DELETE FROM oauth_providers WHERE user_id=$1 AND provider=$2', [
      userId,
      provider,
    ]);
  }

  async getOAuthProvider(
    userId: string,
    provider: OAuthProviderType,
  ): Promise<OAuthProviderData | undefined> {
    const { rows } = await this.database.query(
      'SELECT id,user_id,provider,provider_user_id,created_at FROM oauth_providers WHERE user_id=$1 AND provider=$2',
      [userId, provider],
    );
    const row = rows[0];
    return row
      ? {
          id: row.id,
          userId: row.user_id,
          provider: row.provider,
          providerUserId: row.provider_user_id,
          createdAt: safeInteger(row.created_at, 'created_at'),
        }
      : undefined;
  }

  async listLinkedOAuthProviders(userId: string): Promise<OAuthProviderType[]> {
    const { rows } = await this.database.query<{ provider: OAuthProviderType }>(
      'SELECT provider FROM oauth_providers WHERE user_id=$1 ORDER BY provider ASC',
      [userId],
    );
    return rows.map((row) => row.provider);
  }

  verifyPassword(password: string, passwordHash: string): Promise<boolean> {
    return verifyPasswordAsync(password, passwordHash);
  }

  async createOAuthState(input: OAuthStateRecord): Promise<void> {
    await insertOAuthState(this.database, input);
  }

  async consumeOAuthState(state: string, now: number): Promise<OAuthStateRecord | undefined> {
    return consumeOAuthStateRecord(this.database, state, now);
  }

  async updatePasswordHash(
    userId: string,
    expectedPasswordHash: string,
    newPasswordHash: string,
  ): Promise<boolean> {
    const result = await this.database.query(
      'UPDATE users SET password_hash=$1 WHERE id=$2 AND password_hash=$3',
      [newPasswordHash, userId, expectedPasswordHash],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async createSession(userId: string): Promise<string> {
    await this.deleteExpiredSessions(Date.now());
    const token = `${randomUUID()}-${randomBytes(16).toString('hex')}`;
    await this.database.query('INSERT INTO sessions (token,user_id,expires_at) VALUES ($1,$2,$3)', [
      token,
      userId,
      createSessionExpiration(),
    ]);
    return token;
  }

  async findSession(token: string): Promise<AuthStoreSession | undefined> {
    const { rows } = await this.database.query(
      `SELECT s.token,s.user_id,s.expires_at,u.email,u.first_name,u.last_name,u.display_name,u.role,${AVATAR_VERSION}
       FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=$1`,
      [token],
    );
    const row = rows[0];
    return row
      ? {
          token: row.token,
          userId: row.user_id,
          expiresAt: safeInteger(row.expires_at, 'expires_at'),
          userEmail: row.email,
          userName: row.first_name,
          userSurname: row.last_name,
          userDisplayName: row.display_name,
          userAvatarUrl: toAvatarUrl(row.user_id, row.avatar_version),
          userRole: row.role,
        }
      : undefined;
  }

  async deleteSession(token: string): Promise<void> {
    await this.database.query('DELETE FROM sessions WHERE token=$1', [token]);
  }

  async deleteOtherSessions(userId: string, keepToken: string): Promise<void> {
    await this.database.query('DELETE FROM sessions WHERE user_id=$1 AND token<>$2', [
      userId,
      keepToken,
    ]);
  }

  async deleteExpiredSessions(now: number): Promise<void> {
    await this.database.query('DELETE FROM sessions WHERE expires_at <= $1', [now]);
  }

  async createAccessToken(input: CreateAccessTokenInput): Promise<CreateAccessTokenResult> {
    return createAccessTokenRecord(this.database, input);
  }

  async listAccessTokens(userId: string, now?: number): Promise<PersonalAccessTokenSummary[]> {
    return listAccessTokenRecords(this.database, userId, now);
  }

  async revokeAccessToken(userId: string, tokenId: string, now?: number): Promise<boolean> {
    return revokeAccessTokenRecord(this.database, userId, tokenId, now);
  }

  async findActiveAccessTokenByHash(
    tokenHash: string,
    now?: number,
  ): Promise<AuthenticatedAccessToken | undefined> {
    return findActiveAccessTokenByHashRecord(this.database, tokenHash, now);
  }

  async touchAccessTokenLastUsed(tokenId: string, now?: number): Promise<void> {
    await touchAccessTokenLastUsedRecord(this.database, tokenId, now);
  }
}

export function createPostgresAuthStore(database: PostgresDatabase): AuthStore {
  return new PostgresAuthStore(database);
}
