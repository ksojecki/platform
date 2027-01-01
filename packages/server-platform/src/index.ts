export { createServerPlatform } from './lib/createServerPlatform';
export type { ServerPlatformOptions } from './lib/createServerPlatform';
export { startProjectServer, startServer } from './lib/startProjectServer';
export type { StartProjectServerOptions, StartServerOptions } from './lib/startProjectServer';
export { logAndSendError } from './lib/errorHandler';
export { helmetContentSecurityPolicy } from './lib/contentSecurityPolicy';
export type {
  ServerPlatformProjectConfig,
  ServerPlatformDatabaseConfig,
  ServerPlatformResolvedDatabaseConfig,
} from './lib/contracts/bootstrap.contract';
export { resolveDatabaseConfig } from './lib/contracts/bootstrap.contract';
export { defaultSsrPaths } from './lib/contracts/defaultSsrPaths';
export { PostgresDatabase } from './lib/plugins/database/postgres';
export {
  applyPostgresMigrations,
  assertPostgresSchema,
  getPostgresMigrationStatus,
  POSTGRES_MIGRATION_CONNECTION_TIMEOUT_MS,
  POSTGRES_MIGRATION_LOCK_TIMEOUT_MS,
  POSTGRES_MIGRATION_STATEMENT_TIMEOUT_MS,
} from './lib/plugins/database/migrations';
export { platformPostgresMigrations } from './lib/plugins/database/platformPostgresMigrations';
export { ensurePersonalTenant } from './lib/plugins/database/postgresPersonalTenant';
export type {
  TenantMembershipRecord,
  TenantStore,
} from './lib/plugins/database/postgresTenantStore';
export { createScopedPostgresTestDatabase } from './lib/plugins/database/scopedPostgresTestDatabase';
export { provisionPostgresAdministrator } from './lib/plugins/database/postgresAdmin';
export {
  validateAdministratorEmail,
  validateAdministratorPassword,
} from './lib/plugins/database/postgresAdmin';
export type { PostgresAdminProvisionResult } from './lib/plugins/database/postgresAdmin';
export {
  bootstrapDatabaseCommand,
  bootstrapPostgresDatabaseCommand,
  findSafeDatabaseErrorCode,
  formatDatabaseCommandError,
  parseDatabaseCommand,
  readAdministratorPassword,
  requireDatabaseEnvironment,
  runPostgresDatabaseCommand,
} from './lib/plugins/database/database-cli';
export type {
  DatabaseCommandErrorOptions,
  PostgresDatabaseCommandConfig,
  PostgresDatabaseCommandOwnerConfig,
} from './lib/plugins/database/database-cli';
export type {
  PostgresMigration,
  PostgresMigrationOptions,
  PostgresMigrationQuery,
  PostgresMigrationStatus,
} from './lib/plugins/database/migrations-state';
export type { ServerPlatformSsrOptions, ServerPlatformSsrProductionPaths } from './lib/routes/ssr';
export type {
  ServerPlatformPlugin,
  ServerPlatformPluginMeta,
  ServerPlatformPluginContext,
  ServerPlatformMigration,
  ServerPlatformAuthStore,
  ServerPlatformAuthStoreUser,
  ServerPlatformDatabase,
  ServerPlatformPostgresDatabase,
  ApiErrorResponse,
  JsonValue,
  JsonPrimitive,
} from './lib/contracts/plugin.contract';
export type { ServerPlatformCapability } from './lib/contracts/capability.contract';
export { SESSION_COOKIE_NAME } from './lib/plugins/session/types';
export { generateOpaqueToken, hashOpaqueToken } from './lib/opaqueToken';
export { sendWebpImage } from './lib/routes/webpImageResponse';
export { default as tenantsPlugin } from './lib/plugins/tenants';
export {
  OAUTH_ACCESS_TOKEN_PREFIX,
  type OAuthClientRecord,
  type OAuthServerConfig,
  type OAuthServerStore,
} from './lib/plugins/oauth-server/types';
export {
  defineMcpTool,
  McpToolError,
  registerMcpEndpoint,
  type McpToolCallResult,
  type McpToolContent,
  type McpToolDefinition,
  type McpToolHandlerContext,
  type RegisterMcpEndpointOptions,
  type TypedMcpToolDefinition,
} from './lib/mcp/registerMcpEndpoint';
export { z } from 'zod';
export { createRootLogger, shutdownLogger } from './lib/logger';
