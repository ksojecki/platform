import { useTranslation } from 'react-i18next';
import type { AuthUser } from '@ksojecki/platform-shared/contracts';
import { AccountShell } from './AccountShell';
import type { AccountSection } from './types';

export interface AccountPageShellProps {
  sections: AccountSection[];
  title?: string;
  user: AuthUser | null;
}

/**
 * Renders the account page with the shared platform copy for the title, role,
 * and welcome message. Projects pass the user and sections they already load.
 */
export function AccountPageShell({ sections, title, user }: AccountPageShellProps) {
  const { t } = useTranslation('account');

  return (
    <AccountShell
      roleLabel={t('roleLabel')}
      sections={sections}
      title={title ?? t('title')}
      user={user}
      welcomeMessage={t('welcome', { name: user?.displayName ?? t('fallbackUserName') })}
    />
  );
}
