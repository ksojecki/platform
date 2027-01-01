import { Navigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Link } from '@ksojecki/purpose-ui/navigation';
import { AuthPageLayout } from './AuthPageLayout';
import { useAuth } from './AuthProvider';
import { LoginForm } from './LoginForm';
import { buildAuthPageHref, safeNextPath } from './nextPath';

export interface LoginPageProps {
  brandLabel: string;
  postLoginRedirectTo: string;
  registerTo?: string;
  registrationEnabled?: boolean;
}

export function LoginPage({
  brandLabel,
  postLoginRedirectTo,
  registerTo,
  registrationEnabled = false,
}: LoginPageProps) {
  const { t } = useTranslation('auth');
  const { status } = useAuth();
  const [search] = useSearchParams();
  const next = search.get('next');
  const redirectTo = safeNextPath(next, postLoginRedirectTo);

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
        registrationEnabled && registerTo !== undefined ? (
          <p className="text-center text-sm">
            {t('noAccount')}{' '}
            <Link to={buildAuthPageHref(registerTo, next)}>{t('registerLink')}</Link>
          </p>
        ) : undefined
      }
      redirectTo={redirectTo}
      title={t('title')}
    >
      <LoginForm />
    </AuthPageLayout>
  );
}
