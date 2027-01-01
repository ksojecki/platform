import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';

export interface ServerPlatformPostgresDatabase {
  backend: 'postgres';
  query: <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ) => Promise<QueryResult<T>>;
  probe: () => Promise<void>;
  withClient: <T>(fn: (client: PoolClient) => Promise<T>) => Promise<T>;
}

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | { [key: string]: JsonValue } | JsonValue[];

export interface ServerPlatformAuthStoreUser {
  id: string;
  email: string;
  role: string;
  displayName: string;
}

export interface ServerPlatformAuthStore {
  findUserById(id: string): Promise<ServerPlatformAuthStoreUser | undefined>;
}

export type ServerPlatformDatabase = ServerPlatformPostgresDatabase;

export interface ServerPlatformPluginMeta {
  id: string;
  version: string;
  description?: string;
  dependsOn?: string[];
  capabilities?: string[];
}

export interface ServerPlatformPluginContext {
  fastify: FastifyInstance;
  services: {
    authStore: ServerPlatformAuthStore;
    database: ServerPlatformDatabase;
    logger: FastifyBaseLogger;
  };
}

export interface ServerPlatformMigration {
  id: string;
  up: (ctx: ServerPlatformPluginContext) => Promise<void> | void;
}

export interface ServerPlatformPlugin {
  meta: ServerPlatformPluginMeta;
  migrations?: ServerPlatformMigration[];
  register: (ctx: ServerPlatformPluginContext) => Promise<void> | void;
}

export interface ApiErrorResponse {
  message: string;
  code?: string;
  details?: Record<string, JsonValue>;
}
