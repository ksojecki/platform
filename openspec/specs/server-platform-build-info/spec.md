# server-platform-build-info Specification

## Purpose

Defines the build information and changelog endpoints that every platform server exposes.

## Requirements

### Requirement: Public build information endpoint

Every app server SHALL expose `GET /api/version` without authentication. The response SHALL be JSON `{ app, version, sha, builtAt }` and SHALL contain no other fields. When `APP_VERSION` is unset, `version` SHALL be read from an explicitly configured `package.json` path if provided, otherwise from the server package's `package.json` in either standalone (`server/package.json`) or monorepo (`apps/<app>/server/package.json`) layout.

#### Scenario: Image built by CI

- **WHEN** an anonymous client requests `/api/version` on a server started from an image built with `APP_VERSION=0.5.1`, `GIT_SHA=<40 hex characters>` and `BUILD_TIME=<ISO timestamp>`
- **THEN** the response is 200 with those values as `version`, `sha` and `builtAt`, and `app` is the project id

#### Scenario: Local development

- **WHEN** the build variables are not set
- **THEN** the response is 200 with `version` read from the app's `package.json`, and `sha` and `builtAt` set to `null`

#### Scenario: Standalone repository layout

- **WHEN** a standalone app server starts from a repository with `server/package.json` (and no `apps/<app>/server/package.json`) and `APP_VERSION` is unset
- **THEN** `/api/version` reads `version` from `server/package.json`

#### Scenario: Health check is unchanged

- **WHEN** a client requests `/health-check`
- **THEN** the body stays `{ "status": "ready" }` and no build information is added

### Requirement: Authenticated changelog endpoint

Every app server SHALL expose `GET /api/changelog` to signed-in users. It SHALL return the app's released versions, newest first, each as `{ version, body }`, parsed from the `CHANGELOG.md` shipped in the image. When `CHANGELOG_PATH` is unset, the server SHALL check an explicitly configured path first, then fall back to the server package's `CHANGELOG.md` in either standalone (`server/CHANGELOG.md`) or monorepo (`apps/<app>/server/CHANGELOG.md`) layout.

#### Scenario: Signed-in user

- **WHEN** a signed-in user requests `/api/changelog`
- **THEN** the response is 200 with one entry per `## <version>` heading in the changelog

#### Scenario: Standalone repository layout

- **WHEN** a signed-in user requests `/api/changelog` on a standalone app server with `server/CHANGELOG.md` (and no `apps/<app>/server/CHANGELOG.md`)
- **THEN** the response is 200 with the parsed entries from `server/CHANGELOG.md`

#### Scenario: Anonymous request

- **WHEN** a client without a session requests `/api/changelog`
- **THEN** the response is 401

#### Scenario: Changelog file missing

- **WHEN** the changelog file is absent from the image
- **THEN** the response is 200 with an empty list and the server logs a warning
