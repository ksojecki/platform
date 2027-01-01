import { Client } from 'pg';

type ClientLike = {
  connect(): Promise<unknown>;
  end(): Promise<void>;
  query(sql: string): Promise<unknown>;
};

type ClientFactory = (options: {
  connectionString: string;
  connectionTimeoutMillis: number;
  query_timeout: number;
}) => ClientLike;

type ClientMaker = (connectionString: string) => ClientLike;

export async function ensureProjectDatabase(
  databaseUrl: string | undefined,
  createClient: ClientFactory = (options) => new Client(options),
): Promise<void> {
  if (!databaseUrl) {
    throw new Error('Set DATABASE_URL to an explicit PostgreSQL connection URL.');
  }

  const databaseName = parseDatabaseName(databaseUrl);
  const makeClient = createClientFactory(createClient);

  if (await probeExistingDatabase(makeClient, databaseUrl)) {
    return;
  }

  await createMissingDatabase(makeClient, databaseUrl, databaseName);
  await verifyDatabaseReachable(makeClient, databaseUrl);
}

function parseDatabaseName(databaseUrl: string): string {
  const target = parseDatabaseUrl(databaseUrl);
  const databaseName = decodeDatabaseName(target);
  assertValidDatabaseName(databaseName);
  return databaseName;
}

function parseDatabaseUrl(databaseUrl: string): URL {
  try {
    const target = new URL(databaseUrl);
    if (!['postgres:', 'postgresql:'].includes(target.protocol)) {
      throw new Error();
    }
    return target;
  } catch {
    throw new Error('DATABASE_URL must use the postgres:// or postgresql:// protocol.');
  }
}

function decodeDatabaseName(target: URL): string {
  try {
    return decodeURIComponent(target.pathname.slice(1));
  } catch {
    throw new Error('DATABASE_URL must contain a valid encoded database name.');
  }
}

function assertValidDatabaseName(databaseName: string): void {
  if (
    !databaseName ||
    databaseName.includes('/') ||
    databaseName.includes('\0') ||
    Buffer.byteLength(databaseName, 'utf8') > 63
  ) {
    throw new Error('DATABASE_URL must include an explicit database name.');
  }
}

function createClientFactory(createClient: ClientFactory): ClientMaker {
  return (connectionString) =>
    createClient({
      connectionString,
      connectionTimeoutMillis: 5000,
      query_timeout: 5000,
    });
}

async function probeExistingDatabase(
  makeClient: ClientMaker,
  databaseUrl: string,
): Promise<boolean> {
  try {
    await connectAndClose(makeClient(databaseUrl));
    return true;
  } catch (error) {
    if (getSqlState(error) !== '3D000') {
      throw new Error(`Could not connect to the project database (${safeCode(error)}).`, {
        cause: error,
      });
    }
    return false;
  }
}

async function createMissingDatabase(
  makeClient: ClientMaker,
  databaseUrl: string,
  databaseName: string,
): Promise<void> {
  const maintenance = new URL(databaseUrl);
  maintenance.pathname = '/postgres';
  const admin = makeClient(maintenance.toString());
  try {
    await admin.connect();
    await createDatabase(admin, databaseName);
  } catch (error) {
    if (getSqlState(error) === '3D000') {
      throw new Error('Could not open the PostgreSQL maintenance database (3D000).', {
        cause: error,
      });
    }
    throw new Error(
      `Could not create the project database; check PostgreSQL CREATEDB permission (${safeCode(error)}).`,
      { cause: error },
    );
  } finally {
    await admin.end().catch(() => undefined);
  }
}

async function createDatabase(admin: ClientLike, databaseName: string): Promise<void> {
  try {
    await admin.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
  } catch (error) {
    if (!['42P04', '23505'].includes(getSqlState(error) ?? '')) {
      throw error;
    }
  }
}

async function verifyDatabaseReachable(
  makeClient: ClientMaker,
  databaseUrl: string,
): Promise<void> {
  try {
    await connectAndClose(makeClient(databaseUrl));
  } catch (error) {
    throw new Error(
      `Could not connect to the project database after creation (${safeCode(error)}).`,
      { cause: error },
    );
  }
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

async function connectAndClose(client: ClientLike): Promise<void> {
  try {
    await client.connect();
  } finally {
    await client.end().catch(() => undefined);
  }
}

function getSqlState(error: unknown): string | undefined {
  return error instanceof Error && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined;
}

function safeCode(error: unknown): string {
  const code = getSqlState(error);
  return code && /^[A-Z0-9]{5}$/.test(code) ? code : 'connection error';
}
