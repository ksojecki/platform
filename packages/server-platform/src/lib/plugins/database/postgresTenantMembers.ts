import type { PoolClient } from 'pg';
import type { TenantKind, TenantMember, TenantRole } from '@ksojecki/platform-shared';
import { safeInteger } from './postgres';
import { AVATAR_VERSION, runTransaction, toAvatarUrl } from './postgresUsers';

export type UpdateMemberRoleResult =
  | { status: 'updated'; member: TenantMember }
  | { status: 'not_found' }
  | { status: 'personal_owner_immutable' }
  | { status: 'personal_owner_forbidden' }
  | { status: 'last_owner' };

export type RemoveMemberResult =
  | { status: 'removed' }
  | { status: 'not_found' }
  | { status: 'personal_owner_immutable' }
  | { status: 'last_owner' };

interface MemberRow {
  user_id: string;
  email: string;
  display_name: string;
  avatar_version: string | null;
  role: TenantRole;
  created_at: string;
}

interface LockedTenantRow {
  id: string;
  kind: TenantKind;
  owner_user_id: string | null;
}

function toTenantMember(row: MemberRow): TenantMember {
  return {
    userId: row.user_id,
    email: row.email,
    displayName: row.display_name,
    avatarUrl: toAvatarUrl(row.user_id, row.avatar_version),
    role: row.role,
    createdAt: safeInteger(row.created_at, 'created_at') * 1000,
  };
}

export async function lockTenant(
  client: PoolClient,
  tenantId: string,
): Promise<LockedTenantRow | undefined> {
  const { rows } = await client.query<LockedTenantRow>(
    `SELECT id, kind, owner_user_id FROM tenants WHERE id = $1 FOR UPDATE`,
    [tenantId],
  );
  return rows[0];
}

async function lockMemberRole(
  client: PoolClient,
  tenantId: string,
  userId: string,
): Promise<TenantRole | undefined> {
  const { rows } = await client.query<{ role: TenantRole }>(
    `SELECT role FROM tenant_memberships WHERE tenant_id = $1 AND user_id = $2 FOR UPDATE`,
    [tenantId, userId],
  );
  return rows[0]?.role;
}

async function countOwners(client: PoolClient, tenantId: string): Promise<number> {
  const { rows } = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM tenant_memberships WHERE tenant_id = $1 AND role = 'owner'`,
    [tenantId],
  );
  return Number(rows[0]?.count ?? 0);
}

function checkPersonalRoleChange(
  tenant: LockedTenantRow,
  targetUserId: string,
  nextRole: TenantRole,
): 'personal_owner_immutable' | 'personal_owner_forbidden' | undefined {
  if (tenant.kind !== 'personal') {
    return undefined;
  }
  if (tenant.owner_user_id === targetUserId && nextRole !== 'owner') {
    return 'personal_owner_immutable';
  }
  if (tenant.owner_user_id !== targetUserId && nextRole === 'owner') {
    return 'personal_owner_forbidden';
  }
  return undefined;
}

async function fetchSingleMember(
  client: PoolClient,
  tenantId: string,
  targetUserId: string,
): Promise<TenantMember | undefined> {
  const { rows } = await client.query<MemberRow>(
    `SELECT m.user_id, u.email, u.display_name, ${AVATAR_VERSION}, m.role, m.created_at
     FROM tenant_memberships m
     JOIN users u ON u.id = m.user_id
     WHERE m.tenant_id = $1 AND m.user_id = $2`,
    [tenantId, targetUserId],
  );
  return rows[0] ? toTenantMember(rows[0]) : undefined;
}

export async function listMembersQuery(
  client: PoolClient,
  tenantId: string,
): Promise<TenantMember[]> {
  const { rows } = await client.query<MemberRow>(
    `SELECT m.user_id, u.email, u.display_name, ${AVATAR_VERSION}, m.role, m.created_at
     FROM tenant_memberships m
     JOIN users u ON u.id = m.user_id
     WHERE m.tenant_id = $1
     ORDER BY
       CASE m.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END,
       lower(u.display_name) ASC`,
    [tenantId],
  );
  return rows.map(toTenantMember);
}

async function validateRoleChange(
  client: PoolClient,
  tenant: LockedTenantRow,
  targetUserId: string,
  currentRole: TenantRole,
  nextRole: TenantRole,
): Promise<UpdateMemberRoleResult | undefined> {
  const personalBlock = checkPersonalRoleChange(tenant, targetUserId, nextRole);
  if (personalBlock) {
    return { status: personalBlock };
  }
  if (currentRole === 'owner' && nextRole !== 'owner') {
    const owners = await countOwners(client, tenant.id);
    if (owners <= 1) {
      return { status: 'last_owner' };
    }
  }
  return undefined;
}

/** Locks the tenant and the member's row, or returns undefined when either is missing. */
async function lockTenantMember(
  client: PoolClient,
  tenantId: string,
  targetUserId: string,
): Promise<{ tenant: LockedTenantRow; currentRole: TenantRole } | undefined> {
  const tenant = await lockTenant(client, tenantId);
  const currentRole = tenant ? await lockMemberRole(client, tenantId, targetUserId) : undefined;
  if (!tenant || !currentRole) {
    return undefined;
  }
  return { tenant, currentRole };
}

export async function updateMemberRoleTransaction(
  client: PoolClient,
  tenantId: string,
  targetUserId: string,
  role: TenantRole,
): Promise<UpdateMemberRoleResult> {
  return runTransaction(client, async () => {
    const locked = await lockTenantMember(client, tenantId, targetUserId);
    if (!locked) {
      return { status: 'not_found' };
    }
    const { tenant, currentRole } = locked;
    const blocked = await validateRoleChange(client, tenant, targetUserId, currentRole, role);
    if (blocked) {
      return blocked;
    }
    const now = Math.floor(Date.now() / 1000);
    await client.query(
      `UPDATE tenant_memberships SET role = $3, updated_at = $4 WHERE tenant_id = $1 AND user_id = $2`,
      [tenantId, targetUserId, role, now],
    );
    const member = await fetchSingleMember(client, tenantId, targetUserId);
    return member ? { status: 'updated', member } : { status: 'not_found' };
  });
}

async function validateMemberRemoval(
  client: PoolClient,
  tenant: LockedTenantRow,
  targetUserId: string,
  currentRole: TenantRole,
): Promise<RemoveMemberResult | undefined> {
  if (tenant.kind === 'personal' && tenant.owner_user_id === targetUserId) {
    return { status: 'personal_owner_immutable' };
  }
  if (currentRole === 'owner') {
    const owners = await countOwners(client, tenant.id);
    if (owners <= 1) {
      return { status: 'last_owner' };
    }
  }
  return undefined;
}

export async function removeMemberTransaction(
  client: PoolClient,
  tenantId: string,
  targetUserId: string,
): Promise<RemoveMemberResult> {
  return runTransaction(client, async () => {
    const locked = await lockTenantMember(client, tenantId, targetUserId);
    if (!locked) {
      return { status: 'not_found' };
    }
    const { tenant, currentRole } = locked;
    const blocked = await validateMemberRemoval(client, tenant, targetUserId, currentRole);
    if (blocked) {
      return blocked;
    }
    await client.query(`DELETE FROM tenant_memberships WHERE tenant_id = $1 AND user_id = $2`, [
      tenantId,
      targetUserId,
    ]);
    return { status: 'removed' };
  });
}
