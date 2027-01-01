import { render, screen } from '@testing-library/react';
import { AccountShell } from './AccountShell';

describe('AccountShell', () => {
  it('renders inside the shared page width container', () => {
    const { container } = render(
      <AccountShell
        roleLabel="Role"
        sections={[
          {
            content: <div>Starter section</div>,
            id: 'starter',
            title: 'Starter',
            description: 'Starter description',
          },
        ]}
        title="Account"
        user={{
          avatarUrl: '/api/users/user-1/avatar?v=1',
          displayName: 'Administrator',
          email: 'ada@example.test',
          id: 'user-1',
          name: 'Administrator',
          role: 'admin',
          surname: '',
          preferredLanguage: 'en',
        }}
        welcomeMessage="Welcome back"
      />,
    );

    expect(screen.getByRole('heading', { name: 'Account' })).toBeTruthy();
    expect(screen.getByText('Administrator')).toBeTruthy();
    expect(screen.getByText('ada@example.test')).toBeTruthy();
    expect(screen.getByText('Role: admin')).toBeTruthy();
    expect(container.querySelector('header img')?.getAttribute('src')).toBe(
      '/api/users/user-1/avatar?v=1',
    );
    expect(screen.getByRole('heading', { name: 'Starter' })).toBeTruthy();
    expect(screen.getByText('Starter description')).toBeTruthy();
    expect(screen.getByText('Starter section')).toBeTruthy();
    expect(container.querySelector('section')?.className).not.toContain('rounded-box');
    expect(container.querySelector('.divider')).toBeTruthy();

    expect(screen.queryByRole('main')).toBeNull();
    const pageContainer = screen.getByRole('heading', { name: 'Account' }).closest('.max-w-5xl');

    expect(pageContainer?.classList.contains('mx-auto')).toBe(true);
  });
});
