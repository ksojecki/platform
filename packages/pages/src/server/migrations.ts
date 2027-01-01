import type { PostgresMigration } from '@ksojecki/platform-server-platform';

const RESERVED_PAGE_SLUGS = ['account', 'register', 'pages', 'auth', 'api'];
const RESERVED_PAGE_SLUGS_SQL = RESERVED_PAGE_SLUGS.map((slug) => `'${slug}'`).join(', ');

export const pagesSchemaMigrations: readonly PostgresMigration[] = [
  {
    scope: 'pages',
    version: 1,
    name: 'pages-schema-and-validation',
    sql: `CREATE TABLE pages (
    slug text PRIMARY KEY CHECK (btrim(slug) <> '' AND lower(slug) NOT IN (${RESERVED_PAGE_SLUGS_SQL})),
    content_md text NOT NULL,
    created_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint,
    updated_at bigint NOT NULL DEFAULT floor(extract(epoch FROM now()))::bigint
  ); CREATE INDEX idx_pages_slug ON pages(slug);`,
  },
];

/** Adds the nullable title column. The version is the caller's next free `pages` version, because an app may add its own migrations after the schema. */
export function createPagesTitleMigration(version: number): PostgresMigration {
  return {
    scope: 'pages',
    version,
    name: 'pages-title',
    sql: `ALTER TABLE pages ADD COLUMN title text;`,
  };
}
