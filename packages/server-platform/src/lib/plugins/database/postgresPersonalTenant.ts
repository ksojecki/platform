import { randomUUID } from 'node:crypto';
import type { ClientBase } from 'pg';

export const DEFAULT_PERSONAL_TENANT_NAME = 'Personal';

export async function hasTenantsSchema(client: ClientBase): Promise<boolean> {
  const { rows } = await client.query<{ exists: boolean }>(
    `SELECT to_regclass('tenants') IS NOT NULL AS exists`,
  );
  return rows[0]?.exists === true;
}

/**
 * Ensures the given user owns a single personal tenant and holds an owner membership on it.
 * Returns the personal tenant id, or undefined if the tenants table does not exist yet.
 */
export async function ensurePersonalTenant(
  client: ClientBase,
  userId: string,
): Promise<string | undefined> {
  if (!(await hasTenantsSchema(client))) {
    return undefined;
  }

  const existing = await client.query<{ id: string }>(
    `SELECT id FROM tenants WHERE kind = 'personal' AND owner_user_id = $1`,
    [userId],
  );
  let tenantId = existing.rows[0]?.id;

  if (tenantId === undefined) {
    const candidateId = randomUUID();
    await client.query(
      `INSERT INTO tenants (id, kind, name, owner_user_id)
       VALUES ($1, 'personal', $2, $3)
       ON CONFLICT (owner_user_id) WHERE kind = 'personal' DO NOTHING`,
      [candidateId, DEFAULT_PERSONAL_TENANT_NAME, userId],
    );
    const resolved = await client.query<{ id: string }>(
      `SELECT id FROM tenants WHERE kind = 'personal' AND owner_user_id = $1`,
      [userId],
    );
    tenantId = resolved.rows[0]?.id ?? candidateId;
  }

  await client.query(
    `INSERT INTO tenant_memberships (tenant_id, user_id, role)
     VALUES ($1, $2, 'owner')
     ON CONFLICT (tenant_id, user_id) DO NOTHING`,
    [tenantId, userId],
  );

  return tenantId;
}
