# @ksojecki/platform-pages

Markdown content pages for platform applications: database migrations, Fastify routes and React screens.

Requires Node.js 26 and PostgreSQL.

## Install

Every peer dependency is optional, so install only the side your package uses. `./shared` needs none.

Server (`./server`, `./shared`):

```sh
npm install @ksojecki/platform-pages @ksojecki/platform-server-platform fastify
```

Web (`./ui`, `./shared`):

```sh
npm install @ksojecki/platform-pages @ksojecki/platform-web-platform @ksojecki/purpose-ui \
  @tanstack/react-query i18next react react-dom react-i18next react-router tailwindcss daisyui
```

## Usage

Server:

```ts
import { platformPostgresMigrations, startProjectServer } from '@ksojecki/platform-server-platform';
import {
  createPagesTitleMigration,
  pagesSchemaMigrations,
  pagesServerPlugin,
} from '@ksojecki/platform-pages/server';

// Apply these with applyPostgresMigrations before the first start.
export const migrations = [
  ...platformPostgresMigrations,
  ...pagesSchemaMigrations,
  createPagesTitleMigration(2), // your next free `pages` version
];

startProjectServer({
  projectId: 'my-app',
  project: { projectId: 'my-app', database: { backend: 'postgres', seedInitialUser: false } },
  plugins: [pagesServerPlugin({ migrations })],
});
```

React:

```tsx
import { ContentPage, pagesI18nResources } from '@ksojecki/platform-pages/ui';
import { platformResources } from '@ksojecki/platform-web-platform';
import { Route } from 'react-router';

export const resources = { en: { ...platformResources.en, ...pagesI18nResources.en } };

export const pageRoute = <Route path="/:slug" element={<ContentPage />} />;
```

Page types are in `@ksojecki/platform-pages/shared`. The app owns route paths and navigation, and adds `@source` for `node_modules/@ksojecki/platform-pages/dist` to its Tailwind CSS. Never change the v1 migration SQL: deployed databases verify its checksum.

## Links

- [Repository](https://github.com/ksojecki/platform) and [releases](https://github.com/ksojecki/platform/releases)
- [Licence: MIT](https://github.com/ksojecki/platform/blob/main/LICENSE)
