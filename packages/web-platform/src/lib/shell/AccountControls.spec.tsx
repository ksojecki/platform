import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { AccountControls, type AccountControlsProps } from './AccountControls';

const mocks = vi.hoisted(() => ({
  logout: vi.fn<() => void>(),
  status: 'guest' as 'loading' | 'guest' | 'authenticated',
  avatarUrl: null as string | null,
}));

vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({
    logout: mocks.logout,
    status: mocks.status,
    user: { displayName: 'Ada', avatarUrl: mocks.avatarUrl },
  }),
}));

const props: AccountControlsProps = {
  accountLabel: 'Account',
  accountTo: '/account',
  loadingLabel: 'Loading',
  loginLabel: 'Log in',
  loginTo: '/login',
  logoutLabel: 'Log out',
  settingsLabel: 'Settings',
};

function CurrentPath() {
  return <span data-testid="current-path">{useLocation().pathname}</span>;
}

afterEach(() => {
  mocks.status = 'guest';
  mocks.avatarUrl = null;
  mocks.logout.mockClear();
  vi.clearAllMocks();
});

function renderControls(extra: Partial<AccountControlsProps> = {}, initialEntry = '/') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AccountControls {...props} {...extra} />
      <CurrentPath />
    </MemoryRouter>,
  );
}

describe('AccountControls', () => {
  it('links guests to the login route from the account dropdown', () => {
    renderControls();

    fireEvent.click(screen.getByRole('button', { name: 'Account' }));
    fireEvent.click(screen.getByRole('link', { hidden: true, name: 'Log in' }));

    expect(screen.getByTestId('current-path').textContent).toBe('/login');
  });

  it('preserves the recipe path and query from a navbar sign-in', () => {
    renderControls({}, '/recipe/42?view=compact');

    const login = screen.getByRole('link', { hidden: true, name: 'Log in' });
    expect(login.getAttribute('href')).toBe('/login?next=%2Frecipe%2F42%3Fview%3Dcompact');
  });

  it('does not record the OAuth callback in the return path', () => {
    renderControls({}, '/auth/oauth/callback/pocketid?state=callback-state');

    const login = screen.getByRole('link', { hidden: true, name: 'Log in' });
    expect(login.getAttribute('href')).toBe('/login');
  });

  it('offers the register link to guests only when enabled', () => {
    renderControls({
      registerLabel: 'Register',
      registerTo: '/register',
      registrationEnabled: true,
      showGuestRegisterLink: true,
    });

    expect(screen.getByRole('link', { hidden: true, name: 'Register' }).getAttribute('href')).toBe(
      '/register',
    );
  });

  it('shows a disabled loading entry while the session loads', () => {
    mocks.status = 'loading';
    renderControls();

    expect((screen.getByRole('button', { name: 'Loading' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('opens a dropdown named after the user with settings and logout', () => {
    mocks.status = 'authenticated';
    renderControls();

    const account = screen.getByRole('button', { name: 'Ada' });
    expect(account.querySelector('[aria-hidden="true"]')?.textContent).toBe('A');
    fireEvent.click(account);
    fireEvent.click(screen.getByRole('link', { hidden: true, name: 'Settings' }));
    expect(screen.getByTestId('current-path').textContent).toBe('/account');

    fireEvent.click(screen.getByRole('button', { hidden: true, name: 'Log out' }));
    expect(mocks.logout).toHaveBeenCalledTimes(1);
  });

  it('uses the profile image without changing the accessible button name', () => {
    mocks.status = 'authenticated';
    mocks.avatarUrl = '/api/users/ada/avatar?v=1';
    renderControls();

    const account = screen.getByRole('button', { name: 'Ada' });
    expect(account.querySelector('img')?.getAttribute('src')).toBe(mocks.avatarUrl);
    expect(screen.getByText('Ada').classList.contains('hidden')).toBe(true);
    expect(screen.getByText('Ada').classList.contains('sm:inline')).toBe(true);
  });
});
