# @ksojecki/platform-server-platform

Fastify server runtime for platform applications: PostgreSQL, sessions and auth, OAuth sign-in, an OAuth 2.1 server, personal access tokens, tenants, MCP endpoints, server-side rendering, logging and telemetry.

Requires Node.js 26 and PostgreSQL.

## Install

```sh
npm install @ksojecki/platform-server-platform
```

There are no peer dependencies.

## Usage

Apply the migrations before the first start. The server checks the schema at startup and never changes it.

```ts
import {
  applyPostgresMigrations,
  platformPostgresMigrations,
} from '@ksojecki/platform-server-platform';

void applyPostgresMigrations(process.env.DATABASE_URL ?? '', platformPostgresMigrations);
```

Then start the server:

```ts
import { startProjectServer } from '@ksojecki/platform-server-platform';

startProjectServer({
  projectId: 'my-app',
  project: {
    projectId: 'my-app',
    database: { backend: 'postgres', seedInitialUser: false },
  },
});
```

Set `DATABASE_URL`. Outside production the server serves HTTPS and reads `.cert/localhost-key.pem` and `.cert/localhost-cert.pem` (`setup-certs` from [`@ksojecki/platform-cli`](https://github.com/ksojecki/platform/blob/main/packages/cli/README.md) creates them). With `NODE_ENV=production` it serves HTTP and needs `SESSION_COOKIE_SECRET` (at least 32 bytes) and `OAUTH_REDIRECT_BASE_URL` (public HTTPS origin).

The session cookie is `platform_session`; set `sessionCookieName` in the project config to change it. `helmetContentSecurityPolicy()` builds the production CSP; add external origins with `csp.scriptSrc` and `csp.connectSrc`.

OAuth sign-in setup: [OAuth integration](https://github.com/ksojecki/platform/blob/main/packages/server-platform/docs/oauth-integration.md).

## Personal access tokens

Signed-in users create scoped tokens (`rmpat_...`) at `/api/auth/tokens` (cookie session only) or on the shared account page.

- Only SHA-256 hashes are stored; the plaintext is returned once.
- Tokens carry `read` and/or `write` scopes (`write` does not imply `read`), expire after 7 days by default (365 at most), and each user has at most 20 active ones.
- Routes are cookie-only by default. Opt a route in with `config: { tokenAccess: 'read' | 'write' }` and `preHandler: fastify.requireAuthenticatedSession`.
- `GET /api/tenants` accepts a `read` token.

## Database

Stores are backed by PostgreSQL. `DATABASE_BACKEND` may be omitted or set to `postgres`; other values are rejected.

Platform migration 5 adds `user_avatars`. To roll back to a release that only knows migrations 1–4, stop the newer app and run this in the app's schema before starting the older one. It removes avatars and keeps profile names and app-scoped migration history.

```sql
BEGIN;
DROP TABLE user_avatars;
DELETE FROM schema_migrations WHERE scope = 'platform' AND version = 5;
COMMIT;
```

## Links

- [Repository](https://github.com/ksojecki/platform) and [releases](https://github.com/ksojecki/platform/releases)
- [Licence: MIT](https://github.com/ksojecki/platform/blob/main/LICENSE)
