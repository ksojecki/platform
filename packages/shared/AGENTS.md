# `packages/shared`

This library owns shared DTOs and workspace configuration helpers. Keep project-specific code out of it.

## Ownership

- Treat this folder as platform code for every consuming application.
- Keep exports stable. Changes here can affect backend and frontend code at once.
- Move project-only logic to the consuming project or a library in that project.

## Validation

- Run `pnpm exec turbo run test --filter=@ksojecki/platform-shared` for behavior changes.
- Run `pnpm exec turbo run build --filter=@ksojecki/platform-shared` when you change exported types or runtime helpers.
- Run `pnpm exec turbo run typecheck --filter=@ksojecki/platform-shared` before handoff.
- Run `pnpm run lint` when you touch implementation code.

## Local conventions

- Keep files small and domain-specific.
- Keep DTOs in `src/lib/*.dto.ts`.
- Keep workspace config helpers in `src/lib/workspaceConfig.ts`.
- Update import sites when you rename or move exports.
- Keep prose in comments and docs direct and short.
