import type { NormalizedOptions } from './shared.ts';

export function createWebProjectConfig(): string {
  return `import type { FrontendProjectConfig } from '@ksojecki/platform-web-platform';

export const frontendProjectConfig: FrontendProjectConfig = {
  routes: {
    home: '/',
    account: '/account',
    login: '/login',
    register: '/register',
  },
  auth: {
    postLoginRedirectTo: '/account',
    postRegistrationRedirectTo: '/account',
    oauthAuthenticatedFallbackTo: '/account',
    oauthGuestFallbackTo: '/login',
  },
  registration: {
    enabled: true,
    disabledRedirectTo: '/',
  },
};
`;
}

export function createRoutes(): string {
  return `import { Route, Routes } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  AuthProvider,
  LoginPage,
  OAuthCallbackPage,
  PublicLayout,
  RegisterPage,
  RequireAuth,
} from '@ksojecki/platform-web-platform';
import { AccountPage } from './account/AccountPage';
import { HomePage } from './HomePage';
import { AppLayout } from './layout/AppLayout';
import { frontendProjectConfig } from './projectConfig';

export function AppRoutes() {
  const { auth, registration, routes } = frontendProjectConfig;
  const { t } = useTranslation('layout');
  const brandLabel = t('appName');

  return (
    <AuthProvider>
      <Routes>
        <Route
          element={
            <PublicLayout brandLabel={brandLabel} brandTo={routes.home} footerText={t('footerText')} />
          }
        >
          <Route
            path={routes.login}
            element={
              <LoginPage
                brandLabel={brandLabel}
                postLoginRedirectTo={auth.postLoginRedirectTo}
                registerTo={routes.register}
                registrationEnabled={registration.enabled}
              />
            }
          />
          <Route
            path={routes.register}
            element={
              <RegisterPage
                authenticatedRedirectTo={auth.postRegistrationRedirectTo}
                brandLabel={brandLabel}
                disabledRedirectTo={registration.disabledRedirectTo}
                loginTo={routes.login}
                registrationEnabled={registration.enabled}
              />
            }
          />
        </Route>
        <Route element={<AppLayout />}>
          <Route path={routes.home} element={<HomePage />} />
          <Route
            path="/auth/oauth/callback/:provider"
            element={
              <OAuthCallbackPage
                authenticatedFallbackTo={auth.oauthAuthenticatedFallbackTo}
                guestFallbackTo={auth.oauthGuestFallbackTo}
              />
            }
          />
          <Route
            path={routes.account}
            element={
              <RequireAuth loginTo={routes.login}>
                <AccountPage />
              </RequireAuth>
            }
          />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
`;
}

export function createRoutesSpec(options: NormalizedOptions): string {
  return `import { createPlatformQueryClient } from '@ksojecki/platform-web-platform';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import './i18n/i18n';
import { AppRoutes } from './routes';

describe('AppRoutes', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    );
  });

  it('renders the home page inside the app layout', async () => {
    render(
      <QueryClientProvider client={createPlatformQueryClient()}>
        <MemoryRouter>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: '${options.displayName}' })).toBeInTheDocument();
    expect(await screen.findByText('Guest session.')).toBeInTheDocument();
  });
});
`;
}

export function createHomePage(): string {
  return `import { Section } from '@ksojecki/purpose-ui/layout';
import { Link } from '@ksojecki/purpose-ui/navigation';
import { Paragraph } from '@ksojecki/purpose-ui/typography';
import { PageFrame, useAuth } from '@ksojecki/platform-web-platform';
import { useTranslation } from 'react-i18next';
import { frontendProjectConfig } from './projectConfig';

export function HomePage() {
  const { t } = useTranslation('home');
  const { status, user } = useAuth();

  return (
    <PageFrame title={t('title')}>
      <Section title={t('badge')} description={t('description')}>
        <div className="flex flex-wrap gap-3">
          {status === 'authenticated' ? (
            <Link asButton to={frontendProjectConfig.routes.account}>
              {t('signedInCta')}
            </Link>
          ) : (
            <Link asButton to={frontendProjectConfig.routes.login}>
              {t('signedOutCta')}
            </Link>
          )}
          {frontendProjectConfig.registration.enabled ? (
            <Link asButton to={frontendProjectConfig.routes.register} purpose="neutral">
              {t('registerCta')}
            </Link>
          ) : null}
        </div>
      </Section>

      <Section title={t('authStateTitle')}>
        <Paragraph tone="muted">
          {status === 'authenticated'
            ? t('authenticatedState', {
                email: user?.email ?? 'unknown user',
              })
            : t('guestState')}
        </Paragraph>
      </Section>
    </PageFrame>
  );
}
`;
}

export function createAccountPage(): string {
  return `import { useTranslation } from 'react-i18next';
import {
  AccountShell,
  useAuth,
  useDefaultAccountSections,
} from '@ksojecki/platform-web-platform';

export function AccountPage() {
  const { t } = useTranslation('account');
  const { user } = useAuth();
  const sections = useDefaultAccountSections();

  return (
    <AccountShell
      roleLabel={t('roleLabel')}
      sections={sections}
      title={t('title')}
      user={user}
      welcomeMessage={t('welcome', {
        name: user?.displayName ?? t('fallbackUserName'),
      })}
    />
  );
}
`;
}

export function createAppLayout(): string {
  return `import { useTranslation } from 'react-i18next';
import {
  AccountLayout,
  type PlatformNavigationItem,
} from '@ksojecki/platform-web-platform';
import { frontendProjectConfig } from '../projectConfig';

export function AppLayout() {
  const { t } = useTranslation('layout');
  const navigationItems: PlatformNavigationItem[] = [
    {
      label: t('menuHome'),
      to: frontendProjectConfig.routes.home,
    },
  ];

  return (
    <AccountLayout
      accountTo={frontendProjectConfig.routes.account}
      brandLabel={t('appName')}
      brandTo={frontendProjectConfig.routes.home}
      footerText={t('footerText')}
      items={navigationItems}
      loginTo={frontendProjectConfig.routes.login}
      registerTo={frontendProjectConfig.routes.register}
      registrationEnabled={frontendProjectConfig.registration.enabled}
      showGuestRegisterLink
      wrapperClassName="min-h-screen bg-base-200"
    />
  );
}
`;
}
