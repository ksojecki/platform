import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import './types';
import { createPostgresOAuthServerStore } from './oauthServerStore';
import type { OAuthServerConfig } from './types';

export default fp<OAuthServerConfig>(function oauthServerPlugin(fastify: FastifyInstance, opts) {
  if (!opts?.enabled) {
    fastify.decorate('oauthServerStore', undefined);
    fastify.decorate('oauthServerPublicOrigin', undefined);
    return;
  }

  fastify.decorate(
    'oauthServerStore',
    createPostgresOAuthServerStore(fastify.databaseBackend, { maxClients: opts.maxClients }),
  );
  fastify.decorate('oauthServerPublicOrigin', opts.publicOrigin?.trim() || undefined);
});
