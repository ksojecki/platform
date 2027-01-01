import { randomBytes, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { OAuthProviderType, UserRole } from '@ksojecki/platform-shared';
import { hashPasswordAsync } from './password';
import { ensurePersonalTenant } from './postgresPersonalTenant';
import type { AuthStoreUser } from './types';

const OAUTH_USER_PASSWORD_BYTES = 32;
export const FIRST_USER_ADVISORY_LOCK_ID = 76103821;
export const AVATAR_VERSION = `(
  SELECT updated_at FROM user_avatars WHERE user_id = u.id AND image IS NOT NULL
) AS avatar_version`;
export const USER_FIELDS = `u.id, u.email, u.first_name, u.last_name, u.display_name, u.role, u.password_hash, ${AVATAR_VERSION}`;
export type UserRow = {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  display_name: string;
  avatar_version: string | null;
  role: UserRole;
  password_hash: string;
};

/** Emails are compared case-insensitively; the users table stores them lowercased and trimmed. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function toAvatarUrl(userId: string, version: string | null): string | null {
  return version === null ? null : `/api/users/${encodeURIComponent(userId)}/avatar?v=${version}`;
}

export function toUser(row: UserRow): AuthStoreUser {
  return {
    id: row.id,
    email: row.email,
    name: row.first_name,
    surname: row.last_name,
    displayName: row.display_name,
    avatarUrl: toAvatarUrl(row.id, row.avatar_version),
    role: row.role,
    passwordHash: row.password_hash,
  };
}

export async function runTransaction<T>(client: PoolClient, run: () => Promise<T>): Promise<T> {
  await client.query('BEGIN');
  try {
    const result = await run();
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

export async function insertUser(
  client: PoolClient,
  email: string,
  name: string,
  surname: string,
  password: string | null,
): Promise<AuthStoreUser> {
  const count = await client.query<{ has_user: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM users) AS has_user',
  );
  const role: UserRole = count.rows[0]?.has_user ? 'user' : 'admin';
  const id = randomUUID();
  const displayName = [name, surname].filter(Boolean).join(' ') || email;
  const passwordHash = await hashPasswordAsync(
    password || randomBytes(OAUTH_USER_PASSWORD_BYTES).toString('hex'),
  );
  await client.query(
    'INSERT INTO users (id,email,password_hash,first_name,last_name,display_name,role) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [id, email, passwordHash, name, surname, displayName, role],
  );
  await ensurePersonalTenant(client, id);
  return { id, email, name, surname, displayName, role, passwordHash, avatarUrl: null };
}

export async function findLinkedUser(
  client: PoolClient,
  provider: OAuthProviderType,
  providerUserId: string,
): Promise<UserRow | undefined> {
  const linked = await client.query<UserRow>(
    `SELECT ${USER_FIELDS} FROM users u JOIN oauth_providers o ON u.id=o.user_id WHERE o.provider=$1 AND o.provider_user_id=$2`,
    [provider, providerUserId],
  );
  return linked.rows[0];
}

export async function resolveOrCreateUser(
  client: PoolClient,
  email: string,
  name: string,
  surname: string,
  emailVerified: boolean,
): Promise<AuthStoreUser> {
  const existing = await client.query<UserRow>(
    `SELECT ${USER_FIELDS} FROM users u WHERE u.email=$1`,
    [email],
  );
  const row = existing.rows[0];
  if (row === undefined) {
    // An unverified address could belong to someone else; a later verified login with it would
    // link to this row and leave the creator's provider link in place.
    if (!emailVerified) {
      throw new Error('OAuth email must be verified to create an account.');
    }
    return insertUser(client, email, name, surname, null);
  }
  // Only a provider-verified email may claim an existing account; otherwise anyone could
  // register an unverified address and take over the account that owns it.
  if (!emailVerified) {
    throw new Error('OAuth email must be verified to link an existing account.');
  }
  return toUser(row);
}

export async function linkProviderRecord(
  client: PoolClient,
  userId: string,
  provider: OAuthProviderType,
  providerUserId: string,
): Promise<void> {
  await client.query(
    'INSERT INTO oauth_providers (id,user_id,provider,provider_user_id) VALUES ($1,$2,$3,$4)',
    [randomUUID(), userId, provider, providerUserId],
  );
}
