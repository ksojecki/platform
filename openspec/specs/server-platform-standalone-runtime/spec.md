# server-platform-standalone-runtime Specification

## Purpose

Defines app-agnostic server runtime behavior so standalone applications can configure environment loading, SSR asset paths, production validation, and security headers without monorepo or app-specific assumptions.

## Requirements

### Requirement: Environment loading works in standalone and monorepo layouts

Project environment loading SHALL load `.env` and `.env.local` from the project root and SHALL NOT require an `apps/<projectId>` directory when invoked in a standalone repository.

#### Scenario: Standalone repository environment loading

- **WHEN** a standalone server starts from a repository root containing `.env` and `.env.local` without an `apps/<projectId>` directory
- **THEN** environment variables from `.env` and `.env.local` are loaded without overriding variables already present in the process environment

#### Scenario: Monorepo environment loading remains supported

- **WHEN** a monorepo server starts from the workspace root with `apps/<projectId>/.env.local`
- **THEN** root and project-specific environment files load in the existing precedence order (shell, root `.env`, root `.env.local`, project `.env`, project `.env.local`)

### Requirement: Server runtime defaults are app-agnostic

Shared runtime port and base-URL defaults SHALL NOT depend on a hardcoded registry of monorepo application names; callers SHALL supply explicit defaults or environment variables, falling back to generic platform defaults when omitted.

#### Scenario: Unknown project identifier uses generic defaults

- **WHEN** a standalone application with a new project identifier resolves API port, web port, Chrome debug port, and frontend base URL without environment overrides
- **THEN** it receives deterministic generic defaults (or caller-supplied defaults) without needing an entry in a shared app list

### Requirement: Default SSR paths adapt to standalone and monorepo layouts

Default SSR path resolution SHALL resolve the web root and production build artifacts for standalone repositories (`web/` beside `server/`) as well as monorepo workspaces (`apps/<projectId>/web`), and SHALL allow explicit path overrides.

#### Scenario: Standalone repository SSR path resolution

- **WHEN** a standalone server resolves default SSR paths from a repository containing `web/` and `server/` at the root
- **THEN** the resolved web root points to `<repoRoot>/web` and production paths point to `<repoRoot>/web/dist/client` and `<repoRoot>/web/dist/server/entry-server.mjs`

#### Scenario: Monorepo SSR path resolution remains supported

- **WHEN** a monorepo server resolves default SSR paths from a workspace containing `apps/<projectId>/web`
- **THEN** the resolved web root points to `<workspaceRoot>/apps/<projectId>/web`

### Requirement: App-specific production checks live in the application

The shared server runtime SHALL NOT contain application-specific production validation branches; it SHALL expose a generic production validation hook so each application can enforce its own startup invariants.

#### Scenario: Application registers a custom production validation hook

- **WHEN** an application configures a production validation hook and starts with `NODE_ENV=production`
- **THEN** the shared runtime runs the hook during startup validation and aborts startup if the hook throws

#### Scenario: Standalone app starts without monorepo app checks

- **WHEN** an application without a custom validation hook starts with `NODE_ENV=production` and valid platform config
- **THEN** startup validation succeeds without checking application-specific environment variables

### Requirement: Security header external origins are configurable

Production Content Security Policy generation SHALL default to `'self'` (plus `data:` and `blob:` for images) and SHALL allow applications to opt into additional external script or connect origins through configuration rather than hardcoding vendor CDN domains for all apps.

#### Scenario: Default production CSP excludes vendor CDN origins

- **WHEN** a standalone application generates its production CSP without extra origin configuration
- **THEN** `script-src` and `connect-src` allow only `'self'`

#### Scenario: Application opts into external telemetry origins

- **WHEN** an application configures additional `script-src` and `connect-src` origins (such as a RUM CDN)
- **THEN** those origins are merged into the production CSP directives
