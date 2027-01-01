import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import {
  AVATAR_MAX_BYTES,
  PROFILE_NAME_MAX_LENGTH,
  type AuthUser,
} from '@ksojecki/platform-shared/contracts';
import { AuthProvider, useAuth } from '../auth/AuthProvider';
import { platformResources } from '../i18n/platformResources';
import { AccountShell } from './AccountShell';
import { ProfileSection } from './ProfileSection';

const user: AuthUser = {
  avatarUrl: null,
  displayName: 'Ada Lovelace',
  email: 'ada@example.test',
  id: 'user-1',
  name: 'Ada',
  preferredLanguage: 'en',
  role: 'user',
  surname: 'Lovelace',
};
const avatarUrl = '/api/users/user-1/avatar?v=2';
const fetchMock = vi.fn<typeof fetch>();

function ProfileHarness() {
  const { user: currentUser } = useAuth();
  return (
    <AccountShell
      roleLabel="Role"
      sections={[{ id: 'profile', content: <ProfileSection />, title: 'Profile' }]}
      title="Account"
      user={currentUser}
      welcomeMessage="Welcome back"
    />
  );
}

async function renderProfile(currentUser = user) {
  fetchMock.mockResolvedValueOnce(Response.json({ user: currentUser }));
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    lng: 'en',
    resources: platformResources,
  });
  const result = render(
    <I18nextProvider i18n={i18n}>
      <AuthProvider>
        <ProfileHarness />
      </AuthProvider>
    </I18nextProvider>,
  );
  await screen.findByRole('textbox', { name: 'Display name' });
  return result;
}

function pickPhoto(file: File) {
  const input = screen.getByLabelText('Upload photo');
  input.focus();
  fireEvent.change(input, { target: { files: [file] } });
}

function saveNames() {
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
}

describe('ProfileSection', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('saves the trimmed names and updates the account header from the returned session user', async () => {
    await renderProfile();
    const names = { name: 'Ada', surname: 'Lovelace', displayName: 'Ada L.' };
    fetchMock.mockResolvedValueOnce(Response.json({ ...user, ...names }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Display name' }), {
      target: { value: ' Ada L. ' },
    });
    saveNames();

    expect(await screen.findByText('Ada L.')).toBeTruthy();
    expect(screen.getByText('Profile saved.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(names),
      credentials: 'include',
    });
    expect(screen.getByRole('textbox', { name: 'Display name' })).toHaveProperty(
      'value',
      'Ada L.',
    );
  });

  it('rejects a blank display name and a too-long first name without sending a request', async () => {
    await renderProfile();
    const displayName = screen.getByRole('textbox', { name: 'Display name' });
    fireEvent.change(displayName, { target: { value: '   ' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'First name' }), {
      target: { value: 'a'.repeat(PROFILE_NAME_MAX_LENGTH + 1) },
    });
    saveNames();

    expect(await screen.findByText('Enter a display name.')).toBeTruthy();
    expect(screen.getByText('Use 60 characters or fewer.')).toBeTruthy();
    expect(displayName.getAttribute('aria-invalid')).toBe('true');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['wrong type', 'image/gif', 1],
    ['oversize', 'image/png', AVATAR_MAX_BYTES + 1],
  ])('rejects a %s photo without replacing the current avatar', async (_reason, type, size) => {
    const { container } = await renderProfile({ ...user, avatarUrl });
    pickPhoto(new File([new Uint8Array(size)], 'photo', { type }));

    const upload = screen.getByLabelText('Upload photo');
    expect(upload.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Choose a JPEG, PNG or WebP file up to 5 MB.')).toBeTruthy();
    expect(container.querySelector('section img')?.getAttribute('src')).toBe(avatarUrl);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports a failed upload and retains the current avatar', async () => {
    const { container } = await renderProfile({ ...user, avatarUrl });
    fetchMock.mockResolvedValueOnce(Response.json({ message: 'Invalid image' }, { status: 415 }));
    pickPhoto(new File(['invalid'], 'photo.png', { type: 'image/png' }));

    expect(await screen.findByText('Could not upload your photo. Try again.')).toBeTruthy();
    expect(container.querySelector('section img')?.getAttribute('src')).toBe(avatarUrl);
  });

  it('leaves focus where the user moved it during an upload', async () => {
    await renderProfile();
    let finishUpload: ((response: Response) => void) | undefined;
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finishUpload = resolve;
      }),
    );
    pickPhoto(new File(['photo'], 'photo.webp', { type: 'image/webp' }));
    const elsewhere = document.createElement('button');
    document.body.append(elsewhere);
    elsewhere.focus();

    finishUpload?.(Response.json({ ...user, avatarUrl }));

    await screen.findByRole('button', { name: 'Remove photo' });
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });

  it('uploads the raw file and falls back to initials everywhere after removal', async () => {
    const { container } = await renderProfile();
    const photo = new File(['photo'], 'photo.webp', { type: 'image/webp' });
    fetchMock.mockResolvedValueOnce(Response.json({ ...user, avatarUrl }));
    pickPhoto(photo);

    const remove = await screen.findByRole('button', { name: 'Remove photo' });
    expect(fetchMock).toHaveBeenLastCalledWith('/api/profile/avatar', {
      method: 'PUT',
      body: photo,
      headers: { 'Content-Type': 'image/webp' },
      credentials: 'include',
    });
    expect(container.querySelectorAll(`img[src="${avatarUrl}"]`)).toHaveLength(2);
    expect(screen.queryByText('photo.webp')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Upload photo')));

    fetchMock.mockResolvedValueOnce(Response.json(user));
    fireEvent.click(remove);

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove photo' })).toBeNull());
    expect(fetchMock).toHaveBeenLastCalledWith('/api/profile/avatar', {
      method: 'DELETE',
      credentials: 'include',
    });
    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(screen.getAllByText('AL')).toHaveLength(2);
  });
});
