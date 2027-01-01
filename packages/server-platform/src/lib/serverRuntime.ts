import type { FastifyInstance } from 'fastify';
import { existsSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import type { ServerPlatformProjectConfig } from './contracts/bootstrap.contract';
import { resolveSessionCookieSecret } from './plugins/session/secret';
import { probeDatabase } from './plugins/database/readiness';

export function resolveServerRuntime(env: NodeJS.ProcessEnv = process.env, fallbackPort = 3000) {
  const isProduction = env.NODE_ENV === 'production';
  const port = parsePort(env.PORT) ?? fallbackPort;

  return {
    host: env.HOST ?? (isProduction ? '0.0.0.0' : 'localhost'),
    port,
    https: isProduction ? undefined : getLocalHttpsOptions(env),
    trustProxy: parseTrustedProxyRanges(env.TRUST_PROXY),
  };
}

export function parseTrustedProxyRanges(value: string | undefined): false | string[] {
  if (!value?.trim()) {
    return false;
  }
  const ranges = value
    .split(',')
    .map((range) => range.trim())
    .filter(Boolean);
  if (ranges.length === 0 || ranges.some((range) => !isIpRange(range))) {
    throw new Error('TRUST_PROXY must be a comma-separated list of IP addresses or CIDR ranges.');
  }
  return ranges;
}

function isIpRange(range: string): boolean {
  const [address, prefix, ...extra] = range.split('/');
  const addressType = isIP(address);
  if (extra.length > 0 || addressType === 0) {
    return false;
  }
  if (prefix === undefined) {
    return true;
  }
  if (!/^\d+$/.test(prefix)) {
    return false;
  }
  const maskBits = Number(prefix);
  return maskBits >= 0 && maskBits <= (addressType === 4 ? 32 : 128);
}

export function registerReadinessRoute(server: FastifyInstance): void {
  server.get('/health-check', async (_request, reply) => {
    const startedAt = Date.now();
    try {
      await probeDatabase(server.databaseBackend);
      if (Date.now() - startedAt > 1_000) {
        return reply.code(503).send({ status: 'unavailable' });
      }
      return reply.code(200).send({ status: 'ready' });
    } catch (error) {
      server.log.warn({ err: error }, 'Health check failed');
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
}

function assertProductionOAuthRedirectBase(): void {
  const redirectBase = process.env.OAUTH_REDIRECT_BASE_URL?.trim();
  if (!redirectBase) {
    throw new Error('Production requires OAUTH_REDIRECT_BASE_URL to be a public HTTPS origin.');
  }
  let origin: URL;
  try {
    origin = new URL(redirectBase);
  } catch {
    throw new Error('Production OAUTH_REDIRECT_BASE_URL must be a valid HTTPS origin.');
  }
  if (
    origin.protocol !== 'https:' ||
    origin.origin !== redirectBase.replace(/\/$/, '') ||
    ['localhost', '127.0.0.1', '::1', '[::1]'].includes(origin.hostname)
  ) {
    throw new Error('Production OAUTH_REDIRECT_BASE_URL must be a canonical public HTTPS origin.');
  }
}

export function validateProductionConfig(project: ServerPlatformProjectConfig): void {
  if (process.env.NODE_ENV !== 'production') {
    return;
  }

  resolveSessionCookieSecret();
  if (project.database.seedInitialUser) {
    throw new Error('Production cannot seed or reset the initial user during server startup.');
  }

  project.validateProductionConfig?.();
  assertProductionOAuthRedirectBase();
}

function parsePort(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }
  return port;
}

function getLocalHttpsOptions(env: NodeJS.ProcessEnv) {
  const httpsKeyPath = env.HTTPS_KEY_PATH ?? '.cert/localhost-key.pem';
  const httpsCertPath = env.HTTPS_CERT_PATH ?? '.cert/localhost-cert.pem';
  if (!existsSync(httpsKeyPath) || !existsSync(httpsCertPath)) {
    throw new Error(
      `Missing TLS files: ${httpsKeyPath} and ${httpsCertPath}. Run npm install for local development or provide certificate paths via HTTPS_KEY_PATH and HTTPS_CERT_PATH.`,
    );
  }
  return { key: readFileSync(httpsKeyPath), cert: readFileSync(httpsCertPath) };
}
