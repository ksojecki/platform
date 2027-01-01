# `packages/web-platform`

This library owns shared React behavior for auth, account, and shell UI. Keep project-specific routes and copy in the project app.

## Ownership

- Treat this folder as shared frontend platform code.
- Keep auth and account flows reusable across projects.
- Keep project-specific labels, routes, and feature toggles outside the library.

## Validation

- Run `pnpm exec turbo run test --filter=@ksojecki/platform-web-platform` for behavior changes.
- Run `pnpm exec turbo run build --filter=@ksojecki/platform-web-platform` when you change exported components or hooks.
- Run `pnpm exec turbo run typecheck --filter=@ksojecki/platform-web-platform` before handoff.
- Run `pnpm run lint` after implementation changes.
- If you change account defaults, run the targeted spec in `src/lib/account/` too.

## Local conventions

- Keep hook and component names specific to their domain.
- Keep auth, account, and shell code in separate folders.
- Reuse existing form and route patterns before adding new ones.
- Keep copy short and project-neutral.
- Consent helpers and the `useConsent` hook stay in `src/lib/consent/`; the UI layer owns dialog state.
- An inline no-flash script breaks under CSP, so ship it as a static file in the app.

## Package outputs

- Inside this repository, Vite and Vitest resolve the package's source through the `@ksojecki/platform-source` condition.
- The build emits JavaScript and declarations under `dist/`, which the published manifest points at.
- Add an entry point to the manifest only when the build emits the referenced files.
