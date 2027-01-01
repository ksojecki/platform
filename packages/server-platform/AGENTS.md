# `packages/server-platform`

This library owns the shared Fastify runtime and platform plugins. Keep project routes and project config out of it.

## Ownership

- Treat this folder as backend platform code.
- Keep plugin entrypoints thin. Put business logic in the nearby domain file.
- Keep Fastify decorators and registration in `index.ts` files.
- Move project-specific behavior to the consuming project or to project-scoped config.

## Validation

- Run `pnpm exec turbo run test --filter=@ksojecki/platform-server-platform` for route and plugin changes.
- Run `pnpm exec turbo run build --filter=@ksojecki/platform-server-platform` when you touch runtime code.
- Run `pnpm exec turbo run typecheck --filter=@ksojecki/platform-server-platform` before handoff.
- Run `pnpm run lint` after implementation changes.

## Local conventions

- Keep `plugins/` split by responsibility.
- Keep shared contracts in `src/lib/contracts/`.
- Keep session and database helpers close to the code that uses them.
- Prefer focused files over `helpers.ts` or `utils.ts`.
- Keep docs and comments direct.
- Use `helmetContentSecurityPolicy()` from `src/lib/contentSecurityPolicy.ts` for Helmet CSP; do not inline CSP directives in apps.
- Routes are cookie-only by default. Opt a route into personal access token authentication only by declaring `config: { tokenAccess: 'read' | 'write' }` with `preHandler: fastify.requireAuthenticatedSession`. Keep auth, token management, password, OAuth, and admin routes without `tokenAccess`.
