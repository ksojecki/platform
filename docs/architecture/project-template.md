# Project template

What `generate-project` from [`@ksojecki/platform-cli`](../../packages/cli/README.md) creates. Read it before changing the generator. The decision behind it is [ADR 0002](adr/0002-project-template-strategy.md).

## Modes

- Monorepo: `generate-project <name>` inside a pnpm and Turbo monorepo creates `apps/<name>/{server,web}`, Turbo configs and the `dev:`, `serve:` and `build:` root scripts. Platform packages and `@ksojecki/purpose-ui` are `catalog:` dependencies, so the workspace must already have those catalog entries; the generator does not add them.
- Standalone: `generate-project <name> --standalone --dir <path> [--scope @acme] [--tarball-dir <dir>] [--platform-version <ver>]` creates `server/` and `web/` at the root with their own `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.gitignore`, `.env.example`, `README.md` and `Dockerfile`.

`pnpm run verify:standalone` scaffolds a standalone app from locally packed tarballs, builds, typechecks, tests and starts it. The start check waits for `/health-check` and needs `SERVER_PLATFORM_POSTGRES_TEST_URL`; without it the check is skipped locally and fails in CI.

## Generated app

- Packages are named `<name>-server` and `<name>-web`, with the scope if one is set (`@ksojecki` by default in monorepo mode). Do not use path-like names such as `@acme/<name>/server`.
- Each app has its own database, users and sessions.
- `server/src/projectConfig.ts` holds identity, database and SSR settings; `web/src/app/projectConfig.ts` holds routes, redirects and registration.
- The server `start` script sets `NODE_ENV=production`, so it needs `SESSION_COOKIE_SECRET` and `OAUTH_REDIRECT_BASE_URL`.
- Each app gets one server test (`server/src/projectConfig.spec.ts`) and one web test (`web/src/app/routes.spec.tsx`). Web tests load `@ksojecki/platform-web-platform/test-setup`, which renders inside `PlatformPurposeUIProvider`.

## UI

- `web/src/styles.css` imports `@ksojecki/purpose-ui/theme.css` and one palette (`themes/generic.css`, or a palette file the app owns) after `@plugin "daisyui" { themes: false; }`, and adds `@source` for the installed `purpose-ui` and `platform-web-platform` `dist` directories. Add `platform-pages` only when the app uses it.
- Build pages from `@ksojecki/purpose-ui` components and use `PageFrame` from `@ksojecki/platform-web-platform` for page headers.
- Do not put palette or hex colours in JSX. Domain accent colours belong in `@theme` tokens. Lay out with Tailwind utilities.
