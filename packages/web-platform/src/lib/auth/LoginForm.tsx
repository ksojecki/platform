import { useId } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@ksojecki/purpose-ui/actions';
import { Alert } from '@ksojecki/purpose-ui/feedback';
import { Input } from '@ksojecki/purpose-ui/forms';
import { useAuth } from './AuthProvider';
import { useAuthForm } from './hooks/useAuthForm';
import { loginSchema, type LoginFormValues } from './schemas/loginSchema';

export interface LoginFormProps {
  onSuccess?: () => void;
  redirectTo?: string;
}

/**
 * Shared login form for authenticating with email and password.
 */
export function LoginForm({ onSuccess, redirectTo }: LoginFormProps = {}) {
  const { t } = useTranslation('auth');
  const { login } = useAuth();
  const navigate = useNavigate();
  const errorId = useId();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, submitCount },
  } = useForm<LoginFormValues>({ resolver: zodResolver(loginSchema) });
  const { withErrorHandling } = useAuthForm(setError);

  async function onSubmit(values: LoginFormValues) {
    await login(values.email, values.password);

    if (onSuccess !== undefined) {
      onSuccess();
      return;
    }

    if (redirectTo !== undefined) {
      await navigate(redirectTo, { replace: true });
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        void handleSubmit(withErrorHandling(onSubmit))(event);
      }}
    >
      <Input
        aria-describedby={errors.root !== undefined ? errorId : undefined}
        autoComplete="email"
        error={errors.email !== undefined ? t(getEmailErrorKey(errors.email.message)) : undefined}
        label={t('emailLabel')}
        type="email"
        {...register('email')}
      />

      <Input
        aria-describedby={errors.root !== undefined ? errorId : undefined}
        autoComplete="current-password"
        error={
          errors.password !== undefined
            ? t(getPasswordErrorKey(errors.password.message))
            : undefined
        }
        label={t('passwordLabel')}
        type="password"
        {...register('password')}
      />

      {errors.root !== undefined ? (
        <Alert id={errorId} key={submitCount} purpose="error">
          {errors.root.message}
        </Alert>
      ) : null}

      <Button fullWidth isLoading={isSubmitting} type="submit">
        {isSubmitting ? t('submitting') : t('submit')}
      </Button>
    </form>
  );
}

function getEmailErrorKey(message: string | undefined): 'emailInvalid' | 'emailRequired' {
  return message === 'emailInvalid' ? 'emailInvalid' : 'emailRequired';
}

function getPasswordErrorKey(message: string | undefined): 'passwordRequired' {
  return message === 'passwordRequired' ? 'passwordRequired' : 'passwordRequired';
}
