import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CreatePersonalAccessTokenResponseBody,
  PersonalAccessTokenSummary,
} from '@ksojecki/platform-shared/contracts';
import { platformResources } from '../i18n/platformResources';
import { AccessTokensSection } from './AccessTokensSection';

const { mockListAccessTokens, mockCreateAccessToken, mockRevokeAccessToken } = vi.hoisted(() => ({
  mockListAccessTokens: vi.fn<() => Promise<PersonalAccessTokenSummary[]>>(),
  mockCreateAccessToken:
    vi.fn<
      (payload: {
        name: string;
        scopes: ('read' | 'write')[];
        expiresInDays?: number;
      }) => Promise<CreatePersonalAccessTokenResponseBody>
    >(),
  mockRevokeAccessToken: vi.fn<(id: string) => Promise<void>>(),
}));

vi.mock('./accessTokensApi', () => ({
  listAccessTokens: mockListAccessTokens,
  createAccessToken: mockCreateAccessToken,
  revokeAccessToken: mockRevokeAccessToken,
}));

async function renderSection() {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
    lng: 'en',
    resources: {
      en: {
        account: platformResources.en.account,
        common: platformResources.en.common,
      },
    },
  });

  return render(
    <I18nextProvider i18n={i18n}>
      <AccessTokensSection />
    </I18nextProvider>,
  );
}

describe('AccessTokensSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates a token, shows plaintext once with copy button, and shows only prefix after dismiss', async () => {
    const user = userEvent.setup();
    const plaintext = 'rmpat_abcdefghijklmnopqrstuvwxyz0123456789ABCDE';
    const createdToken: PersonalAccessTokenSummary = {
      id: 'tok-1',
      name: 'recipe import',
      scopes: ['read', 'write'],
      prefix: plaintext.slice(0, 12),
      createdAt: Date.now(),
      expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
      lastUsedAt: null,
      revokedAt: null,
    };

    mockListAccessTokens.mockResolvedValueOnce([]);
    mockCreateAccessToken.mockResolvedValueOnce({ token: createdToken, plaintext });

    await renderSection();
    expect(await screen.findByText('No access tokens yet.')).toBeTruthy();

    expect((screen.getByLabelText('Read') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Write') as HTMLInputElement).checked).toBe(true);

    await user.type(screen.getByLabelText(/Name/), 'recipe import');
    await user.click(screen.getByRole('button', { name: 'Create token' }));

    await waitFor(() => {
      expect(mockCreateAccessToken).toHaveBeenCalledWith({
        name: 'recipe import',
        scopes: ['read', 'write'],
        expiresInDays: 7,
      });
    });

    expect(await screen.findByText(plaintext)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy token' })).toBeTruthy();
    expect(
      screen.getByText('Copy this token now. You will not be able to see it again.'),
    ).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Done' }));

    expect(screen.queryByText(plaintext)).toBeNull();
    expect(screen.getByText('recipe import')).toBeTruthy();
    expect(screen.getByText(`${createdToken.prefix}…`)).toBeTruthy();
  });

  it('confirms revoking a token and marks it revoked without reloading', async () => {
    const user = userEvent.setup();
    const existingToken: PersonalAccessTokenSummary = {
      id: 'tok-2',
      name: 'ci script',
      scopes: ['read'],
      prefix: 'rmpat_123456',
      createdAt: Date.now() - 86_400_000,
      expiresAt: Date.now() + 6 * 86_400_000,
      lastUsedAt: Date.now() - 3600_000,
      revokedAt: null,
    };

    mockListAccessTokens.mockResolvedValueOnce([existingToken]);
    mockRevokeAccessToken.mockResolvedValueOnce(undefined);

    await renderSection();
    expect(await screen.findByText('ci script')).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Revoke' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Revoke access token?')).toBeTruthy();

    await user.click(within(dialog).getByRole('button', { name: 'Revoke token' }));

    await waitFor(() => {
      expect(mockRevokeAccessToken).toHaveBeenCalledWith('tok-2');
    });

    expect(await screen.findByText('Revoked')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull();
  });
});
