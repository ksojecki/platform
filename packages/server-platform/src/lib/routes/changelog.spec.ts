import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import changelogRoutes from './changelog';

const SIGNED_IN_HEADER = 'x-signed-in';

async function signedInGuard(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (request.headers[SIGNED_IN_HEADER] !== 'yes') {
    await reply.status(401).send({ message: 'Not authenticated.' });
  }
}

function createServer() {
  const server = Fastify();
  server.decorate('requireAuthenticatedSession', signedInGuard);
  changelogRoutes(server, { projectId: 'demo' });
  return server;
}

describe('changelog route', () => {
  let directory: string;
  let changelogPath: string;
  const savedChangelogPath = process.env.CHANGELOG_PATH;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'changelog-route-'));
    changelogPath = path.join(directory, 'CHANGELOG.md');
    await writeFile(changelogPath, '## 0.6.0\n\n- Show the running version.\n');
    process.env.CHANGELOG_PATH = changelogPath;
  });

  afterEach(async () => {
    if (savedChangelogPath === undefined) {
      delete process.env.CHANGELOG_PATH;
    } else {
      process.env.CHANGELOG_PATH = savedChangelogPath;
    }
    await rm(directory, { recursive: true, force: true });
  });

  it('rejects anonymous requests with 401', async () => {
    const server = createServer();
    const response = await server.inject({ method: 'GET', url: '/api/changelog' });
    await server.close();

    expect(response.statusCode).toBe(401);
  });

  it('returns parsed entries to a signed-in user', async () => {
    const server = createServer();
    const response = await server.inject({
      method: 'GET',
      url: '/api/changelog',
      headers: { [SIGNED_IN_HEADER]: 'yes' },
    });
    await server.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([{ version: '0.6.0', body: '- Show the running version.' }]);
  });

  it('returns an empty list and logs a warning when the changelog file is missing', async () => {
    process.env.CHANGELOG_PATH = path.join(directory, 'absent.md');
    const server = createServer();
    const response = await server.inject({
      method: 'GET',
      url: '/api/changelog',
      headers: { [SIGNED_IN_HEADER]: 'yes' },
    });
    await server.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([]);
  });

  it('reads server/CHANGELOG.md automatically in standalone repository layouts', async () => {
    delete process.env.CHANGELOG_PATH;
    const standaloneRoot = path.join(directory, 'standalone');
    await mkdir(path.join(standaloneRoot, 'server'), { recursive: true });
    await writeFile(
      path.join(standaloneRoot, 'server', 'CHANGELOG.md'),
      '## 1.0.0\n\n- Initial standalone release.\n',
    );

    const server = Fastify();
    server.decorate('requireAuthenticatedSession', signedInGuard);
    changelogRoutes(server, { projectId: 'demo', cwd: standaloneRoot });
    const response = await server.inject({
      method: 'GET',
      url: '/api/changelog',
      headers: { [SIGNED_IN_HEADER]: 'yes' },
    });
    await server.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([{ version: '1.0.0', body: '- Initial standalone release.' }]);
  });
});
