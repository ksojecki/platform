import type { OAuthServerConfig } from '../plugins/oauth-server/types';
import type { ServerPlatformSsrOptions } from '../routes/ssr';

export interface ServerPlatformProjectConfig {
  projectId: string;
  auth?: {
    allowRegistration?: boolean;
    allowOAuthAutoProvisioning?: boolean;
    postLoginRedirectTo?: string;
    /** Overrides the per-IP login, register, and password attempt limit. */
    rateLimit?: { max: number; timeWindow: number };
  };
  tenancy?: {
    enabled: boolean;
  };
  oauthServer?: OAuthServerConfig;
  /** Session cookie name. Defaults to the platform name; changing it signs out existing users. */
  sessionCookieName?: string;
  database: ServerPlatformDatabaseConfig;
  ssr?: ServerPlatformSsrOptions;
  csp?: {
    scriptSrc?: readonly string[];
    connectSrc?: readonly string[];
  };
  buildInfo?: {
    packageJsonPath?: string;
    changelogPath?: string;
  };
  /** Optional app-specific production validation executed during server startup. */
  validateProductionConfig?: () => void;
}

export interface ServerPlatformDatabaseConfig {
  backend: 'postgres';
  connectionString?: string;
  seedInitialUser: boolean;
}

export interface ServerPlatformResolvedDatabaseConfig {
  backend: 'postgres';
  url: string;
  seedInitialUser: boolean;
}

function assertPostgresBackend(env: NodeJS.ProcessEnv): void {
  const selectedBackend = env.DATABASE_BACKEND;
  if (selectedBackend && selectedBackend !== 'postgres') {
    throw new Error('DATABASE_BACKEND must be postgres.');
  }
}

function assertValidPostgresUrl(url: string): void {
  try {
    const parsed = new URL(url);
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
      throw new Error();
    }
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.');
  }
}

function resolveDatabaseUrl(config: ServerPlatformDatabaseConfig, env: NodeJS.ProcessEnv): string {
  const url = (env.DATABASE_URL ?? config.connectionString)?.trim();
  if (!url) {
    throw new Error('DATABASE_URL is required.');
  }
  assertValidPostgresUrl(url);
  return url;
}

export function resolveDatabaseConfig(
  config: ServerPlatformDatabaseConfig,
  env: NodeJS.ProcessEnv = process.env,
): ServerPlatformResolvedDatabaseConfig {
  if (config.backend !== 'postgres') {
    throw new Error('Project database backend must be postgres.');
  }
  assertPostgresBackend(env);
  const url = resolveDatabaseUrl(config, env);
  return { backend: 'postgres', url, seedInitialUser: config.seedInitialUser };
}
