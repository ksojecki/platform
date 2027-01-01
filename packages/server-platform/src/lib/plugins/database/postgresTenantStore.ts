import { randomUUID } from 'node:crypto';
import type {
  PublicInvitationInfo,
  TenantInvitationSummary,
  TenantKind,
  TenantMember,
  TenantRole,
  TenantSummary,
} from '@ksojecki/platform-shared';
import { safeInteger, type PostgresDatabase } from './postgres';
import { ensurePersonalTenant } from './postgresPersonalTenant';
import {
  acceptInvitationTransaction,
  registerFromInvitationTransaction,
  type AcceptInvitationResult,
  type RegisterFromInvitationResult,
} from './postgresTenantInvitationRedeem';
import {
  createInvitationQuery,
  inspectInvitationQuery,
  listPendingInvitationsQuery,
  revokeInvitationQuery,
  type CreateInvitationInput,
  type CreateInvitationResult,
} from './postgresTenantInvitations';
import {
  listMembersQuery,
  lockTenant,
  removeMemberTransaction,
  updateMemberRoleTransaction,
  type RemoveMemberResult,
  type UpdateMemberRoleResult,
} from './postgresTenantMembers';
import { runTransaction } from './postgresUsers';

export interface TenantMembershipRecord {
  tenantId: string;
  userId: string;
  role: TenantRole;
  tenantKind: TenantKind;
  tenantName: string;
  ownerUserId: string | null;
}

export type DeleteTenantResult = 'deleted' | 'not_found' | 'personal_forbidden';

export interface TenantStore {
  listUserTenants(userId: string): Promise<TenantSummary[]>;
  getMembership(tenantId: string, userId: string): Promise<TenantMembershipRecord | undefined>;
  usersShareTenant(userIdA: string, userIdB: string): Promise<boolean>;
  createSharedTenant(ownerUserId: string, name: string): Promise<TenantSummary>;
  updateTenantName(tenantId: string, name: string): Promise<TenantSummary | undefined>;
  deleteSharedTenant(tenantId: string): Promise<DeleteTenantResult>;
  listMembers(tenantId: string): Promise<TenantMember[]>;
  updateMemberRole(
    tenantId: string,
    targetUserId: string,
    role: TenantRole,
  ): Promise<UpdateMemberRoleResult>;
  removeMember(tenantId: string, targetUserId: string): Promise<RemoveMemberResult>;
  listPendingInvitations(tenantId: string, now?: number): Promise<TenantInvitationSummary[]>;
  createInvitation(input: CreateInvitationInput): Promise<CreateInvitationResult>;
  revokeInvitation(tenantId: string, invitationId: string, now?: number): Promise<boolean>;
  inspectInvitation(token: string, now?: number): Promise<PublicInvitationInfo | undefined>;
  acceptInvitation(
    token: string,
    userId: string,
    userEmail: string,
    now?: number,
  ): Promise<AcceptInvitationResult>;
  registerFromInvitation(
    token: string,
    input: { email: string; name: string; surname: string; password: string },
    now?: number,
  ): Promise<RegisterFromInvitationResult>;
}

interface TenantSummaryRow {
  id: string;
  kind: TenantKind;
  name: string;
  role: TenantRole;
  created_at: string;
  updated_at: string;
}

interface MembershipRow {
  tenant_id: string;
  user_id: string;
  role: TenantRole;
  tenant_kind: TenantKind;
  tenant_name: string;
  owner_user_id: string | null;
}

function toTenantSummary(row: TenantSummaryRow): TenantSummary {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    role: row.role,
    createdAt: safeInteger(row.created_at, 'created_at') * 1000,
    updatedAt: safeInteger(row.updated_at, 'updated_at') * 1000,
  };
}

class PostgresTenantStore implements TenantStore {
  constructor(private readonly database: PostgresDatabase) {}

  async listUserTenants(userId: string): Promise<TenantSummary[]> {
    return this.database.withClient(async (client) => {
      await ensurePersonalTenant(client, userId);
      const { rows } = await client.query<TenantSummaryRow>(
        `SELECT t.id, t.kind, t.name, m.role, t.created_at, t.updated_at
         FROM tenant_memberships m
         JOIN tenants t ON t.id = m.tenant_id
         WHERE m.user_id = $1
         ORDER BY (t.kind = 'personal') DESC, lower(t.name) ASC, t.created_at ASC`,
        [userId],
      );
      return rows.map(toTenantSummary);
    });
  }

  async getMembership(
    tenantId: string,
    userId: string,
  ): Promise<TenantMembershipRecord | undefined> {
    const { rows } = await this.database.query<MembershipRow>(
      `SELECT m.tenant_id, m.user_id, m.role, t.kind AS tenant_kind, t.name AS tenant_name, t.owner_user_id
       FROM tenant_memberships m
       JOIN tenants t ON t.id = m.tenant_id
       WHERE m.tenant_id = $1 AND m.user_id = $2`,
      [tenantId, userId],
    );
    const row = rows[0];
    if (!row) {
      return undefined;
    }
    return {
      tenantId: row.tenant_id,
      userId: row.user_id,
      role: row.role,
      tenantKind: row.tenant_kind,
      tenantName: row.tenant_name,
      ownerUserId: row.owner_user_id,
    };
  }

  async usersShareTenant(userIdA: string, userIdB: string): Promise<boolean> {
    if (userIdA === userIdB) {
      return true;
    }
    const { rows } = await this.database.query<{ shared: boolean }>(
      `SELECT EXISTS (
         SELECT 1
         FROM tenant_memberships a
         JOIN tenant_memberships b ON a.tenant_id = b.tenant_id
         WHERE a.user_id = $1 AND b.user_id = $2
       ) AS shared`,
      [userIdA, userIdB],
    );
    return rows[0]?.shared === true;
  }

  async createSharedTenant(ownerUserId: string, name: string): Promise<TenantSummary> {
    return this.database.withClient((client) =>
      runTransaction(client, async () => {
        const tenantId = randomUUID();
        const now = Math.floor(Date.now() / 1000);
        const { rows } = await client.query<{
          id: string;
          kind: TenantKind;
          name: string;
          created_at: string;
          updated_at: string;
        }>(
          `INSERT INTO tenants (id, kind, name, owner_user_id, created_at, updated_at)
           VALUES ($1, 'shared', $2, $3, $4, $4)
           RETURNING id, kind, name, created_at, updated_at`,
          [tenantId, name, ownerUserId, now],
        );
        await client.query(
          `INSERT INTO tenant_memberships (tenant_id, user_id, role, created_at, updated_at)
           VALUES ($1, $2, 'owner', $3, $3)`,
          [tenantId, ownerUserId, now],
        );
        const row = rows[0];
        if (!row) {
          throw new Error('Failed to create tenant.');
        }
        return toTenantSummary({ ...row, role: 'owner' });
      }),
    );
  }

  async updateTenantName(tenantId: string, name: string): Promise<TenantSummary | undefined> {
    const now = Math.floor(Date.now() / 1000);
    const { rows } = await this.database.query<{
      id: string;
      kind: TenantKind;
      name: string;
      created_at: string;
      updated_at: string;
    }>(
      `UPDATE tenants
       SET name = $2, updated_at = $3
       WHERE id = $1
       RETURNING id, kind, name, created_at, updated_at`,
      [tenantId, name, now],
    );
    const row = rows[0];
    if (!row) {
      return undefined;
    }
    return toTenantSummary({ ...row, role: 'owner' });
  }

  async deleteSharedTenant(tenantId: string): Promise<DeleteTenantResult> {
    return this.database.withClient((client) =>
      runTransaction(client, async () => {
        const tenant = await lockTenant(client, tenantId);
        if (!tenant) {
          return 'not_found';
        }
        if (tenant.kind === 'personal') {
          return 'personal_forbidden';
        }
        await client.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
        return 'deleted';
      }),
    );
  }

  async listMembers(tenantId: string): Promise<TenantMember[]> {
    return this.database.withClient((client) => listMembersQuery(client, tenantId));
  }

  async updateMemberRole(
    tenantId: string,
    targetUserId: string,
    role: TenantRole,
  ): Promise<UpdateMemberRoleResult> {
    return this.database.withClient((client) =>
      updateMemberRoleTransaction(client, tenantId, targetUserId, role),
    );
  }

  async removeMember(tenantId: string, targetUserId: string): Promise<RemoveMemberResult> {
    return this.database.withClient((client) =>
      removeMemberTransaction(client, tenantId, targetUserId),
    );
  }

  async listPendingInvitations(tenantId: string, now?: number): Promise<TenantInvitationSummary[]> {
    return this.database.withClient((client) => listPendingInvitationsQuery(client, tenantId, now));
  }

  async createInvitation(input: CreateInvitationInput): Promise<CreateInvitationResult> {
    return this.database.withClient((client) => createInvitationQuery(client, input));
  }

  async revokeInvitation(tenantId: string, invitationId: string, now?: number): Promise<boolean> {
    return this.database.withClient((client) =>
      revokeInvitationQuery(client, tenantId, invitationId, now),
    );
  }

  async inspectInvitation(token: string, now?: number): Promise<PublicInvitationInfo | undefined> {
    return this.database.withClient((client) => inspectInvitationQuery(client, token, now));
  }

  async acceptInvitation(
    token: string,
    userId: string,
    userEmail: string,
    now?: number,
  ): Promise<AcceptInvitationResult> {
    return this.database.withClient((client) =>
      acceptInvitationTransaction(client, token, userId, userEmail, now),
    );
  }

  async registerFromInvitation(
    token: string,
    input: { email: string; name: string; surname: string; password: string },
    now?: number,
  ): Promise<RegisterFromInvitationResult> {
    return this.database.withClient((client) =>
      registerFromInvitationTransaction(client, token, input, now),
    );
  }
}

export function createPostgresTenantStore(database: PostgresDatabase): TenantStore {
  return new PostgresTenantStore(database);
}
