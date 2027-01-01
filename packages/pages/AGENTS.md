# `packages/pages`

Shared page library. Keep project routes and project config out of it.

## Validation

- Run `pnpm exec turbo run test --filter=@ksojecki/platform-pages` for page changes.
- Run `pnpm exec turbo run build --filter=@ksojecki/platform-pages` when you touch runtime code.
- Run `pnpm exec turbo run typecheck --filter=@ksojecki/platform-pages` before handoff.

## Local conventions

- Keep entry points thin; put logic in focused files under `src/<entry>/`.
- UI specs are `*.spec.tsx` and opt into jsdom with `// @vitest-environment jsdom`.
- Keep docs and comments direct.
