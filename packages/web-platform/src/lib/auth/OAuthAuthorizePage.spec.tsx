import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { platformResources } from '../i18n/platformResources';
import { OAuthAuthorizePage } from './OAuthAuthorizePage';

const testI18n = createInstance();

beforeEach(async () => {
  vi.restoreAllMocks();
  if (!testI18n.isInitialized) {
    await testI18n.use(initReactI18next).init({
      lng: 'en',
      resources: platformResources,
    });
  }
});

afterEach(() => {
  cleanup();
});

function renderPage(search: string, onRedirect = vi.fn<(url: string) => void>()) {
  return {
    onRedirect,
    ...render(
      <I18nextProvider i18n={testI18n}>
        <MemoryRouter initialEntries={[`/oauth/authorize${search}`]}>
          <OAuthAuthorizePage onRedirect={onRedirect} />
        </MemoryRouter>
      </I18nextProvider>,
    ),
  };
}

describe('OAuthAuthorizePage', () => {
  it('shows client name, redirect host, and scopes, and redirects on approve', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            clientId: 'oac_1',
            clientName: 'Claude',
            redirectUri: 'https://claude.ai/api/mcp/auth_callback',
            redirectHost: 'claude.ai',
            scopes: ['read', 'write'],
            state: 'st-1',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            redirectTo: 'https://claude.ai/api/mcp/auth_callback?code=abc&state=st-1',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );

    const { onRedirect } = renderPage(
      '?client_id=oac_1&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback&response_type=code&code_challenge=abc&code_challenge_method=S256&scope=read+write&state=st-1',
    );

    expect(await screen.findByText('Claude')).toBeInTheDocument();
    expect(screen.getByText('claude.ai')).toBeInTheDocument();
    expect(screen.getByText('Read')).toBeInTheDocument();
    expect(screen.getByText('Write')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() => {
      expect(onRedirect).toHaveBeenCalledWith(
        'https://claude.ai/api/mcp/auth_callback?code=abc&state=st-1',
      );
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows an error without redirecting when client or redirect URI is invalid', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: 'invalid_client',
          error_description: 'Unknown client or redirect URI.',
          canRedirect: false,
        }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      ),
    );

    const { onRedirect } = renderPage('?client_id=unknown&redirect_uri=https%3A%2F%2Fevil.invalid');

    expect(
      await screen.findByText('This application or redirect address is not registered.'),
    ).toBeInTheDocument();
    expect(onRedirect).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });
});
