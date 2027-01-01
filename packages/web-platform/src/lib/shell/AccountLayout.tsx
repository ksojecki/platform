import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { Button } from '@ksojecki/purpose-ui/actions';
import { Alert } from '@ksojecki/purpose-ui/feedback';
import {
  Footer,
  Navbar,
  PageContainer,
  type PageContainerWidth,
} from '@ksojecki/purpose-ui/layout';
import { useFooterBuildProps } from '../changelog/footerBuildProps';
import { useAuth, type AuthStatus } from '../auth/AuthProvider';
import { useOptionalTenant } from '../tenants/TenantProvider';
import { TenantSwitcher } from '../tenants/TenantSwitcher';
import { AccountControls } from './AccountControls';
import type { PlatformFooterLink, PlatformFooterSection, PlatformNavigationItem } from './types';

export interface AccountLayoutProps {
  accountTo: string;
  brandLabel: string;
  brandLogo?: ReactNode;
  brandTo: string;
  containerClassName?: string;
  footerLinks?: PlatformFooterLink[];
  footerSections?: PlatformFooterSection[];
  footerText: string;
  items?: PlatformNavigationItem[];
  loginTo: string;
  mainClassName?: string;
  registerTo?: string;
  registrationEnabled?: boolean;
  showGuestRegisterLink?: boolean;
  spaceSettingsTo?: string;
  /** Route of the What's new page; makes the footer build label link to it. */
  whatsNewTo?: string;
  width?: PageContainerWidth;
  wrapperClassName?: string;
}

function RevokedSpaceAlert() {
  const { t } = useTranslation('tenants');
  const tenantContext = useOptionalTenant();
  if (!tenantContext || tenantContext.revokedSpaceName === null) {
    return null;
  }
  const message = tenantContext.revokedSpaceName
    ? t('revokedNotice', { name: tenantContext.revokedSpaceName })
    : t('revokedNoticeGeneric');

  return (
    <div className="mb-4">
      <Alert purpose="warning">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{message}</span>
          <Button onClick={tenantContext.dismissRevokedNotice} purpose="dismiss" size="sm">
            {t('actions.dismiss')}
          </Button>
        </div>
      </Alert>
    </div>
  );
}

function NavbarEndControls({
  accountControls,
  spaceSettingsTo,
}: {
  accountControls: ReactNode;
  spaceSettingsTo: string | undefined;
}) {
  const { status } = useAuth();
  const tenantContext = useOptionalTenant();
  if (spaceSettingsTo === undefined || tenantContext === null || status !== 'authenticated') {
    return accountControls;
  }
  return (
    <div className="flex min-w-0 items-center gap-1 sm:gap-2">
      <TenantSwitcher settingsTo={spaceSettingsTo} />
      {accountControls}
    </div>
  );
}

/**
 * Standard application shell: navigation with account controls, routed content, and footer.
 *
 * The account, login, logout, session, register, and menu labels are read from the
 * `layout` namespace. Pass `brandLabel`, `footerText`, routes, and layout
 * classes per project.
 */
export function AccountLayout({
  accountTo,
  brandLabel,
  brandLogo,
  brandTo,
  containerClassName,
  footerLinks,
  footerSections,
  footerText,
  items = [],
  loginTo,
  mainClassName = 'px-4 py-6',
  registerTo,
  registrationEnabled = false,
  showGuestRegisterLink = false,
  spaceSettingsTo,
  whatsNewTo,
  width = 'standard',
  wrapperClassName = 'min-h-screen bg-base-100',
}: AccountLayoutProps) {
  const footer = useFooterBuildProps({ footerLinks, footerText, whatsNewTo });
  const { t } = useTranslation('layout');
  const { status } = useAuth();
  const registerLabel = t('menuRegister', { defaultValue: '' });
  const visibleItems = items.filter((item) => isItemVisible(item, status));
  const accountControls = (
    <AccountControls
      accountLabel={t('menuAccount')}
      accountTo={accountTo}
      loadingLabel={t('sessionLoading')}
      loginLabel={t('menuLogin')}
      loginTo={loginTo}
      logoutLabel={t('menuLogout')}
      registerLabel={registerLabel === '' ? undefined : registerLabel}
      registerTo={registerTo}
      registrationEnabled={registrationEnabled}
      settingsLabel={t('menuSettings', { defaultValue: 'Settings' })}
      showGuestRegisterLink={showGuestRegisterLink}
    />
  );

  return (
    <div className={wrapperClassName}>
      <Navbar
        brandLabel={brandLabel}
        brandLogo={brandLogo}
        brandTo={brandTo}
        end={
          <NavbarEndControls accountControls={accountControls} spaceSettingsTo={spaceSettingsTo} />
        }
        items={visibleItems}
        menuLabel={visibleItems.length > 0 ? t('menuLabel', { defaultValue: 'Menu' }) : undefined}
        width={width}
      />
      <main className={mainClassName}>
        <PageContainer className={containerClassName} width={width}>
          <RevokedSpaceAlert />
          <Outlet />
        </PageContainer>
      </main>
      <Footer links={footer.footerLinks} sections={footerSections} text={footer.footerText} />
    </div>
  );
}

function isItemVisible(item: PlatformNavigationItem, status: AuthStatus): boolean {
  switch (item.visibility) {
    case 'authenticated':
      return status === 'authenticated';
    case 'guest':
      return status === 'guest';
    case 'always':
    default:
      return true;
  }
}
