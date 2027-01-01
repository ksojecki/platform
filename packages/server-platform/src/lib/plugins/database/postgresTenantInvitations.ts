import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type {
  PublicInvitationInfo,
  TenantInvitationSummary,
  TenantKind,
  TenantRole,
} from '@ksojecki/platform-shared';
import {
  TENANT_INVITATION_DEFAULT_TTL_DAYS,
  TENANT_INVITATION_MAX_TTL_DAYS,
} from '@ksojecki/platform-shared';
import { safeInteger } from './postgres';
import { normalizeEmail } from './postgresUsers';

const INVITATION_TOKEN_BYTES = 32;
const DAY_SECONDS = 24 * 60 * 60;

export interface CreateInvitationInput {
  tenantId: string;
  invitedByUserId: string;
  role: TenantRole;
  email?: string;
  expiresInDays?: number;
  now?: number;
}

export type CreateInvitationResult =
  | { status: 'created'; invitation: TenantInvitationSummary; token: string }
  | { status: 'not_found' }
  | { status: 'personal_owner_forbidden' };

interface InvitationRow {
  id: string;
  tenant_id: string;
  role: TenantRole;
  email: string | null;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface LockedInvitationRow extends InvitationRow {
  tenant_name: string;
  tenant_kind: TenantKind;
  tenant_created_at: string;
  tenant_updated_at: string;
}

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function nowSeconds(now?: number): number {
  return Math.floor((now ?? Date.now()) / 1000);
}

function toInvitationSummary(row: InvitationRow): TenantInvitationSummary {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    role: row.role,
    email: row.email,
    expiresAt: safeInteger(row.expires_at, 'expires_at') * 1000,
    createdAt: safeInteger(row.created_at, 'created_at') * 1000,
  };
}

export function isInvitationAvailable(
  row: InvitationRow | undefined,
  currentSeconds: number,
): boolean {
  if (!row) {
    return false;
  }
  if (row.revoked_at !== null || row.accepted_at !== null) {
    return false;
  }
  return safeInteger(row.expires_at, 'expires_at') > currentSeconds;
}

function resolveExpirySeconds(expiresInDays: number | undefined, currentSeconds: number): number {
  const days =
    expiresInDays !== undefined &&
    Number.isInteger(expiresInDays) &&
    expiresInDays >= 1 &&
    expiresInDays <= TENANT_INVITATION_MAX_TTL_DAYS
      ? expiresInDays
      : TENANT_INVITATION_DEFAULT_TTL_DAYS;
  return currentSeconds + days * DAY_SECONDS;
}

export async function listPendingInvitationsQuery(
  client: PoolClient,
  tenantId: string,
  now?: number,
): Promise<TenantInvitationSummary[]> {
  const currentSeconds = nowSeconds(now);
  const { rows } = await client.query<InvitationRow>(
    `SELECT id, tenant_id, role, email, expires_at, accepted_at, revoked_at, created_at
     FROM tenant_invitations
     WHERE tenant_id = $1 AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at > $2
     ORDER BY created_at DESC`,
    [tenantId, currentSeconds],
  );
  return rows.map(toInvitationSummary);
}

async function insertInvitationRow(
  client: PoolClient,
  input: CreateInvitationInput,
): Promise<{ invitation: TenantInvitationSummary; token: string }> {
  const currentSeconds = nowSeconds(input.now);
  const token = randomBytes(INVITATION_TOKEN_BYTES).toString('base64url');
  const { rows } = await client.query<InvitationRow>(
    `INSERT INTO tenant_invitations (id, tenant_id, token_hash, role, email, invited_by_user_id, expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, tenant_id, role, email, expires_at, accepted_at, revoked_at, created_at`,
    [
      randomUUID(),
      input.tenantId,
      hashInvitationToken(token),
      input.role,
      input.email?.trim() ? normalizeEmail(input.email) : null,
      input.invitedByUserId,
      resolveExpirySeconds(input.expiresInDays, currentSeconds),
      currentSeconds,
    ],
  );
  const created = rows[0];
  if (!created) {
    throw new Error('Failed to create tenant invitation.');
  }
  return { invitation: toInvitationSummary(created), token };
}

export async function createInvitationQuery(
  client: PoolClient,
  input: CreateInvitationInput,
): Promise<CreateInvitationResult> {
  const { rows } = await client.query<{ kind: TenantKind }>(
    `SELECT kind FROM tenants WHERE id = $1`,
    [input.tenantId],
  );
  const tenant = rows[0];
  if (!tenant) {
    return { status: 'not_found' };
  }
  if (tenant.kind === 'personal' && input.role === 'owner') {
    return { status: 'personal_owner_forbidden' };
  }
  const created = await insertInvitationRow(client, input);
  return { status: 'created', ...created };
}

export async function revokeInvitationQuery(
  client: PoolClient,
  tenantId: string,
  invitationId: string,
  now?: number,
): Promise<boolean> {
  const currentSeconds = nowSeconds(now);
  const result = await client.query(
    `UPDATE tenant_invitations
     SET revoked_at = $3
     WHERE id = $1 AND tenant_id = $2 AND revoked_at IS NULL AND accepted_at IS NULL`,
    [invitationId, tenantId, currentSeconds],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function inspectInvitationQuery(
  client: PoolClient,
  token: string,
  now?: number,
): Promise<PublicInvitationInfo | undefined> {
  const currentSeconds = nowSeconds(now);
  const tokenHash = hashInvitationToken(token);
  const { rows } = await client.query<LockedInvitationRow>(
    `SELECT i.id, i.tenant_id, i.role, i.email, i.expires_at, i.accepted_at, i.revoked_at, i.created_at,
            t.name AS tenant_name, t.kind AS tenant_kind, t.created_at AS tenant_created_at, t.updated_at AS tenant_updated_at
     FROM tenant_invitations i
     JOIN tenants t ON t.id = i.tenant_id
     WHERE i.token_hash = $1`,
    [tokenHash],
  );
  const row = rows[0];
  if (!isInvitationAvailable(row, currentSeconds) || !row) {
    return undefined;
  }
  return {
    tenantId: row.tenant_id,
    tenantName: row.tenant_name,
    tenantKind: row.tenant_kind,
    role: row.role,
    email: row.email,
    expiresAt: safeInteger(row.expires_at, 'expires_at') * 1000,
  };
}
