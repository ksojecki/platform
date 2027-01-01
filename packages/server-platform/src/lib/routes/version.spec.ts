import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import versionRoutes from './version';

const BUILD_ENV_NAMES = ['APP_VERSION', 'GIT_SHA', 'BUILD_TIME'] as const;

describe('version route', () => {
  let packageDirectory: string;
  let packageJsonPath: string;
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(async () => {
    for (const name of BUILD_ENV_NAMES) {
      savedEnv[name] = process.env[name];
      delete process.env[name];
    }
    packageDirectory = await mkdtemp(path.join(tmpdir(), 'version-route-'));
    packageJsonPath = path.join(packageDirectory, 'package.json');
    await writeFile(packageJsonPath, JSON.stringify({ name: 'x', version: '0.5.1' }));
  });

  afterEach(async () => {
    for (const name of BUILD_ENV_NAMES) {
      if (savedEnv[name] === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = savedEnv[name];
      }
    }
    await rm(packageDirectory, { recursive: true, force: true });
  });

  async function requestVersion(): Promise<unknown> {
    const server = Fastify();
    versionRoutes(server, { projectId: 'demo', packageJsonPath });
    const response = await server.inject({ method: 'GET', url: '/api/version' });
    await server.close();
    expect(response.statusCode).toBe(200);
    return response.json();
  }

  it('reads build information from environment variables', async () => {
    process.env.APP_VERSION = '0.6.0';
    process.env.GIT_SHA = 'a'.repeat(40);
    process.env.BUILD_TIME = '2026-12-10T10:00:00Z';

    expect(await requestVersion()).toEqual({
      app: 'demo',
      version: '0.6.0',
      sha: 'a'.repeat(40),
      builtAt: '2026-12-10T10:00:00Z',
    });
  });

  it('falls back to package.json and null build metadata without environment variables', async () => {
    expect(await requestVersion()).toEqual({
      app: 'demo',
      version: '0.5.1',
      sha: null,
      builtAt: null,
    });
  });

  it('reports version unknown when package.json cannot be read', async () => {
    const server = Fastify();
    versionRoutes(server, {
      projectId: 'demo',
      packageJsonPath: path.join(packageDirectory, 'missing.json'),
    });
    const response = await server.inject({ method: 'GET', url: '/api/version' });
    await server.close();

    expect(response.json()).toEqual({
      app: 'demo',
      version: 'unknown',
      sha: null,
      builtAt: null,
    });
  });

  it('reads server/package.json automatically in standalone repository layouts', async () => {
    const standaloneRoot = path.join(packageDirectory, 'standalone');
    await mkdir(path.join(standaloneRoot, 'server'), { recursive: true });
    await writeFile(
      path.join(standaloneRoot, 'server', 'package.json'),
      JSON.stringify({ name: 'demo-server', version: '1.2.3' }),
    );

    const server = Fastify();
    versionRoutes(server, { projectId: 'demo', cwd: standaloneRoot });
    const response = await server.inject({ method: 'GET', url: '/api/version' });
    await server.close();

    expect(response.json()).toEqual({
      app: 'demo',
      version: '1.2.3',
      sha: null,
      builtAt: null,
    });
  });
});
