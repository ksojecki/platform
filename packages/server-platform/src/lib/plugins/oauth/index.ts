import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { createOAuthConfigs } from './providers';
import { createOAuthService } from './service';

/**
 * Register OAuth plugin with Fastify.
 */
export default fp(function oauthPlugin(fastify: FastifyInstance) {
  const configs = createOAuthConfigs();
  const oauthService = createOAuthService(configs);

  fastify.decorate('oauth', oauthService);
  fastify.decorate('oauthConfiguredProviders', [...configs.keys()]);
});
