import type { ReactElement, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router';
import { useAuth } from './AuthProvider';
import { buildAuthPageHref } from './nextPath';

export interface RequireAuthProps {
  children: ReactElement;
  loginTo?: string;
  loadingFallback?: ReactNode;
}

export function RequireAuth({ children, loginTo = '/login', loadingFallback }: RequireAuthProps) {
  const { t } = useTranslation('auth');
  const { status } = useAuth();
  const { pathname, search } = useLocation();

  if (status === 'loading') {
    return loadingFallback ?? <p>{t('checkingSession')}</p>;
  }

  if (status === 'guest') {
    return <Navigate replace to={buildAuthPageHref(loginTo, pathname + search)} />;
  }

  return children;
}
