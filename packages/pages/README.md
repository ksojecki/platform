# @ksojecki/platform-pages

Shared page library for workspace apps. Entry points are split by runtime:

- `./shared` - framework-neutral page contracts and helpers
- `./server` - Fastify page registration
- `./ui` - React page components

Exports:

- `./shared` - page DTOs
- `./server` - `pagesServerPlugin({ migrations })`, `registerPagesRoutes`, `createPageStore`, `pagesSchemaMigrations` (scope `pages`, v1)
- `./ui` - `ContentPage`, `ContentManagementPage`, `renderMarkdown`, `loadPages`, `loadPageBySlug`, `pagesI18nResources` (`content` namespace)

The host app composes `[...platformPostgresMigrations, ...pagesSchemaMigrations, <its own seed>]`, merges `pagesI18nResources` into its i18n resources, owns route paths and nav entries, and adds `@source` for `node_modules/@ksojecki/platform-pages/dist` to its Tailwind CSS. Never change the v1 SQL: deployed databases verify its checksum.

## Related Docs

- [Library agents](./AGENTS.md)
- [Root AGENTS](../../AGENTS.md)
