import type { ContentPage, ContentPageSummary } from '../shared';
import type { ServerPlatformPostgresDatabase } from '@ksojecki/platform-server-platform';

export interface PageStore {
  listPages(): Promise<ContentPageSummary[]>;
  findPageBySlug(slug: string): Promise<ContentPage | undefined>;
}

interface ContentPageRow {
  slug: string;
  title: string | null;
  content_md: string;
}

/** Creates a page store backed by the given database client. */
export function createPageStore(db: ServerPlatformPostgresDatabase): PageStore {
  return {
    async listPages(): Promise<ContentPageSummary[]> {
      const { rows } = await db.query<ContentPageSummary>(
        `SELECT slug FROM pages ORDER BY slug ASC`,
      );
      return rows;
    },
    async findPageBySlug(slug: string): Promise<ContentPage | undefined> {
      const { rows } = await db.query<ContentPageRow>(
        `SELECT slug, title, content_md FROM pages WHERE slug = $1`,
        [slug],
      );
      const row = rows[0];
      if (row === undefined) {
        return undefined;
      }
      return {
        slug: row.slug,
        ...(row.title !== null ? { title: row.title } : {}),
        contentMd: row.content_md,
      };
    },
  };
}
