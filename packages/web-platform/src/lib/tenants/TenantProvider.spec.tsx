import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TENANT_ERROR_CODES, type TenantSummary } from '@ksojecki/platform-shared/contracts';
import { AuthProvider } from '../auth/AuthProvider';
import { HttpError } from '../http';
import { initPlatformI18n } from '../i18n/initPlatformI18n';
import { platformResources } from '../i18n/platformResources';
import { TenantProvider, useTenant } from './TenantProvider';
import { TenantSwitcher } from './TenantSwitcher';

const PERSONAL: TenantSummary = {
  id: 't-personal',
  kind: 'personal',
  name: 'Personal',
  role: 'owner',
  createdAt: 1,
  updatedAt: 1,
};

const BISTRO: TenantSummary = {
  id: 't-bistro',
  kind: 'shared',
  name: 'Bistro Roma',
  role: 'viewer',
  createdAt: 2,
  updatedAt: 2,
};

function TenantProbe() {
  const { activeTenant, handleTenantError, revokedSpaceName, selectTenant } = useTenant();
  return (
    <div>
      <div data-testid="active-space">{activeTenant?.name ?? 'none'}</div>
      <div data-testid="revoked-space">{revokedSpaceName ?? 'none'}</div>
      <button onClick={() => selectTenant(BISTRO.id)} type="button">
        Switch to Bistro
      </button>
      <button
        onClick={() => {
          handleTenantError(new HttpError('Role required', 403, TENANT_ERROR_CODES.roleRequired));
        }}
        type="button"
      >
        Trigger role error
      </button>
      <button
        onClick={() => {
          handleTenantError(new HttpError('Denied', 403, TENANT_ERROR_CODES.accessDenied));
        }}
        type="button"
      >
        Trigger access denied
      </button>
    </div>
  );
}

describe('TenantProvider and TenantSwitcher', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('defaults to personal space, switches spaces, ignores TENANT_ROLE_REQUIRED, and falls back on TENANT_ACCESS_DENIED', async () => {
    let tenantsResponse = [PERSONAL, BISTRO];
    fetchMock.mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/session') {
        return new Response(
          JSON.stringify({
            authenticated: true,
            user: {
              id: 'u-1',
              email: 'chef@example.com',
              name: 'Chef',
              surname: 'Mario',
              displayName: 'Chef Mario',
              avatarUrl: null,
              role: 'user',
              preferredLanguage: 'en',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/tenants') {
        return new Response(JSON.stringify({ tenants: tenantsResponse }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    const i18n = initPlatformI18n(createInstance(), { lng: 'en', resources: platformResources });
    const user = userEvent.setup();

    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <AuthProvider>
            <TenantProvider>
              <TenantSwitcher settingsTo="/space" />
              <TenantProbe />
            </TenantProvider>
          </AuthProvider>
        </MemoryRouter>
      </I18nextProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('active-space').textContent).toBe('Personal');
    });

    await user.click(screen.getByRole('button', { name: 'Switch to Bistro' }));
    expect(screen.getByTestId('active-space').textContent).toBe('Bistro Roma');

    // Viewer write rejection must NOT switch space
    await user.click(screen.getByRole('button', { name: 'Trigger role error' }));
    expect(screen.getByTestId('active-space').textContent).toBe('Bistro Roma');
    expect(screen.getByTestId('revoked-space').textContent).toBe('none');

    // Revocation refreshes tenants and falls back to personal space
    tenantsResponse = [PERSONAL];
    await act(async () => {
      await user.click(screen.getByRole('button', { name: 'Trigger access denied' }));
    });
    await waitFor(() => {
      expect(screen.getByTestId('active-space').textContent).toBe('Personal');
      expect(screen.getByTestId('revoked-space').textContent).toBe('Bistro Roma');
    });
  });
});
