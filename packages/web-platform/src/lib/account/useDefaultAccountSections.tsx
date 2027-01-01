import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OAuthProviderType } from '@ksojecki/platform-shared/contracts';
import type { AccountAuthenticationMethodsPanelProps, AccountSection } from './types';
import { AccessTokensSection } from './AccessTokensSection';
import { AuthenticationMethodsPanel } from './AuthenticationMethodsPanel';
import { LanguageSelector } from './LanguageSelector';
import { ProfileSection } from './ProfileSection';
import { useAuthenticationMethods } from './useAuthenticationMethods';

export function useDefaultAccountSections(extraSections: AccountSection[] = []): AccountSection[] {
  const { t } = useTranslation('account');
  const panelProps = useAuthenticationPanelProps();

  return [
    {
      id: 'profile',
      title: t('profile.title'),
      description: t('profile.description'),
      content: <ProfileSection />,
    },
    {
      id: 'authentication-methods',
      title: t('authentication.title'),
      description: t('authentication.description'),
      content: <AuthenticationMethodsPanel {...panelProps} />,
    },
    {
      id: 'language',
      title: t('preferences.title'),
      description: t('preferences.description'),
      content: <LanguageSelector />,
    },
    {
      id: 'access-tokens',
      title: t('accessTokens.title'),
      description: t('accessTokens.description'),
      content: <AccessTokensSection />,
    },
    ...extraSections,
  ];
}

function useAuthenticationPanelProps(): AccountAuthenticationMethodsPanelProps {
  const { t } = useTranslation('account');
  const {
    connectOAuthProvider,
    disconnectOAuthProvider,
    methods,
    pendingMethod,
    refreshAuthenticationMethods,
  } = useAuthenticationMethods();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [showPasswordForm, setShowPasswordForm] = useState(false);

  async function handlePasswordSuccess(message: string): Promise<void> {
    setErrorMessage(null);
    setSuccessMessage(message);
    setShowPasswordForm(false);
    await refreshAuthenticationMethods();
  }

  async function handleConnectProvider(provider: OAuthProviderType): Promise<void> {
    setErrorMessage(null);
    setSuccessMessage(null);
    setShowPasswordForm(false);

    try {
      await connectOAuthProvider(provider);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('authentication.linkStartError')));
    }
  }

  async function handleDisconnectProvider(provider: OAuthProviderType): Promise<void> {
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      await disconnectOAuthProvider(provider);
      setSuccessMessage(
        t('authentication.oauthDisconnected', {
          provider: getOAuthProviderLabel(provider),
        }),
      );
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('authentication.unlinkError')));
    }
  }

  function handlePasswordCancel(): void {
    setShowPasswordForm(false);
  }

  function handleTogglePasswordForm(): void {
    setErrorMessage(null);
    setSuccessMessage(null);
    setShowPasswordForm((current) => !current);
  }

  return {
    errorMessage,
    methods,
    onConnectProvider: handleConnectProvider,
    onDisconnectProvider: handleDisconnectProvider,
    onPasswordCancel: handlePasswordCancel,
    onPasswordSuccess: handlePasswordSuccess,
    onTogglePasswordForm: handleTogglePasswordForm,
    pendingMethod,
    showPasswordForm,
    successMessage,
  };
}

function getErrorMessage(error: unknown, fallbackMessage: string): string {
  if (error instanceof Error) {
    return error.message;
  }

  return fallbackMessage;
}

function getOAuthProviderLabel(provider: OAuthProviderType): string {
  switch (provider) {
    case 'apple':
      return 'Apple';
    case 'facebook':
      return 'Facebook';
    case 'pocketid':
      return 'Pocket ID';
    case 'google':
    default:
      return 'Google';
  }
}
