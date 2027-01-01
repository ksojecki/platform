import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import type { NavigateFunction } from 'react-router';
import { OAuthCallbackPage } from './OAuthCallbackPage';
import type * as AuthApi from './authApi';
import type { AuthContextValue } from './AuthProvider';
import type * as OAuthStorage from './storage';

const mocks = vi.hoisted(() => ({
  completeOAuthCallback: vi.fn<typeof AuthApi.completeOAuthCallback>(),
  navigate: vi.fn<NavigateFunction>(),
  refreshSession: vi.fn<AuthContextValue['refreshSession']>(),
  retrieveOAuthState: vi.fn<typeof OAuthStorage.retrieveOAuthState>(),
  searchParams: new URLSearchParams('code=test-code&state=test-state'),
}));

vi.mock('react-router', () => ({
  useNavigate: () => mocks.navigate,
  useParams: () => ({ provider: 'google' }),
  useSearchParams: () => [mocks.searchParams],
}));
vi.mock('./AuthProvider', () => ({
  useAuth: () => ({ refreshSession: mocks.refreshSession, status: 'guest' }),
}));
vi.mock('./authApi', () => ({ completeOAuthCallback: mocks.completeOAuthCallback }));
vi.mock('./storage', () => ({ retrieveOAuthState: mocks.retrieveOAuthState }));

const testI18n = createInstance();

beforeEach(async () => {
  vi.clearAllMocks();
  mocks.searchParams = new URLSearchParams('code=test-code&state=test-state');
  mocks.completeOAuthCallback.mockResolvedValue({ redirectTo: '/home', intent: 'login' });
  mocks.refreshSession.mockResolvedValue(undefined);
  mocks.retrieveOAuthState.mockReturnValue({
    state: 'test-state',
  });
  if (!testI18n.isInitialized) {
    await testI18n.use(initReactI18next).init({
      lng: 'en',
      resources: {
        en: {
          auth: {
            oauthCallback: {
              processingTitle: 'Completing sign-in',
              processingDescription: 'Please wait while we finish signing you in.',
              errorTitle: 'Sign-in error',
              backToLogin: 'Back to log in',
              providerError: 'The sign-in provider returned an error: {{error}}',
              missingParameters: 'The sign-in response is missing required information.',
              missingProvider: 'The sign-in provider could not be identified.',
              processingError: 'Could not complete sign-in.',
            },
          },
        },
        pl: {
          auth: {
            oauthCallback: {
              processingTitle: 'Kończenie logowania',
              processingDescription: 'Poczekaj, aż zakończymy logowanie.',
              errorTitle: 'Błąd logowania',
              backToLogin: 'Wróć do logowania',
              providerError: 'Dostawca logowania zwrócił błąd: {{error}}',
              missingParameters: 'W odpowiedzi logowania brakuje wymaganych informacji.',
              missingProvider: 'Nie udało się rozpoznać dostawcy logowania.',
              processingError: 'Nie udało się dokończyć logowania.',
            },
          },
        },
      },
      interpolation: { escapeValue: false },
    });
  } else {
    await testI18n.changeLanguage('en');
  }
});

afterEach(() => cleanup());

describe('OAuthCallbackPage localization', () => {
  it('updates the processing message without running the callback again', async () => {
    render(
      <I18nextProvider i18n={testI18n}>
        <OAuthCallbackPage />
      </I18nextProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Completing sign-in' })).toBeTruthy();
    await waitFor(() => expect(mocks.completeOAuthCallback).toHaveBeenCalledTimes(1));
    await act(async () => testI18n.changeLanguage('pl'));

    expect(screen.getByRole('heading', { name: 'Kończenie logowania' })).toBeTruthy();
    expect(screen.getByText('Poczekaj, aż zakończymy logowanie.')).toBeTruthy();
    expect(mocks.completeOAuthCallback).toHaveBeenCalledTimes(1);
    expect(mocks.refreshSession).toHaveBeenCalledTimes(1);
    expect(mocks.navigate).toHaveBeenCalledTimes(1);
  });

  it('keeps the original English callback copy for apps without callback resources', async () => {
    const fallbackI18n = createInstance();
    await fallbackI18n.use(initReactI18next).init({
      lng: 'en',
      fallbackLng: false,
      resources: {},
    });
    render(
      <I18nextProvider i18n={fallbackI18n}>
        <OAuthCallbackPage />
      </I18nextProvider>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Processing OAuth callback...' }),
    ).toBeTruthy();
    expect(screen.getByText('Please wait while we complete your authentication.')).toBeTruthy();
  });

  it('translates a stored provider error after a language change', async () => {
    mocks.searchParams = new URLSearchParams('error=access_denied');
    render(
      <I18nextProvider i18n={testI18n}>
        <OAuthCallbackPage />
      </I18nextProvider>,
    );

    expect(
      await screen.findByText('The sign-in provider returned an error: access_denied'),
    ).toBeTruthy();
    await act(async () => testI18n.changeLanguage('pl'));

    expect(screen.getByText('Dostawca logowania zwrócił błąd: access_denied')).toBeTruthy();
    expect(mocks.completeOAuthCallback).not.toHaveBeenCalled();
  });
});
