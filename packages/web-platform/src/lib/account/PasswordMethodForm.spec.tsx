import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { platformResources } from '../i18n/platformResources';
import { PasswordMethodForm } from './PasswordMethodForm';

const mocks = vi.hoisted(() => ({
  updatePassword: vi.fn<(input: unknown) => Promise<void>>(),
}));

vi.mock('../auth/authApi', () => ({ updatePassword: mocks.updatePassword }));

const i18n = createInstance();

async function fillPasswordForm(hasCurrentPassword: boolean) {
  if (hasCurrentPassword) {
    fireEvent.change(screen.getByPlaceholderText('Current password'), {
      target: { value: 'current123' },
    });
  }
  fireEvent.change(screen.getByPlaceholderText('New password'), {
    target: { value: 'newpass123' },
  });
  fireEvent.change(screen.getByPlaceholderText('Confirm new password'), {
    target: { value: 'newpass123' },
  });
}

function renderForm(hasPassword: boolean, onSuccess = vi.fn<(message: string) => void>()) {
  render(
    <I18nextProvider i18n={i18n}>
      <PasswordMethodForm
        hasPassword={hasPassword}
        onCancel={vi.fn<() => void>()}
        onSuccess={onSuccess}
      />
    </I18nextProvider>,
  );
  return { onSuccess };
}

async function submitChangeForm() {
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
  return screen.findByRole('dialog', { name: 'Sign out all other sessions?' });
}

describe('PasswordMethodForm', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.updatePassword.mockResolvedValue(undefined);
    if (!i18n.isInitialized) {
      await i18n.use(initReactI18next).init({
        lng: 'en',
        resources: {
          en: { account: platformResources.en.account, auth: platformResources.en.auth },
        },
        interpolation: { escapeValue: false },
      });
    }
  });

  it('asks about signing out other sessions before changing an existing password', async () => {
    renderForm(true);
    await fillPasswordForm(true);

    const dialog = await submitChangeForm();

    expect(within(dialog).getByRole('button', { name: 'Yes' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'No' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(mocks.updatePassword).not.toHaveBeenCalled();
  });

  it('signs out other sessions when the user answers Yes', async () => {
    const { onSuccess } = renderForm(true);
    await fillPasswordForm(true);

    const dialog = await submitChangeForm();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes' }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
    expect(mocks.updatePassword).toHaveBeenCalledOnce();
    expect(mocks.updatePassword).toHaveBeenCalledWith({
      currentPassword: 'current123',
      newPassword: 'newpass123',
      signOutOtherSessions: true,
    });
  });

  it('keeps other sessions when the user answers No', async () => {
    const { onSuccess } = renderForm(true);
    await fillPasswordForm(true);

    const dialog = await submitChangeForm();
    fireEvent.click(within(dialog).getByRole('button', { name: 'No' }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
    expect(mocks.updatePassword).toHaveBeenCalledOnce();
    expect(mocks.updatePassword).toHaveBeenCalledWith({
      currentPassword: 'current123',
      newPassword: 'newpass123',
      signOutOtherSessions: false,
    });
  });

  it('closes the prompt on Cancel without changing the password and keeps the form values', async () => {
    const { onSuccess } = renderForm(true);
    await fillPasswordForm(true);

    const dialog = await submitChangeForm();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(dialog.hasAttribute('open')).toBe(false));
    expect(mocks.updatePassword).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText<HTMLInputElement>('New password').value).toBe('newpass123');
  });

  it('sets a first password without asking about other sessions', async () => {
    const { onSuccess } = renderForm(false);
    await fillPasswordForm(false);

    fireEvent.click(screen.getByRole('button', { name: 'Set password' }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
    expect(screen.queryByRole('dialog', { name: 'Sign out all other sessions?' })).toBeNull();
    expect(mocks.updatePassword).toHaveBeenCalledWith({
      currentPassword: undefined,
      newPassword: 'newpass123',
      signOutOtherSessions: false,
    });
  });
});
