import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { sendWebpImage } from './webpImageResponse';

const image = Buffer.from('synthetic-webp-bytes');
const servers: ReturnType<typeof Fastify>[] = [];

function createServer() {
  const server = Fastify();
  server.get('/image', (request, reply) => sendWebpImage(request, reply, image));
  servers.push(server);
  return server;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

describe('sendWebpImage', () => {
  it('sends the image with private caching headers and an ETag', async () => {
    const response = await createServer().inject({ method: 'GET', url: '/image' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('image/webp');
    expect(response.headers['cache-control']).toBe('private, no-cache');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers.etag).toMatch(/^"[\w-]+"$/);
    expect(response.rawPayload.equals(image)).toBe(true);
  });

  it('answers 304 for a matching, weak or wildcard If-None-Match', async () => {
    const server = createServer();
    const { etag } = (await server.inject({ method: 'GET', url: '/image' })).headers;

    const responses = await Promise.all(
      [String(etag), `"other", W/${etag}`, '*'].map((validator) =>
        server.inject({ method: 'GET', url: '/image', headers: { 'if-none-match': validator } }),
      ),
    );
    for (const response of responses) {
      expect(response.statusCode).toBe(304);
      expect(response.headers.etag).toBe(etag);
    }
  });

  it('sends the image again when If-None-Match names another version', async () => {
    const response = await createServer().inject({
      method: 'GET',
      url: '/image',
      headers: { 'if-none-match': '"stale"' },
    });

    expect(response.statusCode).toBe(200);
  });
});
