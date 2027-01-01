# @ksojecki/platform-server-platform

Shared Fastify server library for workspace APIs.

It provides the runtime pieces that projects reuse instead of rebuilding auth, session, database, OAuth, and SSR wiring in each app.

## Responsibilities

- Create the shared Fastify platform runtime
- Register auth, session, database, and OAuth plugins
- Expose shared HTTP routes and runtime contracts
- Support SSR delivery for web apps
- Provide `helmetContentSecurityPolicy()`, the shared production CSP for Helmet (allows the Dynatrace browser agent; disabled outside production)

## Key paths

- `src/lib/createServerPlatform.ts`
- `src/lib/contentSecurityPolicy.ts`
- `src/lib/routes/`
- `src/lib/plugins/`
- `src/lib/contracts/`
- `src/lib/runtime/context.ts`
- `src/index.ts`

## Related Docs

- [Library agents](./AGENTS.md)
- [OAuth integration](./docs/oauth-integration.md)
- [Root AGENTS](../../AGENTS.md)
- [delivery loop skill](../../.agents/skills/agent-delivery-loop/SKILL.md)
- [Workspace development](../../docs/operations/workspace-development.md)

## Personal access tokens

Authenticated users can mint scoped personal access tokens (`rmpat_...`) from `/api/auth/tokens` (cookie-session only) or the shared account page.

- Only SHA-256 hashes are stored in `personal_access_tokens` (platform migration 7); plaintext is returned once on creation.
- Tokens carry explicit `read` and/or `write` scopes (`write` does not imply `read`), default to 7-day expiry (max 365 days), and cap at 20 active tokens per user.
- Routes are cookie-only by default (fail-closed). Opt a route into bearer PAT auth by declaring `config: { tokenAccess: 'read' | 'write' }` alongside `preHandler: fastify.requireAuthenticatedSession`.
- When a bearer header is sent to an opted-in route, `requireAuthenticatedSession` authenticates the token without falling back to cookies or clearing browser cookies on failure, and enforces the declared scope before route handlers run.
- `GET /api/tenants` opts into `tokenAccess: 'read'` so CLI callers can discover their personal tenant.
- Reusable opaque-token helpers (`generateOpaqueToken`, `hashOpaqueToken`) are exported from `@ksojecki/platform-server-platform`.

## Database backends

Auth, session, and settings stores return Promises backed by PostgreSQL. Projects declare a PostgreSQL database configuration and provide `DATABASE_URL` (or a configured connection string). `DATABASE_BACKEND` may be omitted or set to `postgres`; other values are rejected. The runtime validates the URL, uses a bounded pool, and checks the required platform migration state at startup without applying DDL or seeding users. Apply migrations and provision the initial administrator through the controlled PostgreSQL tools before starting the application.

The PostgreSQL adapter validates versioned platform migration history at startup and rejects startup DDL and user seeding. Shared migration and administrator provisioning helpers use separate bounded connections.

Platform migration 5 adds `user_avatars`. If you must roll back to an image that only knows migrations 1–4, stop the newer app first and run this transaction in the app's PostgreSQL schema before starting the older image. It removes avatars but preserves profile names and app-scoped migration history.

```sql
BEGIN;
DROP TABLE user_avatars;
DELETE FROM schema_migrations WHERE scope = 'platform' AND version = 5;
COMMIT;
```

The standard test suite always excludes `*.integration.spec.ts` files, regardless of database environment variables. Run all integration suites with `pnpm run test:integration`. Set `SERVER_PLATFORM_POSTGRES_TEST_URL` to a disposable database to include PostgreSQL tests; without it, the suite skips PostgreSQL tests. PostgreSQL fixtures create and drop isolated synthetic schemas.
