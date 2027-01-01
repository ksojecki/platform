import { Pool, type PoolClient, type QueryResultRow } from 'pg';

export const POSTGRES_POOL_MAX = 5;
export const POSTGRES_CONNECTION_TIMEOUT_MS = 2_000;
export const POSTGRES_QUERY_TIMEOUT_MS = 2_000;

export class PostgresDatabase {
  readonly backend = 'postgres' as const;
  readonly pool: Pool;
  private closed = false;
  private closePromise: Promise<void> | undefined;
  private readonly onQueryFailure: ((context: { query: string; error: Error }) => void) | undefined;

  constructor(
    url: string,
    max = POSTGRES_POOL_MAX,
    onIdleError?: (code?: string) => void,
    onQueryFailure?: (context: { query: string; error: Error }) => void,
  ) {
    this.onQueryFailure = onQueryFailure;
    if (!Number.isInteger(max) || max < 1 || max > POSTGRES_POOL_MAX) {
      throw new Error(`PostgreSQL pool size must be between 1 and ${POSTGRES_POOL_MAX}.`);
    }
    this.pool = new Pool({
      connectionString: url,
      max,
      connectionTimeoutMillis: POSTGRES_CONNECTION_TIMEOUT_MS,
      idleTimeoutMillis: 10_000,
      statement_timeout: POSTGRES_QUERY_TIMEOUT_MS,
      query_timeout: POSTGRES_QUERY_TIMEOUT_MS,
    });
    this.pool.on('error', (error: NodeJS.ErrnoException) => {
      onIdleError?.(error.code);
    });
  }

  async query<T extends QueryResultRow = QueryResultRow>(text: string, values: unknown[] = []) {
    try {
      return await this.withClient((client) => client.query<T>(text, values));
    } catch (error) {
      this.onQueryFailure?.({
        query: text,
        error: error instanceof Error ? error : new Error(String(error)),
      });
      throw error;
    }
  }

  async withClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    if (this.closed) {
      throw new Error('PostgreSQL database is closed.');
    }
    let client: PoolClient | undefined;
    let discard = false;
    const markDiscard = () => {
      discard = true;
    };
    try {
      client = await this.pool.connect();
      return await this.runWithDeadline(client, fn, markDiscard);
    } finally {
      if (client) {
        client.release(discard);
      }
    }
  }

  private async runWithDeadline<T>(
    client: PoolClient,
    fn: (client: PoolClient) => Promise<T>,
    markDiscard: () => void,
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        markDiscard();
        reject(new Error('PostgreSQL operation timed out.'));
      }, POSTGRES_QUERY_TIMEOUT_MS + 500);
    });
    try {
      return await Promise.race([fn(client), deadline]);
    } catch (error) {
      markDiscard();
      throw error;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  async probe(): Promise<void> {
    await this.query('SELECT 1');
  }

  async close(): Promise<void> {
    if (this.closePromise) {
      return this.closePromise;
    }
    this.closed = true;
    this.closePromise = this.pool.end();
    await this.closePromise;
  }
}

export function safeInteger(value: unknown, field: string): number {
  if (
    typeof value !== 'number' &&
    typeof value !== 'bigint' &&
    !(typeof value === 'string' && /^\d+$/.test(value))
  ) {
    throw new Error(`Invalid PostgreSQL ${field} value.`);
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) {
    throw new Error(`Invalid PostgreSQL ${field} value.`);
  }
  return number;
}
