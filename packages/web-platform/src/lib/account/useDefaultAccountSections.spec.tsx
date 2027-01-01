import { render, screen } from '@testing-library/react';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { createInstance } from 'i18next';
import type { OAuthProviderType } from '@ksojecki/platform-shared';
import { platformResources } from '../i18n/platformResources';
import { AccountShell } from './AccountShell';
import type { UseAuthenticationMethodsResult } from './useAuthenticationMethods';
import type { AccountSection } from './types';
import { useDefaultAccountSections } from './useDefaultAccountSections';

const { mockUseAuthenticationMethods } = vi.hoisted(() => ({
  mockUseAuthenticationMethods: vi.fn<() => UseAuthenticationMethodsResult>(),
}));

vi.mock('./useAuthenticationMethods', () => ({
  useAuthenticationMethods: mockUseAuthenticationMethods,
}));

vi.mock('./ProfileSection', () => ({
  ProfileSection: () => <div>Profile form</div>,
}));

vi.mock('./AccessTokensSection', () => ({
  AccessTokensSection: () => <div>Access tokens panel</div>,
}));

function DefaultAccountSectionsHarness({
  extraSections = [],
}: {
  extraSections?: AccountSection[];
}) {
  const sections = useDefaultAccountSections(extraSections);

  return (
    <AccountShell
      roleLabel="Role"
      sections={sections}
      title="Account"
      user={null}
      welcomeMessage="Welcome back"
    />
  );
}

async function renderSections() {
  vi.clearAllMocks();
  mockUseAuthenticationMethods.mockReturnValue({
    connectOAuthProvider: vi.fn<(provider: OAuthProviderType) => Promise<void>>(),
    disconnectOAuthProvider: vi.fn<(provider: OAuthProviderType) => Promise<void>>(),
    methods: [
      { type: 'password', connected: true, canDisconnect: false },
      {
        type: 'oauth',
        provider: 'google',
        connected: true,
        canDisconnect: false,
      },
      {
        type: 'oauth',
        provider: 'apple',
        connected: false,
        canDisconnect: false,
      },
      {
        type: 'oauth',
        provider: 'facebook',
        connected: false,
        canDisconnect: false,
      },
      {
        type: 'oauth',
        provider: 'pocketid',
        connected: true,
        canDisconnect: true,
      },
    ],
    pendingMethod: null,
    refreshAuthenticationMethods: vi.fn<() => Promise<void>>(),
  });
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false,
    },
    lng: 'en',
    resources: {
      en: {
        account: platformResources.en.account,
        layout: {
          languageEnglish: 'EN',
          languageLabel: 'Language',
          languagePolish: 'PL',
        },
      },
    },
  });

  return render(
    <I18nextProvider i18n={i18n}>
      <DefaultAccountSectionsHarness
        extraSections={[
          {
            content: <div>Project extra section</div>,
            id: 'project-extra',
            title: 'Project',
          },
        ]}
      />
    </I18nextProvider>,
  );
}

describe('useDefaultAccountSections', () => {
  it('prepends Profile, Sign-in methods, Preferences and Access tokens in that order before extras', async () => {
    const { container } = await renderSections();

    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Profile', 'Sign-in methods', 'Preferences', 'Access tokens', 'Project']);
    expect(screen.getByRole('combobox', { name: 'Language' })).toHaveProperty('value', 'en');
    expect(screen.getByText('Project extra section')).toBeTruthy();
    expect(container.querySelectorAll('.card')).toHaveLength(0);
  });

  it('keeps password editing quiet and reserves the destructive style for disconnecting', async () => {
    await renderSections();

    const changePassword = screen.getByRole('button', { name: 'Change password' });
    const disconnect = screen.getByRole('button', { name: 'Disconnect' });

    expect(changePassword.classList.contains('btn-neutral')).toBe(true);
    expect(changePassword.classList.contains('btn-soft')).toBe(true);
    expect(disconnect.classList.contains('btn-error')).toBe(true);
    expect(
      screen.getAllByRole('button').filter((button) => button.classList.contains('btn-error')),
    ).toEqual([disconnect]);
    expect(screen.getByRole('button', { name: 'Required' })).toHaveProperty('disabled', true);
    expect(
      screen
        .getByText('Pocket ID')
        .parentElement?.parentElement?.querySelector('svg[aria-hidden="true"]'),
    ).toBeTruthy();
  });
});
