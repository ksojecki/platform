import type { PoolClient } from 'pg';
import type { TenantSummary } from '@ksojecki/platform-shared';
import { safeInteger } from './postgres';
import {
  hashInvitationToken,
  isInvitationAvailable,
  nowSeconds,
  type LockedInvitationRow,
} from './postgresTenantInvitations';
import {
  FIRST_USER_ADVISORY_LOCK_ID,
  insertUser,
  normalizeEmail,
  runTransaction,
} from './postgresUsers';
import type { AuthStoreUser } from './types';

export type AcceptInvitationResult =
  | { status: 'accepted'; tenant: TenantSummary }
  | { status: 'unavailable' }
  | { status: 'email_mismatch' }
  | { status: 'already_member' };

export type RegisterFromInvitationResult =
  | { status: 'registered'; user: AuthStoreUser; tenant: TenantSummary }
  | { status: 'unavailable' }
  | { status: 'email_mismatch' }
  | { status: 'email_exists' };

function toTenantSummaryFromInvite(row: LockedInvitationRow): TenantSummary {
  return {
    id: row.tenant_id,
    kind: row.tenant_kind,
    name: row.tenant_name,
    role: row.role,
    createdAt: safeInteger(row.tenant_created_at, 'created_at') * 1000,
    updatedAt: safeInteger(row.tenant_updated_at, 'updated_at') * 1000,
  };
}

async function lockInvitationByToken(
  client: PoolClient,
  token: string,
): Promise<LockedInvitationRow | undefined> {
  const tokenHash = hashInvitationToken(token);
  const { rows } = await client.query<LockedInvitationRow>(
    `SELECT i.id, i.tenant_id, i.role, i.email, i.expires_at, i.accepted_at, i.revoked_at, i.created_at,
            t.name AS tenant_name, t.kind AS tenant_kind, t.created_at AS tenant_created_at, t.updated_at AS tenant_updated_at
     FROM tenant_invitations i
     JOIN tenants t ON t.id = i.tenant_id
     WHERE i.token_hash = $1
     FOR UPDATE OF i`,
    [tokenHash],
  );
  return rows[0];
}

async function markInvitationAccepted(
  client: PoolClient,
  invite: LockedInvitationRow,
  userId: string,
  currentSeconds: number,
): Promise<void> {
  await client.query(
    `INSERT INTO tenant_memberships (tenant_id, user_id, role, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $4)`,
    [invite.tenant_id, userId, invite.role, currentSeconds],
  );
  await client.query(
    `UPDATE tenant_invitations SET accepted_at = $2, accepted_by_user_id = $3 WHERE id = $1`,
    [invite.id, currentSeconds, userId],
  );
}

export async function acceptInvitationTransaction(
  client: PoolClient,
  token: string,
  userId: string,
  userEmail: string,
  now?: number,
): Promise<AcceptInvitationResult> {
  const currentSeconds = nowSeconds(now);
  return runTransaction(client, async () => {
    const invite = await lockInvitationByToken(client, token);
    if (!invite || !isInvitationAvailable(invite, currentSeconds)) {
      return { status: 'unavailable' };
    }
    if (invite.email !== null && normalizeEmail(userEmail) !== invite.email) {
      return { status: 'email_mismatch' };
    }
    const existingMember = await client.query(
      `SELECT 1 FROM tenant_memberships WHERE tenant_id = $1 AND user_id = $2`,
      [invite.tenant_id, userId],
    );
    if (existingMember.rowCount) {
      return { status: 'already_member' };
    }
    await markInvitationAccepted(client, invite, userId, currentSeconds);
    return { status: 'accepted', tenant: toTenantSummaryFromInvite(invite) };
  });
}

export async function registerFromInvitationTransaction(
  client: PoolClient,
  token: string,
  input: { email: string; name: string; surname: string; password: string },
  now?: number,
): Promise<RegisterFromInvitationResult> {
  const currentSeconds = nowSeconds(now);
  const normalizedEmail = normalizeEmail(input.email);

  return runTransaction(client, async () => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [FIRST_USER_ADVISORY_LOCK_ID]);
    const invite = await lockInvitationByToken(client, token);
    if (!invite || !isInvitationAvailable(invite, currentSeconds)) {
      return { status: 'unavailable' };
    }
    if (invite.email !== null && normalizedEmail !== invite.email) {
      return { status: 'email_mismatch' };
    }
    const existing = await client.query(`SELECT 1 FROM users WHERE email = $1`, [normalizedEmail]);
    if (existing.rowCount) {
      return { status: 'email_exists' };
    }
    const user = await insertUser(
      client,
      normalizedEmail,
      input.name,
      input.surname,
      input.password,
    );
    await markInvitationAccepted(client, invite, user.id, currentSeconds);
    return { status: 'registered', user, tenant: toTenantSummaryFromInvite(invite) };
  });
}
