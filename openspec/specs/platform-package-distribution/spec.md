# platform-package-distribution Specification

## Purpose

Defines the compiled distribution outputs and self-contained package manifests required for platform libraries and CLI packages to be installed and executed outside the source monorepo.

## Requirements

### Requirement: Platform packages emit runnable JavaScript and TypeScript declarations

Every distributable platform library and CLI package SHALL emit both compiled JavaScript runtime files and TypeScript declaration files when built, and every exported entry point in its package manifest SHALL resolve to an emitted runtime file and declaration file without relying on a workspace-only export condition.

#### Scenario: Installing a packed web-platform tarball outside the monorepo

- **WHEN** a standalone consumer installs the packed `@ksojecki/platform-web-platform` tarball and imports its root and server entry points without configuring `@ksojecki/platform-source`
- **THEN** both entry points resolve to compiled JavaScript modules with matching TypeScript declarations and execute cleanly

#### Scenario: Installing a packed pages tarball outside the monorepo

- **WHEN** a standalone consumer installs the packed `@ksojecki/platform-pages` tarball and imports its shared, server, and UI entry points
- **THEN** each entry point resolves to an emitted JavaScript module and TypeScript declaration file

#### Scenario: Installing a packed CLI tarball outside the monorepo

- **WHEN** a standalone consumer installs the packed `@ksojecki/platform-cli` tarball and invokes its binaries or imports its Vite configuration entry point
- **THEN** the binaries and module exports execute from compiled files included in the tarball

### Requirement: Platform package manifests are self-contained for tarball packing

Each distributable platform package manifest SHALL declare all runtime dependencies in `dependencies` (or `peerDependencies`), declare its published file list explicitly, and pack cleanly with `pnpm pack` without unresolved `workspace:*` or `catalog:` references in the packed manifest.

#### Scenario: Packing all platform packages with pnpm pack

- **WHEN** `pnpm pack` runs on each distributable platform library and the CLI package
- **THEN** every generated tarball contains the built runtime files and declarations referenced by `exports` and `bin`, and its packed `package.json` contains no `workspace:` or `catalog:` protocol strings

#### Scenario: CLI runtime dependencies are available in standalone installs

- **WHEN** a standalone project installs the packed CLI package and starts a development server with telemetry enabled
- **THEN** all modules imported by the CLI at runtime resolve from installed dependencies without requiring monorepo `devDependencies`
