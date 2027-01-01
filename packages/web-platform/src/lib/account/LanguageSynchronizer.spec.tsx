import { act, cleanup, render, waitFor } from '@testing-library/react';
import { createInstance, type i18n as I18nInstance } from 'i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import type * as AuthProvider from '../auth/AuthProvider';
import { LanguageSynchronizer } from './LanguageSynchronizer';

const mocks = vi.hoisted(() => ({ useAuth: vi.fn<typeof AuthProvider.useAuth>() }));

vi.mock('../auth/AuthProvider', () => ({ useAuth: mocks.useAuth }));

async function createI18n(language: 'en' | 'pl' = 'en') {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    lng: language,
    fallbackLng: 'en',
    resources: {
      en: { layout: {} },
      pl: { layout: {} },
    },
  });
  return i18n;
}

function renderSynchronizer(i18n: I18nInstance) {
  return render(
    <I18nextProvider i18n={i18n}>
      <LanguageSynchronizer />
    </I18nextProvider>,
  );
}

function authState(status: 'authenticated' | 'guest', preferredLanguage: 'en' | 'pl') {
  return {
    user:
      status === 'authenticated'
        ? {
            id: 'user-1',
            avatarUrl: null,
            email: 'user@example.test',
            name: 'Test',
            surname: 'User',
            displayName: 'Test User',
            role: 'user' as const,
            preferredLanguage,
          }
        : null,
    status,
    login: async () => undefined,
    logout: async () => undefined,
    refreshSession: async () => undefined,
  };
}

afterEach(() => {
  cleanup();
  mocks.useAuth.mockReset();
});

describe('LanguageSynchronizer', () => {
  it('restores the authenticated user language and updates document language', async () => {
    const i18n = await createI18n();
    mocks.useAuth.mockReturnValue(authState('authenticated', 'pl'));

    renderSynchronizer(i18n);

    await waitFor(() => {
      expect(i18n.language).toBe('pl');
      expect(document.documentElement.lang).toBe('pl');
    });
  });

  it('returns guests to English', async () => {
    const i18n = await createI18n('pl');
    mocks.useAuth.mockReturnValue(authState('guest', 'en'));

    renderSynchronizer(i18n);

    await waitFor(() => {
      expect(i18n.language).toBe('en');
      expect(document.documentElement.lang).toBe('en');
    });
  });

  it('tracks a local language change without restoring the old preference', async () => {
    const i18n = await createI18n();
    mocks.useAuth.mockReturnValue(authState('authenticated', 'en'));
    const changeLanguage = vi.spyOn(i18n, 'changeLanguage');
    const removeListener = vi.spyOn(i18n, 'off');
    const { unmount } = renderSynchronizer(i18n);
    await waitFor(() => expect(document.documentElement.lang).toBe('en'));

    await act(async () => i18n.changeLanguage('pl'));

    expect(i18n.language).toBe('pl');
    expect(document.documentElement.lang).toBe('pl');
    expect(changeLanguage).toHaveBeenCalledTimes(1);
    unmount();
    expect(removeListener).toHaveBeenCalledWith('languageChanged', expect.any(Function));
  });

  it('restores the preference when the active i18next instance changes', async () => {
    const firstI18n = await createI18n();
    const nextI18n = await createI18n();
    mocks.useAuth.mockReturnValue(authState('authenticated', 'pl'));
    const removeListener = vi.spyOn(firstI18n, 'off');
    const { rerender } = renderSynchronizer(firstI18n);

    await waitFor(() => expect(firstI18n.language).toBe('pl'));
    rerender(
      <I18nextProvider i18n={nextI18n}>
        <LanguageSynchronizer />
      </I18nextProvider>,
    );

    await waitFor(() => {
      expect(nextI18n.language).toBe('pl');
      expect(document.documentElement.lang).toBe('pl');
    });
    expect(removeListener).toHaveBeenCalledWith('languageChanged', expect.any(Function));
  });
});
