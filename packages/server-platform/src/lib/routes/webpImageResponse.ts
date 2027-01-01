import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

function matchesEtag(request: FastifyRequest, etag: string): boolean {
  const validators = request.headers['if-none-match']?.split(',') ?? [];
  return validators.some((value) => {
    const tag = value.trim();
    return tag === '*' || tag.replace(/^W\//, '') === etag;
  });
}

/**
 * Sends a private WebP image with a content-hash ETag, answering 304 when the
 * request's If-None-Match already names it.
 */
export function sendWebpImage(request: FastifyRequest, reply: FastifyReply, image: Buffer) {
  const etag = `"${createHash('sha256').update(image).digest('base64url')}"`;
  reply
    .header('Cache-Control', 'private, no-cache')
    .header('ETag', etag)
    .header('X-Content-Type-Options', 'nosniff');
  if (matchesEtag(request, etag)) {
    return reply.status(304).send();
  }
  return reply.type('image/webp').send(image);
}
