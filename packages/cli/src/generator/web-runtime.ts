import type { NormalizedOptions } from './shared.ts';

export function createWebViteConfig(options: NormalizedOptions): string {
  return `/// <reference types='vitest' />
import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { webViteConfig } from '@ksojecki/platform-cli/vite';

export default defineConfig(({ command }) =>
  webViteConfig({
    appRoot: import.meta.dirname,
    command,
    projectId: '${options.name}',
    projectRoot: '${options.projectRoot}',
    plugins: [react(), tailwindcss()],
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./src/test-setup.ts'],
      include: process.env.VITEST_SUITE === 'integration'
        ? ['**/*.integration.spec.{ts,tsx}']
        : ['src/**/*.{spec,test}.{ts,tsx}'],
      exclude: process.env.VITEST_SUITE === 'integration'
        ? configDefaults.exclude
        : [...configDefaults.exclude, '**/*.integration.spec.{ts,tsx}'],
      passWithNoTests: true,
    },
  }),
);
`;
}

export function createEntryClient(): string {
  return `import './app/i18n/i18n';
import { startClient as startPlatformClient } from '@ksojecki/platform-web-platform';
import { AppRoutes } from './app/routes';

export function startClient() {
  startPlatformClient(AppRoutes);
}
`;
}

export function createEntryServer(): string {
  return `import './app/i18n/i18n';
import { renderApp } from '@ksojecki/platform-web-platform/server';
import { AppRoutes } from './app/routes';

export function render(url: string): string {
  return renderApp(url, AppRoutes);
}
`;
}

export function createI18nSetup(options: NormalizedOptions): string {
  return `import i18n from 'i18next';
import { initPlatformI18n, platformResources } from '@ksojecki/platform-web-platform';

const resources = {
  en: {
    ...platformResources.en,
    layout: {
      appName: '${options.displayName}',
      menuHome: 'Home',
      menuAccount: 'Account',
      menuLogin: 'Log in',
      sessionLoading: 'Loading...',
      menuLogout: 'Log out',
      menuSettings: 'Settings',
      menuRegister: 'Register',
      footerText: '${options.displayName}',
    },
    home: {
      badge: 'Generated project',
      title: '${options.displayName}',
      description:
        'This starter project wires the shared backend and frontend platform libraries into a minimal project-local shell. Extend routes, branding, and sections here without copying auth shell code.',
      signedInCta: 'Open account',
      signedOutCta: 'Log in',
      registerCta: 'Register',
      authStateTitle: 'Current auth state',
      authenticatedState: 'Signed in as {{email}}.',
      guestState: 'Guest session.',
    },
    account: {
      ...platformResources.en.account,
      title: '${options.displayName} account',
      welcome: 'Welcome back, {{name}}.',
      fallbackUserName: 'user',
      roleLabel: 'Role',
    },
  },
};

initPlatformI18n(i18n, { resources });

export default i18n;
`;
}
