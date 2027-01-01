import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { ContentPageListResponseBody, ContentPageResponseBody } from '../shared';
import {
  createServerPlatform,
  provisionPostgresAdministrator,
  SESSION_COOKIE_NAME,
} from '@ksojecki/platform-server-platform';
import { pagesServerPlugin } from './plugin';
import {
  createPagesTestDatabase,
  createPlatformOnlyPagesTestDatabase,
  pagesTestMigrations,
  postgresTestUrl,
} from './postgres-test-helper.test-utils';

const resources: Array<Awaited<ReturnType<typeof createPagesTestDatabase>>> = [];
const servers: Array<ReturnType<typeof Fastify>> = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close().catch(() => undefined)));
  await Promise.all(resources.splice(0).map((resource) => resource.close()));
});

async function seedPages(resource: Awaited<ReturnType<typeof createPagesTestDatabase>>) {
  await resource.db.query(
    `INSERT INTO pages (slug, content_md) VALUES ('home', '# Home'), ('about', '# About'), ('rules', '# Rules')`,
  );
}

describe.skipIf(!postgresTestUrl)('pages plugin contract tests', () => {
  it('GET /api/pages returns a pages envelope to authenticated users', async () => {
    const resource = await createPagesTestDatabase();
    resources.push(resource);
    await seedPages(resource);
    const server = await createPagesServer(resource.scopedUrl, resource.schema);
    servers.push(server);
    const cookies = await login(server);
    const list = await server.inject({ method: 'GET', url: '/api/pages', cookies });
    expect(list.statusCode).toBe(200);
    const body = list.json<ContentPageListResponseBody>();
    expect(body.pages.map(({ slug }) => slug)).toEqual(['about', 'home', 'rules']);
    expect(body.pages.every((page) => typeof page.slug === 'string')).toBe(true);
  });

  it('GET /api/pages/:slug returns a page envelope', async () => {
    const resource = await createPagesTestDatabase();
    resources.push(resource);
    await seedPages(resource);
    const server = await createPagesServer(resource.scopedUrl, resource.schema);
    servers.push(server);
    const page = await server.inject({ method: 'GET', url: '/api/pages/about' });
    expect(page.statusCode).toBe(200);
    expect(page.json<ContentPageResponseBody>().page).toMatchObject({
      slug: 'about',
      contentMd: expect.any(String),
    });
  });

  it('GET /api/pages/:slug returns 404 for an unknown slug', async () => {
    const resource = await createPagesTestDatabase();
    resources.push(resource);
    const server = await createPagesServer(resource.scopedUrl, resource.schema);
    servers.push(server);
    const missing = await server.inject({ method: 'GET', url: '/api/pages/missing-page' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json<{ message: string }>().message).toEqual(expect.any(String));
  });

  it('GET /api/pages requires an authenticated session', async () => {
    const resource = await createPagesTestDatabase();
    resources.push(resource);
    const server = await createPagesServer(resource.scopedUrl, resource.schema);
    servers.push(server);
    const anonymous = await server.inject({ method: 'GET', url: '/api/pages' });
    expect(anonymous.statusCode).toBe(401);
  });

  it('refuses startup without page migrations and leaves the pages table absent', async () => {
    const resource = await createPlatformOnlyPagesTestDatabase();
    resources.push(resource);
    const server = Fastify();
    servers.push(server);
    await createServerPlatform(server, {
      project: {
        projectId: `sample-app-migrations-required-${resource.schema}`,
        database: {
          backend: 'postgres',
          connectionString: resource.scopedUrl,
          seedInitialUser: false,
        },
      },
      plugins: [pagesServerPlugin({ migrations: pagesTestMigrations })],
    });
    await expect(server.ready()).rejects.toThrow(
      'required pages migrations are missing or incompatible',
    );
    const { rows } = await resource.db.query<{ pages_table: string | null }>(
      "SELECT to_regclass('pages')::text AS pages_table",
    );
    expect(rows[0]?.pages_table).toBeNull();
  });
});

async function createPagesServer(connectionString: string, schema: string) {
  await provisionPostgresAdministrator(
    postgresTestUrl!,
    'admin@example.com',
    'admin12345678',
    schema,
  );
  const server = Fastify();
  await server.register(async (instance) =>
    createServerPlatform(instance, {
      project: {
        projectId: `sample-app-test-${schema}`,
        database: { backend: 'postgres', connectionString, seedInitialUser: false },
      },
      plugins: [pagesServerPlugin({ migrations: pagesTestMigrations })],
    }),
  );
  return server;
}

async function login(server: ReturnType<typeof Fastify>) {
  const response = await server.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: 'admin@example.com', password: 'admin12345678' },
  });
  expect(response.statusCode).toBe(200);
  const cookie = response.cookies.find(
    (item: { name: string; value: string }) => item.name === SESSION_COOKIE_NAME,
  )?.value;
  expect(cookie).toBeDefined();
  return { [SESSION_COOKIE_NAME]: cookie ?? '' };
}
