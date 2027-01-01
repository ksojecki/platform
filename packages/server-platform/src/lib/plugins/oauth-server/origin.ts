import type { FastifyRequest } from 'fastify';

function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, '');
}

/** Resolves the public origin from explicit config, `PUBLIC_ORIGIN`, or the incoming request. */
export function resolvePublicOrigin(
  request: FastifyRequest,
  configuredOrigin?: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const explicit = configuredOrigin?.trim() || env.PUBLIC_ORIGIN?.trim();
  if (explicit) {
    return stripTrailingSlashes(explicit);
  }
  const host = request.headers.host ?? 'localhost';
  return `${request.protocol}://${host}`;
}
