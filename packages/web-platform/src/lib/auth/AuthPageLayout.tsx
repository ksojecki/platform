import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Divider } from '@ksojecki/purpose-ui/layout';
import { Heading, Paragraph } from '@ksojecki/purpose-ui/typography';
import { OAuthButtons, useAvailableOAuthProviders } from './OAuthButtons';

interface AuthPageLayoutProps {
  brandLabel: string;
  children: ReactNode;
  footer?: ReactNode;
  redirectTo: string;
  showOAuth?: boolean;
  title: string;
}

export function AuthPageLayout({
  brandLabel,
  children,
  footer,
  redirectTo,
  showOAuth = true,
  title,
}: AuthPageLayoutProps) {
  const { t } = useTranslation('auth');
  const providers = useAvailableOAuthProviders();

  return (
    <div className="mx-auto flex w-full max-w-sm flex-col gap-6 py-8 sm:py-12">
      <div className="space-y-2 text-center">
        <Paragraph tone="muted">{brandLabel}</Paragraph>
        <Heading level={1}>{title}</Heading>
      </div>
      {showOAuth && providers.length > 0 ? (
        <div className="space-y-4">
          <OAuthButtons providers={providers} redirectTo={redirectTo} />
          <Divider className="my-0">{t('or')}</Divider>
        </div>
      ) : null}
      {children}
      {footer}
    </div>
  );
}
