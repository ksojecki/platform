import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ssrRoute from './ssr.js';

let tempRoot: string;
let clientRoot: string;
let serverEntryPath: string;
let originalNodeEnv: string | undefined;

beforeEach(() => {
  originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';

  tempRoot = mkdtempSync(path.join(tmpdir(), 'ssr-route-'));
  clientRoot = path.join(tempRoot, 'client');
  mkdirSync(path.join(clientRoot, 'assets'), { recursive: true });
  writeFileSync(
    path.join(clientRoot, 'index.html'),
    '<!doctype html><html><body><div id="root"><!--ssr-outlet--></div></body></html>',
  );
  writeFileSync(path.join(clientRoot, 'assets', 'index-ABC123.js'), 'console.log("app");');
  writeFileSync(path.join(clientRoot, 'theme-init.js'), 'console.log("theme");');
  writeFileSync(path.join(clientRoot, 'favicon.ico'), 'ico');

  serverEntryPath = path.join(tempRoot, 'entry-server.mjs');
  writeFileSync(
    serverEntryPath,
    'export function render(url) { return `<main>rendered:${url}</main>`; }\n',
  );
});

afterEach(() => {
  if (originalNodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = originalNodeEnv;
  }
  rmSync(tempRoot, { recursive: true, force: true });
});

async function buildApp() {
  const app = Fastify();
  await app.register(ssrRoute, {
    webRoot: tempRoot,
    production: { clientRoot, serverEntryPath },
  });
  return app;
}

describe('production SSR route', () => {
  it('sets private, no-cache on SSR HTML and preserves invite referrer policy', async () => {
    const app = await buildApp();

    const home = await app.inject({ url: '/' });
    expect(home.statusCode).toBe(200);
    expect(home.headers['cache-control']).toBe('private, no-cache');
    expect(home.body).toContain('<main>rendered:/</main>');

    const invite = await app.inject({ url: '/invite/token-123' });
    expect(invite.statusCode).toBe(200);
    expect(invite.headers['cache-control']).toBe('private, no-cache');
    expect(invite.headers['referrer-policy']).toBe('no-referrer');

    await app.close();
  });

  it('serves Vite hashed /assets/* immutably and unhashed static files with no-cache', async () => {
    const app = await buildApp();

    const asset = await app.inject({ url: '/assets/index-ABC123.js' });
    expect(asset.statusCode).toBe(200);
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');

    const theme = await app.inject({ url: '/theme-init.js' });
    expect(theme.statusCode).toBe(200);
    expect(theme.headers['cache-control']).toBe('no-cache');

    const favicon = await app.inject({ url: '/favicon.ico' });
    expect(favicon.statusCode).toBe(200);
    expect(favicon.headers['cache-control']).toBe('no-cache');

    await app.close();
  });

  it('does not serve the raw index.html template or intercept /api/* routes', async () => {
    const app = await buildApp();

    const rawIndex = await app.inject({ url: '/index.html' });
    expect(rawIndex.statusCode).toBe(404);

    const api404 = await app.inject({ url: '/api/unknown' });
    expect(api404.statusCode).toBe(404);

    await app.close();
  });
});
