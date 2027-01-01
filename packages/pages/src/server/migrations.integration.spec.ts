import { afterEach, describe, expect, it } from 'vitest';
import {
  applyPostgresMigrations,
  getPostgresMigrationStatus,
} from '@ksojecki/platform-server-platform';
import {
  createPagesTestDatabase,
  pagesTestMigrations,
  postgresTestUrl,
} from './postgres-test-helper.test-utils';

const resources: Array<Awaited<ReturnType<typeof createPagesTestDatabase>>> = [];
afterEach(async () => {
  await Promise.all(resources.splice(0).map((resource) => resource.close()));
});

describe.skipIf(!postgresTestUrl)('pages PostgreSQL migrations', () => {
  it('reruns migrations without losing records and reports every version applied', async () => {
    const resource = await createPagesTestDatabase();
    resources.push(resource);
    await resource.db.query('INSERT INTO pages (slug, content_md) VALUES ($1, $2)', [
      'migration-survivor',
      '# Keep this page',
    ]);
    await applyPostgresMigrations(postgresTestUrl!, pagesTestMigrations, {
      schema: resource.schema,
    });
    await applyPostgresMigrations(postgresTestUrl!, pagesTestMigrations, {
      schema: resource.schema,
    });
    const status = await getPostgresMigrationStatus(postgresTestUrl!, pagesTestMigrations, {
      schema: resource.schema,
    });
    expect(status.length).toBe(pagesTestMigrations.length);
    expect(status.every((migration) => migration.applied)).toBe(true);
    const survivor = await resource.db.query<{ content_md: string }>(
      'SELECT content_md FROM pages WHERE slug = $1',
      ['migration-survivor'],
    );
    expect(survivor.rows[0]?.content_md).toBe('# Keep this page');
  });

  it('rejects reserved route slugs regardless of case', async () => {
    const resource = await createPagesTestDatabase();
    resources.push(resource);
    await expect(
      resource.db.query('INSERT INTO pages (slug, content_md) VALUES ($1, $2)', [
        'ACCOUNT',
        '# test',
      ]),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('rejects updates that change a valid slug to a reserved route', async () => {
    const resource = await createPagesTestDatabase();
    resources.push(resource);
    await resource.db.query('INSERT INTO pages (slug, content_md) VALUES ($1, $2)', [
      'constraint-test',
      '# test',
    ]);
    await expect(
      resource.db.query('UPDATE pages SET slug = $1 WHERE slug = $2', [
        'ACCOUNT',
        'constraint-test',
      ]),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('rejects empty or whitespace-only slugs', async () => {
    const resource = await createPagesTestDatabase();
    resources.push(resource);
    await expect(
      resource.db.query('INSERT INTO pages (slug, content_md) VALUES ($1, $2)', ['   ', '# test']),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('rejects updates that change a valid slug to whitespace', async () => {
    const resource = await createPagesTestDatabase();
    resources.push(resource);
    await resource.db.query('INSERT INTO pages (slug, content_md) VALUES ($1, $2)', [
      'constraint-test',
      '# test',
    ]);
    await expect(
      resource.db.query('UPDATE pages SET slug = $1 WHERE slug = $2', ['   ', 'constraint-test']),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('accepts and persists non-reserved slugs', async () => {
    const resource = await createPagesTestDatabase();
    resources.push(resource);
    await resource.db.query('INSERT INTO pages (slug, content_md) VALUES ($1, $2)', [
      'community-news',
      '# Community News',
    ]);
    const { rows } = await resource.db.query<{ slug: string; content_md: string }>(
      'SELECT slug, content_md FROM pages WHERE slug = $1',
      ['community-news'],
    );
    expect(rows).toEqual([{ slug: 'community-news', content_md: '# Community News' }]);
  });
});
