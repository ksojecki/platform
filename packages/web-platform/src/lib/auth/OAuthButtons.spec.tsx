import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import type * as AuthApi from './authApi';
import { OAuthButtons, useAvailableOAuthProviders } from './OAuthButtons';
import { storeOAuthState } from './storage';

const mocks = vi.hoisted(() => ({
  initiateOAuth: vi.fn<typeof AuthApi.initiateOAuth>(),
  loadAvailableOAuthProviders: vi.fn<typeof AuthApi.loadAvailableOAuthProviders>(),
}));

vi.mock('./authApi', () => mocks);
vi.mock('./storage', () => ({ storeOAuthState: vi.fn<() => void>() }));

const i18n = createInstance();

function TestButtons() {
  const providers = useAvailableOAuthProviders();
  return <OAuthButtons providers={providers} redirectTo="/transactions?month=2026-11" />;
}

beforeEach(async () => {
  vi.clearAllMocks();
  if (!i18n.isInitialized) {
    await i18n.use(initReactI18next).init({
      lng: 'en',
      resources: { en: { auth: { unexpectedError: 'Unexpected error' } } },
      interpolation: { escapeValue: false },
    });
  }
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('OAuthButtons', () => {
  it('renders only providers reported by the server after loading', async () => {
    mocks.loadAvailableOAuthProviders.mockResolvedValue(['google']);
    render(
      <I18nextProvider i18n={i18n}>
        <TestButtons />
      </I18nextProvider>,
    );

    expect(screen.queryByRole('button')).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Google' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Apple' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Facebook' })).toBeNull();
  });

  it('renders the Pocket ID button when the server offers it', async () => {
    mocks.loadAvailableOAuthProviders.mockResolvedValue(['pocketid']);
    render(
      <I18nextProvider i18n={i18n}>
        <TestButtons />
      </I18nextProvider>,
    );

    await waitFor(() => expect(screen.getByRole('button', { name: 'Pocket ID' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Google' })).toBeNull();
  });

  it('passes the path and query to OAuth authorization before opening the provider', async () => {
    mocks.loadAvailableOAuthProviders.mockResolvedValue(['pocketid']);
    mocks.initiateOAuth.mockResolvedValue({ authorizationUrl: '#pocket-id', state: 'state-id' });
    const user = userEvent.setup();
    render(
      <I18nextProvider i18n={i18n}>
        <TestButtons />
      </I18nextProvider>,
    );

    await user.click(await screen.findByRole('button', { name: 'Pocket ID' }));

    expect(mocks.initiateOAuth).toHaveBeenCalledWith('pocketid', '/transactions?month=2026-11');
    expect(storeOAuthState).toHaveBeenCalledWith('state-id');
    expect(window.location.hash).toBe('#pocket-id');
  });

  it('fails closed when provider availability cannot be loaded', async () => {
    mocks.loadAvailableOAuthProviders.mockRejectedValue(new Error('offline'));
    render(
      <I18nextProvider i18n={i18n}>
        <TestButtons />
      </I18nextProvider>,
    );

    await waitFor(() => expect(mocks.loadAvailableOAuthProviders).toHaveBeenCalledOnce());
    expect(screen.queryByRole('button')).toBeNull();
  });
});
