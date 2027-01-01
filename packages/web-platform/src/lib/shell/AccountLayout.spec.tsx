import { fireEvent, render, screen, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { MemoryRouter, useLocation } from 'react-router';
import { AccountLayout, type AccountLayoutProps } from './AccountLayout';

const mocks = vi.hoisted(() => ({
  status: 'guest' as 'loading' | 'guest' | 'authenticated',
}));

vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({
    logout: vi.fn<() => void>(),
    status: mocks.status,
    user: { displayName: 'Ada' },
  }),
}));

const props: AccountLayoutProps = {
  accountTo: '/account',
  brandLabel: 'Demo',
  brandTo: '/',
  footerText: 'Footer',
  items: [
    { label: 'Home', to: '/', visibility: 'always' },
    { label: 'Transactions', to: '/transactions', visibility: 'authenticated' },
  ],
  loginTo: '/login',
};

function CurrentUrl() {
  const { pathname, search } = useLocation();
  return <span data-testid="current-url">{pathname + search}</span>;
}

function renderLayout(initialEntry = '/', overrides: Partial<AccountLayoutProps> = {}) {
  const i18n = createInstance();
  void i18n.use(initReactI18next).init({ lng: 'en', resources: { en: {}, pl: {} } });

  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AccountLayout {...props} {...overrides} />
        <CurrentUrl />
      </MemoryRouter>
    </I18nextProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal('fetch', () => new Promise<Response>(() => undefined));
});

afterEach(() => {
  vi.unstubAllGlobals();
  mocks.status = 'guest';
  vi.clearAllMocks();
  localStorage.clear();
});

describe('AccountLayout', () => {
  it('hides authenticated-only items from guests', () => {
    renderLayout();

    expect(screen.getAllByRole('link', { name: 'Home' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Transactions' })).toBeNull();
  });

  it('shows authenticated-only items to signed-in users', () => {
    mocks.status = 'authenticated';
    renderLayout();

    expect(screen.getAllByRole('link', { name: 'Transactions' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Ada' }).closest('nav')).toBeNull();
  });

  it('ignores the former login prompt query', () => {
    renderLayout('/?login=1');

    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull();
    expect(screen.getByTestId('current-url').textContent).toBe('/?login=1');
  });

  it('links guest sign-in to the standalone route', () => {
    renderLayout();
    fireEvent.click(screen.getByRole('button', { name: 'menuAccount' }));
    const loginLink = screen.getByRole('link', { hidden: true, name: 'menuLogin' });

    expect(loginLink.getAttribute('href')).toBe('/login');
    fireEvent.click(loginLink);
    expect(screen.getByTestId('current-url').textContent).toBe('/login');
  });

  it('keeps account controls separate when navigation items are grouped', () => {
    const { container } = renderLayout('/', {
      items: [
        { group: 'Money', label: 'Home', to: '/' },
        { group: 'Money', label: 'Transactions', to: '/transactions' },
      ],
    });

    const megaMenu = container.querySelector('.megamenu') as HTMLElement;
    expect(megaMenu).not.toBeNull();
    expect(
      within(megaMenu).queryByRole('button', { hidden: true, name: 'languageLabel' }),
    ).toBeNull();
    expect(
      within(megaMenu).queryByRole('button', { hidden: true, name: 'menuAccount' }),
    ).toBeNull();
    expect(screen.getByRole('button', { name: 'menuAccount' }).closest('nav')).toBeNull();
  });

  it('keeps the account control outside flat navigation too', () => {
    renderLayout();

    expect(screen.getByRole('button', { name: 'menuAccount' }).closest('nav')).toBeNull();
    expect(screen.queryByRole('button', { name: 'languageLabel' })).toBeNull();
  });
});
