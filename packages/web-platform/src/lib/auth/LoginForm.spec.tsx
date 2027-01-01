import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { platformResources } from '../i18n/platformResources';
import { LoginForm } from './LoginForm';

const mocks = vi.hoisted(() => ({
  login: vi.fn<(email: string, password: string) => Promise<void>>(),
}));

vi.mock('./AuthProvider', () => ({ useAuth: () => ({ login: mocks.login }) }));

const i18n = createInstance();

beforeEach(async () => {
  vi.resetAllMocks();
  if (!i18n.isInitialized) {
    await i18n.use(initReactI18next).init({
      lng: 'en',
      resources: platformResources,
      interpolation: { escapeValue: false },
    });
  }
});

afterEach(() => cleanup());

function renderForm() {
  const onSuccess = vi.fn<() => void>();
  const user = userEvent.setup();
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <LoginForm onSuccess={onSuccess} />
      </MemoryRouter>
    </I18nextProvider>,
  );
  return {
    user,
    onSuccess,
    email: screen.getByRole('textbox', { name: 'Email' }),
    password: screen.getByLabelText('Password'),
  };
}

describe('LoginForm', () => {
  it('gives both credentials visible labels without relying on placeholders', () => {
    const { email, password } = renderForm();

    expect(screen.getByText('Email', { selector: 'label' }).getAttribute('for')).toBe(email.id);
    expect(screen.getByText('Password', { selector: 'label' }).getAttribute('for')).toBe(
      password.id,
    );
    expect(email.getAttribute('autocomplete')).toBe('email');
    expect(password.getAttribute('autocomplete')).toBe('current-password');
  });

  it('exposes a failed sign-in as an alert described by both editable fields', async () => {
    mocks.login.mockRejectedValue(new Error('Invalid email or password.'));
    const { user, email, password, onSuccess } = renderForm();

    expect(screen.queryByRole('alert')).toBeNull();
    expect(email.hasAttribute('aria-describedby')).toBe(false);
    expect(password.hasAttribute('aria-describedby')).toBe(false);

    await user.type(email, 'reader@example.test');
    await user.type(password, 'wrong-password');
    await user.keyboard('{Enter}');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Invalid email or password.');
    expect(email.getAttribute('aria-describedby')).toBe(alert.id);
    expect(password.getAttribute('aria-describedby')).toBe(alert.id);
    expect(document.activeElement).toBe(password);
    expect((email as HTMLInputElement).value).toBe('reader@example.test');
    expect((password as HTMLInputElement).value).toBe('wrong-password');
    expect(onSuccess).not.toHaveBeenCalled();

    await user.type(password, '-corrected');
    expect((password as HTMLInputElement).value).toBe('wrong-password-corrected');
  });

  it('renews an identical failure on retry and removes stale feedback after success', async () => {
    mocks.login.mockRejectedValue(new Error('Invalid email or password.'));
    const { user, email, password, onSuccess } = renderForm();
    await user.type(email, 'reader@example.test');
    await user.type(password, 'wrong-password');
    await user.keyboard('{Enter}');
    const firstAlert = await screen.findByRole('alert');

    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(mocks.login).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('alert')).not.toBe(firstAlert);
    });
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    mocks.login.mockResolvedValue(undefined);
    await user.clear(password);
    await user.type(password, 'corrected-password{Enter}');

    await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
    expect(mocks.login).toHaveBeenLastCalledWith('reader@example.test', 'corrected-password');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(email.hasAttribute('aria-describedby')).toBe(false);
    expect(password.hasAttribute('aria-describedby')).toBe(false);
  });

  it('keeps local validation messages associated with their fields', async () => {
    const { user, email, password } = renderForm();
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(email.getAttribute('aria-invalid')).toBe('true'));
    expect(password.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(email.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Email is required.',
    );
    expect(
      document.getElementById(password.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Password is required.');
    expect(document.activeElement).toBe(email);
    expect(mocks.login).not.toHaveBeenCalled();
  });
});
