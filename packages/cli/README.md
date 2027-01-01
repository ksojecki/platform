# Platform CLI

Run `node ./tooling/cli/bin/setup-certs.ts` from the workspace root, or run `pnpm run setup:certs`, to create local HTTPS development certificates. The CLI command also works from a nested workspace directory and locates the platform root automatically.

This workspace provides the platform project generator and development launcher. It runs on Node.js 26 and uses the platform workspace directly, without a build step.

The `generate-project`, `launch-project`, `setup-certs`, and `start-project` binaries use Citty for argument parsing and generated help. Each command also validates its project-specific arguments before accessing the workspace or changing files.

From the workspace root, run `pnpm --filter=@ksojecki/platform-cli exec generate-project <name>` to scaffold a project. Run `pnpm --filter=@ksojecki/platform-cli exec launch-project <name>` to launch an existing project. The launcher starts `turbo watch dev` for the API workspace, waits for HTTPS readiness, and opens Chrome. Add `--no-browser` to keep the server in the terminal. Turbo rebuilds the API when its source or shared dependencies change; Vite middleware serves web source and SSR during development.

Generated APIs require a project-specific PostgreSQL `DATABASE_URL`. Development startup creates a missing database when the connection role has `CREATEDB`, applies migrations, and starts the API; existing databases do not require that privilege. It never provisions users. Use `db:status`, `db:migrate`, and `db:initialize` for controlled schema inspection, migration, and initial administrator provisioning from `AUTH_INITIAL_USER_EMAIL` and `AUTH_INITIAL_USER_PASSWORD`. See [Project Databases](../../docs/architecture/project-database.md).

`start-project` loads and initializes server telemetry before importing the API only when `OTEL_ENABLED=true`. See [Observability](../../docs/observability/README.md) for exporter settings.

Project ports, URLs, and environment loading come from `libs/shared/src/lib/workspaceConfig.ts`. The API workspace `dev` and `serve` scripts run the compiled API directly; the root `dev:<project>` command uses the launcher with Chrome, while `serve:<project>` runs Turbo watch directly.

Run either command with `--help` for usage. Commands locate the platform workspace by walking upward from the current directory and validate its root package and Turbo configuration.

For a separate headless browser inspection session, import `src/browser/headless-chrome-devtools.mjs` from a short Node.js script. The helper uses Chrome for Testing from `PUPPETEER_CACHE_DIR` (default `tmp/puppeteer`), installing the stable build there on a cache miss, then starts Chrome DevTools MCP over stdio with an isolated profile. It does not alter the normal launcher. The current `node_repl` tool sandbox blocks Node's `node:process` import, so the SDK stdio client cannot run there. The `headless-browser-check` skill documents tool discovery, calls, and session cleanup.
