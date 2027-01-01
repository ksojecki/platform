import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { hashPasswordAsync } from './password';
import { ensurePersonalTenant } from './postgresPersonalTenant';
import { FIRST_USER_ADVISORY_LOCK_ID } from './postgresUsers';
import { quoteIdentifier, resolveSchema, type PostgresMigration } from './migrations-state';
import { assertPostgresSchema, POSTGRES_MIGRATION_CONNECTION_TIMEOUT_MS } from './migrations';
import { platformPostgresMigrations } from './platformPostgresMigrations';

export type PostgresAdminProvisionResult = 'created' | 'unchanged';

function createAdminClient(url: string): Client {
  const client = new Client({
    connectionString: url,
    connectionTimeoutMillis: POSTGRES_MIGRATION_CONNECTION_TIMEOUT_MS,
    query_timeout: POSTGRES_MIGRATION_CONNECTION_TIMEOUT_MS,
    statement_timeout: POSTGRES_MIGRATION_CONNECTION_TIMEOUT_MS,
  });
  client.on('error', () => undefined);
  return client;
}

function isProvisioningRefusal(error: unknown): boolean {
  return (
    error instanceof Error &&
    ['Administrator provisioning refused.', 'Initial administrator password is required.'].includes(
      error.message,
    )
  );
}

function rethrowProvisioningError(error: unknown): never {
  if (isProvisioningRefusal(error)) {
    throw error;
  }
  throw new Error('Administrator provisioning failed.', { cause: error });
}

async function findExistingAdministratorId(
  client: Client,
  normalizedEmail: string,
): Promise<string | undefined> {
  const matches = await client.query<{ id: string; role: string }>(
    'SELECT id, role FROM users WHERE lower(email) = lower($1) FOR UPDATE',
    [normalizedEmail],
  );
  if (matches.rowCount && matches.rowCount > 1) {
    throw new Error('Administrator provisioning refused.');
  }
  const existing = matches.rows[0];
  if (existing && existing.role !== 'admin') {
    throw new Error('Administrator provisioning refused.');
  }
  return existing?.id;
}

async function assertNoOtherAdministrator(client: Client): Promise<void> {
  const otherAdmin = await client.query('SELECT 1 FROM users WHERE role = $1 LIMIT 1', ['admin']);
  if (otherAdmin.rowCount) {
    throw new Error('Administrator provisioning refused.');
  }
}

async function insertAdministrator(
  client: Client,
  normalizedEmail: string,
  password: string,
): Promise<string> {
  const id = randomUUID();
  await client.query(
    'INSERT INTO users (id,email,password_hash,first_name,last_name,display_name,role) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [
      id,
      normalizedEmail,
      await hashPasswordAsync(password),
      'Administrator',
      '',
      'Administrator',
      'admin',
    ],
  );
  return id;
}

async function createAdministratorIfMissing(
  client: Client,
  normalizedEmail: string,
  password: string | undefined,
): Promise<PostgresAdminProvisionResult> {
  await assertNoOtherAdministrator(client);
  if (password === undefined) {
    throw new Error('Initial administrator password is required.');
  }
  const createdId = await insertAdministrator(client, normalizedEmail, password);
  await ensurePersonalTenant(client, createdId);
  return 'created';
}

async function ensureAdministrator(
  client: Client,
  targetSchema: string,
  normalizedEmail: string,
  password: string | undefined,
  migrations: readonly PostgresMigration[],
): Promise<PostgresAdminProvisionResult> {
  await client.query(`SET LOCAL search_path TO ${quoteIdentifier(targetSchema)}`);
  await assertPostgresSchema(client, migrations, {
    schema: targetSchema,
    scopes: ['platform'],
  });
  await client.query('SELECT pg_advisory_xact_lock($1)', [FIRST_USER_ADVISORY_LOCK_ID]);
  const existingId = await findExistingAdministratorId(client, normalizedEmail);
  if (existingId !== undefined) {
    await ensurePersonalTenant(client, existingId);
    return 'unchanged';
  }
  return createAdministratorIfMissing(client, normalizedEmail, password);
}

async function runProvisionTransaction(
  client: Client,
  targetSchema: string,
  normalizedEmail: string,
  password: string | undefined,
  migrations: readonly PostgresMigration[],
): Promise<PostgresAdminProvisionResult> {
  await client.query('BEGIN');
  try {
    const result = await ensureAdministrator(
      client,
      targetSchema,
      normalizedEmail,
      password,
      migrations,
    );
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

export async function provisionPostgresAdministrator(
  url: string,
  email: string,
  password: string | undefined,
  schema = 'public',
  migrations: readonly PostgresMigration[] = platformPostgresMigrations,
): Promise<PostgresAdminProvisionResult> {
  const normalizedEmail = validateAdministratorEmail(email);
  if (password !== undefined) {
    validateAdministratorPassword(password);
  }
  const targetSchema = resolveSchema(schema);
  let client: Client | undefined;
  try {
    client = createAdminClient(url);
    await client.connect();
    return await runProvisionTransaction(
      client,
      targetSchema,
      normalizedEmail,
      password,
      migrations,
    );
  } catch (error) {
    return rethrowProvisioningError(error);
  } finally {
    await client?.end().catch(() => undefined);
  }
}

export function validateAdministratorEmail(
  raw: string | undefined,
  errorMessage = 'Administrator email must be a valid non-local address.',
): string {
  const email = raw?.trim().toLowerCase();
  if (
    !email ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    /@(localhost|local|test)$/.test(email)
  ) {
    throw new Error(errorMessage);
  }
  return email;
}

export function validateAdministratorPassword(password: string): void {
  if (password.length < 12 || !password.trim()) {
    throw new Error('Administrator password must contain at least 12 characters.');
  }
}
