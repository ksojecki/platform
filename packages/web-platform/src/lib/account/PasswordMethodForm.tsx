import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useForm } from 'react-hook-form';
import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@ksojecki/purpose-ui/actions';
import { Alert } from '@ksojecki/purpose-ui/feedback';
import { FormField } from '@ksojecki/purpose-ui/forms';
import { Card } from '@ksojecki/purpose-ui/layout';
import { NativeDialog } from '@ksojecki/purpose-ui/overlays';
import { Heading, Paragraph } from '@ksojecki/purpose-ui/typography';
import { useAuthForm } from '../auth/hooks/useAuthForm';
import { updatePassword } from '../auth/authApi';
import { passwordSchema, type PasswordFormValues } from './passwordSchema';

export interface PasswordMethodFormProps {
  hasPassword: boolean;
  onCancel: () => void;
  onSuccess: (message: string) => Promise<void> | void;
}

/**
 * Form for setting or changing the local password authentication method.
 */
export function PasswordMethodForm({ hasPassword, onCancel, onSuccess }: PasswordMethodFormProps) {
  const { t } = useTranslation('account');
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PasswordFormValues>({
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    },
    resolver: zodResolver(passwordSchema),
  });
  const { withErrorHandling } = useAuthForm(setError);
  const [pendingValues, setPendingValues] = useState<PasswordFormValues | null>(null);
  const submitForm = handleSubmit(withErrorHandling(onSubmit));

  async function savePassword(values: PasswordFormValues, signOutOtherSessions: boolean) {
    await updatePassword({
      currentPassword: hasPassword ? values.currentPassword : undefined,
      newPassword: values.newPassword,
      signOutOtherSessions,
    });
    reset();
    await onSuccess(
      hasPassword ? t('authentication.passwordChanged') : t('authentication.passwordConnected'),
    );
  }

  async function onSubmit(values: PasswordFormValues) {
    if (hasPassword && values.currentPassword.length === 0) {
      setError('currentPassword', { message: 'password.currentRequired' });
      return;
    }

    if (!hasPassword) {
      await savePassword(values, false);
      return;
    }

    setPendingValues(values);
  }

  async function answerSignOutPrompt(signOutOtherSessions: boolean) {
    const values = pendingValues;
    setPendingValues(null);
    if (values !== null) {
      await withErrorHandling((submitted) => savePassword(submitted, signOutOtherSessions))(values);
    }
  }

  return (
    <>
      <Card className="mt-4" size="sm">
        <form className="space-y-4" onSubmit={(event) => void submitForm(event)}>
          <PasswordFormHeader hasPassword={hasPassword} />

          <PasswordFields errors={errors} hasPassword={hasPassword} register={register} />

          <PasswordFormActions
            hasPassword={hasPassword}
            isSubmitting={isSubmitting}
            onCancel={onCancel}
          />
        </form>
      </Card>

      <SignOutOtherSessionsDialog
        onAnswer={(signOutOtherSessions) => void answerSignOutPrompt(signOutOtherSessions)}
        onDismiss={() => setPendingValues(null)}
        open={hasPassword && pendingValues !== null}
      />
    </>
  );
}

interface PasswordFormHeaderProps {
  hasPassword: boolean;
}

function PasswordFormHeader({ hasPassword }: PasswordFormHeaderProps) {
  const { t } = useTranslation('account');

  return (
    <div className="space-y-1">
      <Heading level={3}>
        {hasPassword
          ? t('authentication.changePasswordTitle')
          : t('authentication.setPasswordTitle')}
      </Heading>
      <Paragraph tone="muted">
        {hasPassword
          ? t('authentication.changePasswordDescription')
          : t('authentication.setPasswordDescription')}
      </Paragraph>
    </div>
  );
}

interface PasswordFormActionsProps {
  hasPassword: boolean;
  isSubmitting: boolean;
  onCancel: () => void;
}

function PasswordFormActions({ hasPassword, isSubmitting, onCancel }: PasswordFormActionsProps) {
  const { t } = useTranslation('account');

  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button disabled={isSubmitting} onClick={onCancel} purpose="dismiss" type="button">
        {t('authentication.cancelAction')}
      </Button>
      <Button isLoading={isSubmitting} type="submit">
        {isSubmitting
          ? t('authentication.savingPasswordAction')
          : hasPassword
            ? t('authentication.changePasswordAction')
            : t('authentication.setPasswordAction')}
      </Button>
    </div>
  );
}

interface SignOutOtherSessionsDialogProps {
  onAnswer: (signOutOtherSessions: boolean) => void;
  onDismiss: () => void;
  open: boolean;
}

function SignOutOtherSessionsDialog({
  onAnswer,
  onDismiss,
  open,
}: SignOutOtherSessionsDialogProps) {
  const { t } = useTranslation('account');
  const titleId = useId();

  return (
    <NativeDialog labelledBy={titleId} onClose={onDismiss} open={open}>
      <Heading id={titleId} level={3}>
        {t('authentication.signOutOthersTitle')}
      </Heading>
      <Paragraph className="py-4" tone="muted">
        {t('authentication.signOutOthersDescription')}
      </Paragraph>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <Button onClick={onDismiss} purpose="dismiss" type="button">
          {t('authentication.cancelAction')}
        </Button>
        <Button emphasis="normal" onClick={() => onAnswer(false)} type="button">
          {t('authentication.signOutOthersNoAction')}
        </Button>
        <Button onClick={() => onAnswer(true)} type="button">
          {t('authentication.signOutOthersYesAction')}
        </Button>
      </div>
    </NativeDialog>
  );
}

interface PasswordFieldsProps {
  errors: FieldErrors<PasswordFormValues>;
  hasPassword: boolean;
  register: UseFormRegister<PasswordFormValues>;
}

function PasswordFields({ errors, hasPassword, register }: PasswordFieldsProps) {
  const { t } = useTranslation('account');

  return (
    <>
      {hasPassword ? (
        <FormField
          errorMessage={toPasswordErrorMessage(errors.currentPassword?.message, t)}
          label={t('authentication.currentPasswordLabel')}
          registration={register('currentPassword')}
          type="password"
        />
      ) : null}

      <FormField
        errorMessage={toPasswordErrorMessage(errors.newPassword?.message, t)}
        label={t('authentication.newPasswordLabel')}
        registration={register('newPassword')}
        type="password"
      />

      <FormField
        errorMessage={toPasswordErrorMessage(errors.confirmPassword?.message, t)}
        label={t('authentication.confirmPasswordLabel')}
        registration={register('confirmPassword')}
        type="password"
      />

      {errors.root !== undefined ? <Alert purpose="error">{errors.root.message}</Alert> : null}
    </>
  );
}

function toPasswordErrorMessage(
  message: string | undefined,
  t: (key: ReturnType<typeof getPasswordErrorKey>) => string,
): string | undefined {
  return message === undefined ? undefined : t(getPasswordErrorKey(message));
}

function getPasswordErrorKey(
  message: string | undefined,
):
  | 'password.confirmMismatch'
  | 'password.confirmRequired'
  | 'password.currentRequired'
  | 'password.newMinLength' {
  switch (message) {
    case 'password.currentRequired':
      return 'password.currentRequired';
    case 'password.confirmRequired':
      return 'password.confirmRequired';
    case 'password.confirmMismatch':
      return 'password.confirmMismatch';
    case 'password.newMinLength':
    default:
      return 'password.newMinLength';
  }
}
