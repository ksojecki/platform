# Ksojecki platform

TypeScript packages for building Fastify and React applications on PostgreSQL. All five are published to npm under one shared version.

| Package                                                                    | Contents                                                      |
| -------------------------------------------------------------------------- | ------------------------------------------------------------- |
| [`@ksojecki/platform-shared`](packages/shared/README.md)                   | Contracts, types and workspace configuration                  |
| [`@ksojecki/platform-server-platform`](packages/server-platform/README.md) | Fastify runtime, auth, database, logging and telemetry        |
| [`@ksojecki/platform-web-platform`](packages/web-platform/README.md)       | React auth, account and shell UI, client and server rendering |
| [`@ksojecki/platform-pages`](packages/pages/README.md)                     | Content pages: routes and React screens                       |
| [`@ksojecki/platform-cli`](packages/cli/README.md)                         | Project generator and development launcher                    |

## Commands

You need Node.js 26 and pnpm.

```sh
pnpm install
pnpm run build
pnpm run test
pnpm run lint
pnpm run verify              # all checks, including integration tests
pnpm run verify:standalone   # scaffold an app from the packed packages and run it
pnpm changeset               # record a change for the next release
```

PostgreSQL tests are skipped unless `SERVER_PLATFORM_POSTGRES_TEST_URL` points at a disposable database.

## Documentation

- [Project template](docs/architecture/project-template.md) and [ADR 0002](docs/architecture/adr/0002-project-template-strategy.md)
- [Specifications](openspec/specs)
- [Releasing](docs/releasing.md)

## License

[MIT](LICENSE)
