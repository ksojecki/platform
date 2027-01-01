import fastifyHelmet from '@fastify/helmet';
import type { FastifyInstance } from 'fastify';
import type { ServerPlatformProjectConfig } from './contracts/bootstrap.contract';
import type { ServerPlatformPlugin } from './contracts/plugin.contract';
import { helmetContentSecurityPolicy } from './contentSecurityPolicy';
import { createPluginRegistrar } from './serverPluginRegistry';
import databasePlugin from './plugins/database';
import sessionPlugin from './plugins/session';
import oauthPlugin from './plugins/oauth';
import oauthServerPlugin from './plugins/oauth-server';
import type { OAuthServerConfig } from './plugins/oauth-server/types';
import sensiblePlugin from './plugins/sensible';
import tenantsPlugin from './plugins/tenants';
import accessTokenRoutes from './routes/access-tokens';
import changelogRoutes from './routes/changelog';
import authRoutes, { type AuthRouteOptions } from './routes/auth';
import invitationRoutes from './routes/invitations';
import oauthRoutes from './routes/oauth';
import oauthServerRoutes from './routes/oauth-server';
import profileRoutes from './routes/profile';
import rootRoute from './routes/root';
import ssrRoute from './routes/ssr';
import tenantRoutes from './routes/tenants';
import userSettingsRoutes from './routes/user-settings';
import versionRoutes from './routes/version';

export interface ServerPlatformOptions {
  logLevel?: string;
  project: ServerPlatformProjectConfig;
  plugins?: ServerPlatformPlugin[];
  authRateLimit?: AuthRouteOptions['rateLimit'];
  oauthServer?: OAuthServerConfig;
}

/** Registers all core plugins and routes on the given Fastify instance. */
export async function createServerPlatform(
  fastify: FastifyInstance,
  opts: ServerPlatformOptions | undefined,
): Promise<void> {
  assertProjectConfig(opts?.project);

  await registerCorePlugins(fastify, opts);
  registerCoreRoutes(fastify, opts);
}

async function registerCorePlugins(
  fastify: FastifyInstance,
  opts: ServerPlatformOptions,
): Promise<void> {
  await fastify.register(sensiblePlugin);
  await fastify.register(fastifyHelmet, {
    contentSecurityPolicy: helmetContentSecurityPolicy(opts.project.csp),
  });
  await fastify.register(databasePlugin, { project: opts.project });
  await fastify.register(sessionPlugin, { cookieName: opts.project.sessionCookieName });
  await fastify.register(tenantsPlugin, { enabled: opts.project.tenancy?.enabled ?? false });
  fastify.decorate('authPolicy', {
    allowRegistration: opts.project.auth?.allowRegistration ?? true,
    allowOAuthAutoProvisioning: opts.project.auth?.allowOAuthAutoProvisioning ?? true,
  });
  await fastify.register(oauthPlugin);
  const oauthServerConfig = opts.oauthServer ?? opts.project.oauthServer;
  await fastify.register(oauthServerPlugin, oauthServerConfig ?? { enabled: false });
}

function registerAuthRoutes(fastify: FastifyInstance, opts: ServerPlatformOptions): void {
  fastify.register(authRoutes, { rateLimit: opts.project.auth?.rateLimit });
  fastify.register(accessTokenRoutes);
  fastify.register(oauthRoutes, { postLoginRedirectTo: opts.project.auth?.postLoginRedirectTo });
  fastify.register(profileRoutes);
  const oauthServerConfig = opts.oauthServer ?? opts.project.oauthServer;
  if (oauthServerConfig?.enabled) {
    fastify.register(oauthServerRoutes);
  }
}

function registerCoreRoutes(fastify: FastifyInstance, opts: ServerPlatformOptions): void {
  registerAuthRoutes(fastify, opts);
  fastify.register(rootRoute);
  fastify.register(versionRoutes, {
    projectId: opts.project.projectId,
    packageJsonPath: opts.project.buildInfo?.packageJsonPath,
  });
  fastify.register(changelogRoutes, {
    projectId: opts.project.projectId,
    changelogPath: opts.project.buildInfo?.changelogPath,
  });
  fastify.register(userSettingsRoutes);
  if (opts.project.tenancy?.enabled) {
    fastify.register(tenantRoutes);
    fastify.register(invitationRoutes, { rateLimit: opts.project.auth?.rateLimit });
  }
  if (opts.project.ssr) {
    fastify.register(ssrRoute, opts.project.ssr);
  }
  if (opts.plugins && opts.plugins.length > 0) {
    fastify.register(createPluginRegistrar(opts.plugins));
  }
}

function assertProjectConfig(
  project: ServerPlatformProjectConfig | undefined,
): asserts project is ServerPlatformProjectConfig {
  if (!project) {
    throw new Error(
      'createServerPlatform requires opts.project with a database backend configuration.',
    );
  }
}
