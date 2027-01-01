import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@ksojecki/purpose-ui/actions';
import { Alert } from '@ksojecki/purpose-ui/feedback';
import { Input } from '@ksojecki/purpose-ui/forms';
import { useAuth } from './AuthProvider';
import { register as registerRequest } from './authApi';
import { useAuthForm } from './hooks/useAuthForm';
import { registerSchema, type RegisterFormValues } from './schemas/registerSchema';

export interface PasswordRegisterFormProps {
  redirectTo: string;
}

/**
 * Shared registration form for creating an account with email and password.
 */
export function PasswordRegisterForm({ redirectTo }: PasswordRegisterFormProps) {
  const { t } = useTranslation('auth');
  const { refreshSession } = useAuth();
  const navigate = useNavigate();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({ resolver: zodResolver(registerSchema) });
  const { withErrorHandling } = useAuthForm(setError);

  async function onSubmit(values: RegisterFormValues) {
    await registerRequest(values);
    await refreshSession();
    await navigate(redirectTo, { replace: true });
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        void handleSubmit(withErrorHandling(onSubmit))(event);
      }}
    >
      <Input
        autoComplete="given-name"
        error={errors.name !== undefined ? t(getNameErrorKey(errors.name.message)) : undefined}
        label={t('register.nameLabel')}
        type="text"
        {...register('name')}
      />

      <Input
        autoComplete="family-name"
        error={
          errors.surname !== undefined ? t(getSurnameErrorKey(errors.surname.message)) : undefined
        }
        label={t('register.surnameLabel')}
        type="text"
        {...register('surname')}
      />

      <Input
        autoComplete="email"
        error={
          errors.email !== undefined ? t(getRegisterEmailErrorKey(errors.email.message)) : undefined
        }
        label={t('register.emailLabel')}
        type="email"
        {...register('email')}
      />

      <Input
        autoComplete="new-password"
        error={
          errors.password !== undefined
            ? t(getRegisterPasswordErrorKey(errors.password.message))
            : undefined
        }
        hint={t('register.passwordHint')}
        label={t('register.passwordLabel')}
        type="password"
        {...register('password')}
      />

      {errors.root !== undefined ? <Alert purpose="error">{errors.root.message}</Alert> : null}

      <Button fullWidth isLoading={isSubmitting} type="submit">
        {isSubmitting ? t('register.submitting') : t('register.submit')}
      </Button>
    </form>
  );
}

function getNameErrorKey(message: string | undefined): 'register.nameRequired' {
  return message === 'register.nameRequired' ? 'register.nameRequired' : 'register.nameRequired';
}

function getSurnameErrorKey(message: string | undefined): 'register.surnameRequired' {
  return message === 'register.surnameRequired'
    ? 'register.surnameRequired'
    : 'register.surnameRequired';
}

function getRegisterEmailErrorKey(
  message: string | undefined,
): 'register.emailInvalid' | 'register.emailRequired' {
  return message === 'register.emailInvalid' ? 'register.emailInvalid' : 'register.emailRequired';
}

function getRegisterPasswordErrorKey(message: string | undefined): 'register.passwordMinLength' {
  return message === 'register.passwordMinLength'
    ? 'register.passwordMinLength'
    : 'register.passwordMinLength';
}
