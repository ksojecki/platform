import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useForm, type FieldErrors, type UseFormRegister } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AVATAR_CONTENT_TYPES,
  AVATAR_MAX_BYTES,
  PROFILE_NAME_MAX_LENGTH,
  type AuthUser,
  type UpdateProfileRequestBody,
} from '@ksojecki/platform-shared/contracts';
import { Button } from '@ksojecki/purpose-ui/actions';
import { Avatar } from '@ksojecki/purpose-ui/data';
import { Alert } from '@ksojecki/purpose-ui/feedback';
import { FileInput, Input } from '@ksojecki/purpose-ui/forms';
import { z } from 'zod';
import { useAuth, useUpdateAuthUser } from '../auth/AuthProvider';
import { deleteJson, patchJson, requestJson } from '../http';

const profileName = z.string().trim().max(PROFILE_NAME_MAX_LENGTH, 'profile.nameTooLong');
const profileSchema = z.object({
  name: profileName,
  surname: profileName,
  displayName: profileName.min(1, 'profile.displayNameRequired'),
}) satisfies z.ZodType<UpdateProfileRequestBody>;

const PROFILE_FIELDS = ['name', 'surname', 'displayName'] as const;
const AVATAR_PATH = '/api/profile/avatar';

export function ProfileSection() {
  const { user } = useAuth();
  return user === null ? null : <ProfileEditor key={user.id} user={user} />;
}

function ProfileEditor({ user }: { user: AuthUser }) {
  const { t } = useTranslation('account');
  const updateUser = useUpdateAuthUser();
  const [avatarPending, setAvatarPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
    setError,
  } = useForm<UpdateProfileRequestBody>({
    defaultValues: profileNames(user),
    resolver: zodResolver(profileSchema),
  });

  const submit = handleSubmit(async (names) => {
    try {
      const updatedUser = await patchJson<AuthUser>('/api/profile', names);
      updateUser(updatedUser);
      reset(profileNames(updatedUser));
      setSaved(true);
    } catch {
      setError('root', { message: t('profile.saveError') });
    }
  });

  return (
    <div className="space-y-6">
      <ProfileAvatar
        disabled={isSubmitting || avatarPending}
        onPendingChange={setAvatarPending}
        user={user}
      />
      <form
        className="space-y-4"
        onChange={() => setSaved(false)}
        onSubmit={(event) => void submit(event)}
      >
        <ProfileFields
          disabled={isSubmitting || avatarPending}
          errors={errors}
          register={register}
        />
        {errors.root?.message ? <Alert purpose="error">{errors.root.message}</Alert> : null}
        {saved ? <Alert purpose="success">{t('profile.saved')}</Alert> : null}
        <Button disabled={avatarPending} isLoading={isSubmitting} purpose="save" type="submit">
          {t('profile.saveAction')}
        </Button>
      </form>
    </div>
  );
}

function profileNames({ name, surname, displayName }: AuthUser): UpdateProfileRequestBody {
  return { name, surname, displayName };
}

function ProfileFields({
  disabled,
  errors,
  register,
}: {
  disabled: boolean;
  errors: FieldErrors<UpdateProfileRequestBody>;
  register: UseFormRegister<UpdateProfileRequestBody>;
}) {
  const { t } = useTranslation('account');

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {PROFILE_FIELDS.map((field) => {
        const error = errors[field]?.message;
        return (
          <div className={field === 'displayName' ? 'sm:col-span-2' : undefined} key={field}>
            <Input
              {...register(field)}
              aria-required={field === 'displayName' || undefined}
              disabled={disabled}
              error={error ? t(error, { max: PROFILE_NAME_MAX_LENGTH }) : undefined}
              label={t(`profile.${field}`)}
              type="text"
            />
          </div>
        );
      })}
    </div>
  );
}

function uploadAvatar(file: File) {
  return requestJson<AuthUser>(AVATAR_PATH, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });
}

/** FileInput lists its selection until it remounts, so each pick gets a fresh picker that takes focus back once enabled. */
function useFreshPicker(disabled: boolean) {
  const [key, setKey] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    // Only take focus back from the remount, not from wherever the user moved it during the upload.
    const focusLost = document.activeElement === null || document.activeElement === document.body;
    if (key > 0 && refocus.current && !disabled && focusLost) {
      refocus.current = false;
      ref.current?.focus();
    }
  }, [disabled, key]);
  return {
    key,
    ref,
    reset: () => {
      refocus.current = document.activeElement === ref.current;
      setKey((current) => current + 1);
    },
  };
}

function ProfileAvatar({
  disabled,
  onPendingChange,
  user,
}: {
  disabled: boolean;
  onPendingChange: (pending: boolean) => void;
  user: AuthUser;
}) {
  const { t } = useTranslation('account');
  const updateUser = useUpdateAuthUser();
  const [error, setError] = useState<string | undefined>();
  const picker = useFreshPicker(disabled);
  const fileRequirements = t('profile.avatarRequirements', {
    max: AVATAR_MAX_BYTES / (1024 * 1024),
  });

  async function changeAvatar(request: () => Promise<AuthUser>, failureMessage: string) {
    setError(undefined);
    onPendingChange(true);
    try {
      updateUser(await request());
    } catch {
      setError(failureMessage);
    } finally {
      onPendingChange(false);
    }
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    picker.reset();
    if (file === undefined) {
      return;
    }
    if (file.size > AVATAR_MAX_BYTES || !AVATAR_CONTENT_TYPES.some((type) => type === file.type)) {
      setError(fileRequirements);
      return;
    }
    void changeAvatar(() => uploadAvatar(file), t('profile.avatarUploadError'));
  }

  function handleRemove() {
    void changeAvatar(() => deleteJson<AuthUser>(AVATAR_PATH), t('profile.avatarRemoveError'));
  }

  return (
    <div className="flex flex-wrap items-start gap-4">
      <Avatar name={user.displayName} size="lg" src={user.avatarUrl ?? undefined} />
      <div className="min-w-0 flex-1 basis-56 space-y-2">
        <FileInput
          accept={AVATAR_CONTENT_TYPES.join(',')}
          browseText={t('profile.avatarBrowseText')}
          controlSize="sm"
          disabled={disabled}
          dropText={t('profile.avatarDropText')}
          error={error}
          hint={error === fileRequirements ? undefined : fileRequirements}
          key={picker.key}
          label={t('profile.avatarUploadAction')}
          onChange={handleFile}
          ref={picker.ref}
          rejectText={fileRequirements}
          removeLabel={t('profile.avatarClearSelection')}
        />
        {user.avatarUrl !== null ? (
          <Button
            disabled={disabled}
            onClick={handleRemove}
            purpose="dismiss"
            size="sm"
            type="button"
          >
            {t('profile.avatarRemoveAction')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
