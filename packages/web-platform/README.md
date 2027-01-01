# @ksojecki/platform-web-platform

React auth pages, account page, app shell, tenant screens, and client and server rendering for platform applications. It talks to [`@ksojecki/platform-server-platform`](https://github.com/ksojecki/platform/blob/main/packages/server-platform/README.md).

Requires Node.js 26 to build and render on the server.

## Install

```sh
npm install @ksojecki/platform-web-platform @ksojecki/purpose-ui \
  @tanstack/react-query i18next react react-dom react-i18next react-router \
  tailwindcss daisyui
```

`@testing-library/react` and `vitest` are optional peers, needed only for `test-setup`.

## Usage

```tsx
import {
  AuthProvider,
  initPlatformI18n,
  LoginPage,
  platformResources,
  startClient,
} from '@ksojecki/platform-web-platform';
import i18n from 'i18next';
import { Route, Routes } from 'react-router';

initPlatformI18n(i18n, { resources: platformResources });

function AppRoutes() {
  return (
    <AuthProvider>
      <Routes>
        <Route
          path="/login"
          element={
            <LoginPage
              brandLabel="My app"
              postLoginRedirectTo="/"
              registerTo="/register"
              registrationEnabled={false}
            />
          }
        />
      </Routes>
    </AuthProvider>
  );
}

// Renders into #root, hydrating server-rendered markup when present.
startClient(AppRoutes);
```

On the server, render the same routes:

```ts
import { renderApp } from '@ksojecki/platform-web-platform/server';

export const render = (url: string) => renderApp(url, AppRoutes);
```

Styles (Tailwind 4; adjust the `@source` paths to your stylesheet's location):

```css
@import 'tailwindcss';

@plugin "daisyui" {
  themes: false;
}

@import '@ksojecki/purpose-ui/theme.css';
@import '@ksojecki/purpose-ui/themes/generic.css';

@source '../node_modules/@ksojecki/purpose-ui/dist';
@source '../node_modules/@ksojecki/platform-web-platform/dist';
```

## Language

Mount `LanguageSynchronizer` inside `AuthProvider` to restore a signed-in user's preferred language. Guests and users without a preference get English.

## Tests

Call `await import('@ksojecki/platform-web-platform/test-setup')` in a Vitest setup file, before Testing Library loads. `render()` then wraps the UI in `PlatformPurposeUIProvider`. Do not list the path in `setupFiles`: Vitest resolves that without Vite.

## Consent

- `readStoredConsent` and `storeConsent` persist the monitoring (RUM) decision as `{ v: 1, rum, at }` under a key the app chooses. Missing, corrupt or unknown-version values mean undecided.
- `useConsent(storageKey)` returns `{ choice, accept, reject, withdraw }`. It calls `window.dtrum.enable()` and `disable()`, so the agent must load in opt-in mode.

## Links

- [Repository](https://github.com/ksojecki/platform) and [releases](https://github.com/ksojecki/platform/releases)
- [Licence: MIT](https://github.com/ksojecki/platform/blob/main/LICENSE)
