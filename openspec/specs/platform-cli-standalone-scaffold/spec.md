# platform-cli-standalone-scaffold Specification

## Purpose

Defines standalone application repository scaffolding and layout-agnostic developer CLI behavior so new applications can be generated, installed from local tarballs or a registry, built, tested, and launched outside the monorepo.

## Requirements

### Requirement: Generator scaffolds a complete standalone repository

The project generator SHALL support a standalone mode that creates a self-contained application repository at a target directory, including root workspace files (`package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.gitignore`, `.env.example`), a generic production `Dockerfile`, `server/`, and `web/`.

#### Scenario: Generating a standalone app against local packed tarballs

- **WHEN** a user runs the generator in standalone mode targeting a new directory outside the monorepo and pointing to a directory of packed platform `.tgz` tarballs
- **THEN** the generated repository contains no `workspace:*` or `catalog:` references to platform packages, no relative `../../../tsconfig.base.json` or monorepo source paths, and passes `pnpm install`, `pnpm run build`, `pnpm run typecheck`, and `pnpm run test`

#### Scenario: Generating a standalone app with a custom package scope

- **WHEN** a user runs the generator in standalone mode with a custom npm scope (or unscoped name)
- **THEN** the generated `server` and `web` manifests use that scope instead of hardcoding `@ksojecki`

#### Scenario: Generated web stylesheet scans installed platform packages

- **WHEN** a standalone app is generated
- **THEN** its CSS `@source` directives scan the installed `node_modules/@ksojecki/platform-web-platform/dist` and `node_modules/@ksojecki/purpose-ui/dist` directories instead of monorepo-relative `libs/` paths

### Requirement: Monorepo generator mode remains functional

Running the generator inside a pnpm and Turbo monorepo without standalone options SHALL continue to scaffold `apps/<name>/{server,web}`, reference the platform packages and `@ksojecki/purpose-ui` as `catalog:` dependencies, and update root scripts.

#### Scenario: Generating an app inside a monorepo

- **WHEN** a developer runs `generate-project <name>` inside a monorepo
- **THEN** the generator creates `apps/<name>/server` and `apps/<name>/web` and registers the `dev:<name>`, `serve:<name>` and `build:<name>` root scripts in `package.json`

### Requirement: Developer CLI commands work in standalone and monorepo repositories

CLI workspace discovery, Vite config factories, `start-project`, and `launch-project` SHALL work in both standalone repositories (`server/` and `web/` at root) and monorepo workspaces (`apps/<name>/{server,web}`) without requiring a root package named `@ksojecki/platform-source` or reading platform package source files from disk.

#### Scenario: Running start-project and Vite builds in a standalone repo

- **WHEN** a standalone repository builds its `server` and `web` packages with the platform Vite config helpers and starts development mode via `start-project`
- **THEN** workspace discovery finds the standalone repository root, environment defaults load via the installed `@ksojecki/platform-shared` package, and the server starts from `server/dist/main.js`

#### Scenario: Running launch-project in a standalone repo

- **WHEN** a developer runs `launch-project` in a standalone repository
- **THEN** it validates the `server` and `web` packages using their declared package names instead of hardcoding `@ksojecki/<name>-{server,web}` under `apps/<name>/`
