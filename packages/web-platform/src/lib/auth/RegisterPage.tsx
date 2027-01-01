import { Navigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Link } from '@ksojecki/purpose-ui/navigation';
import { AuthPageLayout } from './AuthPageLayout';
import { useAuth } from './AuthProvider';
import { PasswordRegisterForm } from './PasswordRegisterForm';
import { buildAuthPageHref, safeNextPath } from './nextPath';

export interface RegisterPageProps {
  authenticatedRedirectTo: string;
  brandLabel: string;
  disabledRedirectTo: string;
  loginTo?: string;
  registrationEnabled: boolean;
}

/**
 * Shared registration page with local and OAuth account creation.
 */
export function RegisterPage({
  authenticatedRedirectTo,
  brandLabel,
  disabledRedirectTo,
  loginTo = '/login',
  registrationEnabled,
}: RegisterPageProps) {
  const { t } = useTranslation('auth');
  const { status } = useAuth();
  const [search] = useSearchParams();
  const next = search.get('next');
  const redirectTo = safeNextPath(next, authenticatedRedirectTo);

  if (!registrationEnabled) {
    return <Navigate replace to={disabledRedirectTo} />;
  }

  if (status === 'loading') {
    return <output>{t('checkingSession')}</output>;
  }

  if (status === 'authenticated') {
    return <Navigate replace to={redirectTo} />;
  }

  return (
    <AuthPageLayout
      brandLabel={brandLabel}
      footer={
        <p className="text-center text-sm">
          {t('register.alreadyHaveAccount')}{' '}
          <Link to={buildAuthPageHref(loginTo, next)}>{t('register.loginLink')}</Link>
        </p>
      }
      redirectTo={redirectTo}
      title={t('register.title')}
    >
      <PasswordRegisterForm redirectTo={redirectTo} />
    </AuthPageLayout>
  );
}
