# Agent Guide

## Layout

- `packages/{shared,server-platform,web-platform,pages,cli}`: the published `@ksojecki/platform-*` packages. Each has a `README.md` and an `AGENTS.md`.
- `scripts/`: repository checks, the standalone scaffold verification and the release scripts.
- [`docs/releasing.md`](docs/releasing.md): how releases work and how to recover one.
- [`docs/architecture/project-template.md`](docs/architecture/project-template.md) and [ADR 0002](docs/architecture/adr/0002-project-template-strategy.md): what the generator creates and why.
- `openspec/specs/`: behaviour specs (OpenSpec); plan behaviour changes there and keep `pnpm run check:specs` passing.

## Commands

- `pnpm run build`, `typecheck`, `test`, `test:integration`, `lint`, `format`.
- `pnpm run verify` runs every check. `pnpm run verify:standalone` scaffolds and runs an app from the packed tarballs.
- Integration tests and the scaffold health check need `SERVER_PLATFORM_POSTGRES_TEST_URL`, pointing at a disposable PostgreSQL.

## Conventions

- This repository and its history are public. Never add private hostnames, email addresses, runner names, names of private applications or other private data.
- CI runs only on GitHub-hosted runners.
- Write code and documentation in English.
- Every change to a package carries a changeset (`pnpm changeset`, or `pnpm changeset --empty` when nothing ships). All packages share one fixed version.
- Name files and folders for what they hold: no `utils`, `helpers`, `common` or `misc`.
- Never add `oxlint-disable` or `eslint-disable` comments.
- Each test file has exactly one top-level `describe`. Older specs with top-level `test` calls are not yet converted.
- Pin dependency versions exactly in the root manifest and use `workspace:*` between packages (`workspace:^` in `peerDependencies`, so later patches satisfy them).
