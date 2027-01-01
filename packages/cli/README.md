# @ksojecki/platform-cli

Project generator, development launcher and Vite configuration for platform applications.

Requires Node.js 26 and pnpm.

## Install

To create a new repository, nothing needs installing:

```sh
pnpm --package=@ksojecki/platform-cli dlx generate-project my-app --standalone --dir my-app
```

Generated projects already depend on the CLI. To add it to your own project:

```sh
npm install --save-dev @ksojecki/platform-cli
```

The binaries need no peer dependencies. The `@ksojecki/platform-cli/vite` entry needs `vite` and `vitest`, and API builds need `@ksojecki/platform-server-platform`:

```sh
npm install --save-dev @ksojecki/platform-cli vite vitest @ksojecki/platform-server-platform
```

## Usage

After generating a standalone project:

```sh
cd my-app
pnpm install
cp .env.example .env.local   # set DATABASE_URL
pnpm exec setup-certs        # local HTTPS certificate
pnpm run dev
```

A package's Vitest config:

```ts
import { vitestNodeConfig } from '@ksojecki/platform-cli/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(vitestNodeConfig(import.meta.url));
```

## Commands

Each command has `--help`.

- `generate-project <name>`: without `--standalone`, adds `apps/<name>/{server,web}` to the current pnpm and Turbo monorepo. The workspace must list `apps/*/*` in `packages` and have catalog entries for the platform packages and `@ksojecki/purpose-ui`, because the generated manifests use `catalog:`. Options: `--standalone`, `--dir`, `--scope`, `--platform-version`, `--tarball-dir`.
- `launch-project <name>`: runs `turbo watch dev` for the API, waits for HTTPS and opens Chrome. `--no-browser` keeps the server in the terminal.
- `start-project <name>`: creates a missing development database (the role needs `CREATEDB`), applies migrations and starts the compiled API. It never creates users; use the project's `db:initialize` for the first administrator. Telemetry starts only with `OTEL_ENABLED=true`.
- `setup-certs`: creates the local HTTPS certificate in `.cert/`.
- `capture-page <spec.json>`: runs a JSON step list in headless Chrome and saves screenshots. The step reference is at the top of the installed `dist/src/browser/capture.mjs`.
- `headless-chrome-devtools`: serves Chrome DevTools MCP over stdio with an isolated headless Chrome; extra options go to `chrome-devtools-mcp`.

Both browser commands work from the pnpm workspace root, or the current directory outside a workspace. They use Chrome for Testing from `PUPPETEER_CACHE_DIR` (default `tmp/puppeteer` there) and download it on first use.

## Links

- [Repository](https://github.com/ksojecki/platform) and [releases](https://github.com/ksojecki/platform/releases)
- [Licence: MIT](https://github.com/ksojecki/platform/blob/main/LICENSE)
