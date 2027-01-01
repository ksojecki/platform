# @ksojecki/platform-web-platform

Shared React library for cross-project web flows.

It contains the account, auth, and shell pieces that projects compose into their own routes and branding.

Vite and Vitest resolve runtime imports from `src/` through the `@ksojecki/platform-source` condition. The package build emits declaration files under its local `dist/` directory for type consumers.

Mount the exported `LanguageSynchronizer` inside `AuthProvider` when an app should restore a signed-in user's preferred language. It uses the app's active i18next instance, defaults guests or users without a preference to English, and keeps the document language in sync with language changes.

## Tests

Run `await import('@ksojecki/platform-web-platform/test-setup')` in a Vitest setup file, before Testing Library loads. It makes `render()` from `@testing-library/react` wrap the UI in `PlatformPurposeUIProvider`. Do not list it in `setupFiles`: Vitest resolves that without Vite, so inside the monorepo it would load `dist/` instead of source. It needs `vitest` and `@testing-library/react`.

## Consent

- `readStoredConsent` and `storeConsent` (in `src/lib/consent/consentPreference.ts`) persist the RUM decision as `{ v: 1, rum, at }` under a key the app chooses. Missing, corrupt or unknown-version values mean undecided.
- `useConsent(storageKey)` returns `{ choice, accept, reject, withdraw }`, where `choice` is `'undecided' | 'accepted' | 'rejected'`. It drives `window.dtrum` (`enable()` on accept and on mount when accepted, `disable()` on withdraw). The agent must load in opt-in mode, so it records nothing until enabled.

## Responsibilities

- Provide auth pages, hooks, and client-side auth state
- Provide shared account page composition
- Synchronize the active app language with the signed-in user's preference
- Provide shared shell and navigation building blocks
- Keep common frontend flows aligned across projects

## Key paths

- `src/lib/auth/`
- `src/lib/account/`
- `src/lib/shell/`
- `src/lib/auth/OAuthCallbackPage.tsx`
- `src/lib/shell/PublicLayout.tsx` (the purpose-ui `PublicLayout` plus `<html lang>`), `src/lib/shell/AccountControls.tsx`, `src/lib/shell/AccountLayout.tsx`; `Navbar` and `PlatformFooter` are re-exported from `@ksojecki/purpose-ui/layout`
- `src/index.ts`

## Related Docs

- [Library agents](./AGENTS.md)
- [Root AGENTS](../../AGENTS.md)
- [delivery loop skill](../../.agents/skills/agent-delivery-loop/SKILL.md)
- [Workspace development](../../docs/operations/workspace-development.md)
