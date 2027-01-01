import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { platformResources } from '../i18n/platformResources';
import { AuthProvider } from './AuthProvider';
import { LoginPage } from './LoginPage';
import { RegisterPage } from './RegisterPage';
import { RequireAuth } from './RequireAuth';

const i18n = createInstance();
const fetchMock = vi.fn<typeof fetch>();
const session = { user: { id: 'reader', email: 'reader@example.test' } };
const next = '/transactions?month=2026-11&search=a%2Bb';
let signedIn = false;
let providers: string[] = [];

beforeEach(async () => {
  if (!i18n.isInitialized) {
    await i18n
      .use(initReactI18next)
      .init({ lng: 'en', resources: platformResources, interpolation: { escapeValue: false } });
  }

  signedIn = false;
  providers = [];
  fetchMock.mockReset().mockImplementation((input) => {
    switch (input) {
      case '/api/auth/session':
        return Promise.resolve(
          signedIn ? Response.json(session) : new Response(null, { status: 401 }),
        );
      case '/api/auth/oauth/available-providers':
        return Promise.resolve(Response.json({ providers }));
      case '/api/auth/oauth/authorize/pocketid':
        return Promise.resolve(
          Response.json({ authorizationUrl: '#pocket-id', state: 'state-id' }),
        );
      case '/api/auth/login':
      case '/api/auth/register':
        signedIn = true;
        return Promise.resolve(Response.json(session));
      default:
        throw new Error('Unexpected request: ' + String(input));
    }
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

function CurrentUrl() {
  const { pathname, search } = useLocation();
  return <output aria-label="Current route">{pathname + search}</output>;
}

function renderRoutes(initialEntry: string, registrationEnabled = true) {
  const user = userEvent.setup();
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AuthProvider>
          <Routes>
            <Route
              path="/login"
              element={
                <LoginPage
                  brandLabel="Demo"
                  postLoginRedirectTo="/account"
                  registerTo="/register"
                  registrationEnabled={registrationEnabled}
                />
              }
            />
            <Route
              path="/register"
              element={
                <RegisterPage
                  authenticatedRedirectTo="/account"
                  brandLabel="Demo"
                  disabledRedirectTo="/"
                  registrationEnabled={registrationEnabled}
                />
              }
            />
            <Route
              path="/transactions"
              element={
                <RequireAuth>
                  <p>Private transactions</p>
                </RequireAuth>
              }
            />
            <Route path="/account" element={<p>Account page</p>} />
            <Route path="/" element={<p>Home</p>} />
          </Routes>
          <CurrentUrl />
        </AuthProvider>
      </MemoryRouter>
    </I18nextProvider>,
  );
  return user;
}

async function submitPassword(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText('Email'), 'reader@example.test');
  await user.type(screen.getByLabelText('Password'), 'test-password');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('standalone auth pages', () => {
  it('returns a protected guest to the original path and query after password sign-in', async () => {
    const user = renderRoutes(next);

    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.getByLabelText('Current route')).toHaveTextContent(
      '/login?next=%2Ftransactions%3Fmonth%3D2026-11%26search%3Da%252Bb',
    );
    expect(screen.queryByText('Private transactions')).not.toBeInTheDocument();

    await submitPassword(user);

    expect(await screen.findByText('Private transactions')).toBeVisible();
    expect(screen.getByLabelText('Current route')).toHaveTextContent(next);
  });

  it('falls back to the app route instead of following an unsafe next after sign-in', async () => {
    const user = renderRoutes('/login?next=%2F%09%5Cforeign.example');

    await submitPassword(user);

    expect(await screen.findByText('Account page')).toBeVisible();
  });

  it('redirects a signed-in visitor without showing the login form', async () => {
    signedIn = true;
    renderRoutes('/login?next=' + encodeURIComponent(next));

    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    expect(await screen.findByText('Private transactions')).toBeVisible();
    expect(screen.getByLabelText('Current route')).toHaveTextContent(next);
  });

  it('renders no provider divider or registration link when neither option is available', async () => {
    renderRoutes('/login', false);

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible();
    expect(screen.queryByText('or')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Create account' })).not.toBeInTheDocument();
  });

  it('keeps next when switching between login and registration and labels registration fields', async () => {
    providers = ['pocketid'];
    const user = renderRoutes('/login?next=' + encodeURIComponent(next));

    await user.click(await screen.findByRole('link', { name: 'Create account' }));

    expect(await screen.findByRole('heading', { name: 'Create account' })).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Pocket ID' })).toBeVisible();
    expect(screen.getByLabelText('First name')).toBeVisible();
    expect(screen.getByLabelText('Last name')).toBeVisible();
    expect(screen.getByLabelText('Email')).toBeVisible();
    expect(screen.getByLabelText('Password')).toBeVisible();

    await user.click(screen.getByRole('link', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible();
    const url = screen.getByLabelText('Current route').textContent ?? '';
    expect(new URL(url, 'https://app.invalid').searchParams.get('next')).toBe(next);
  });

  it('returns to next after registering with a password', async () => {
    const user = renderRoutes('/register?next=' + encodeURIComponent(next));

    await user.type(await screen.findByLabelText('First name'), 'Ada');
    await user.type(screen.getByLabelText('Last name'), 'Reader');
    await user.type(screen.getByLabelText('Email'), 'reader@example.test');
    await user.type(screen.getByLabelText('Password'), 'test-password');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Private transactions')).toBeVisible();
    expect(screen.getByLabelText('Current route')).toHaveTextContent(next);
  });

  it.each(['/login', '/register'])(
    'shows the brand, heading, OAuth button, divider and form in order on %s',
    async (path) => {
      providers = ['pocketid'];
      const user = renderRoutes(path + '?next=' + encodeURIComponent(next));
      const button = await screen.findByRole('button', { name: 'Pocket ID' });
      const order = [
        screen.getByText('Demo'),
        screen.getByRole('heading', { level: 1 }),
        button,
        screen.getByText('or'),
        screen.getByLabelText('Email'),
      ];
      order.slice(1).forEach((element, index) => {
        expect(order[index]?.compareDocumentPosition(element)).toBe(
          Node.DOCUMENT_POSITION_FOLLOWING,
        );
      });

      await user.click(button);

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/auth/oauth/authorize/pocketid',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ redirectTo: next }) }),
      );
      expect(window.location.hash).toBe('#pocket-id');
    },
  );
});
