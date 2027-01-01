import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OAuthProviderType } from '@ksojecki/platform-shared/contracts';
import { Button } from '@ksojecki/purpose-ui/actions';
import { Alert } from '@ksojecki/purpose-ui/feedback';
import type { IconType } from 'react-icons';
import { TbBrandApple, TbBrandFacebook, TbBrandGoogle, TbFingerprint } from 'react-icons/tb';
import { initiateOAuth, loadAvailableOAuthProviders } from './authApi';
import { storeOAuthState } from './storage';

const OAUTH_BUTTONS: Array<{
  icon: IconType;
  label: string;
  provider: OAuthProviderType;
}> = [
  {
    icon: TbBrandGoogle,
    label: 'Google',
    provider: 'google',
  },
  {
    icon: TbBrandApple,
    label: 'Apple',
    provider: 'apple',
  },
  {
    icon: TbBrandFacebook,
    label: 'Facebook',
    provider: 'facebook',
  },
  {
    icon: TbFingerprint,
    label: 'Pocket ID',
    provider: 'pocketid',
  },
];

/**
 * Shared OAuth sign-in buttons used by login and registration entry points.
 */
export function useAvailableOAuthProviders(): OAuthProviderType[] {
  const [providers, setProviders] = useState<OAuthProviderType[]>([]);

  useEffect(() => {
    let active = true;
    void loadAvailableOAuthProviders()
      .then((availableProviders) => {
        if (active) {
          setProviders(availableProviders);
        }
        return availableProviders;
      })
      .catch(() => {
        if (active) {
          setProviders([]);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return providers;
}

export function OAuthButtons({
  providers,
  redirectTo,
}: {
  providers: OAuthProviderType[];
  redirectTo: string;
}) {
  const { t } = useTranslation('auth');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleProvider(provider: OAuthProviderType) {
    setErrorMessage(null);

    try {
      const { authorizationUrl, state } = await initiateOAuth(provider, redirectTo);

      storeOAuthState(state);
      window.location.href = authorizationUrl;
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : t('unexpectedError'));
    }
  }

  return (
    <>
      {errorMessage !== null ? (
        <Alert className="mb-4" purpose="error">
          {errorMessage}
        </Alert>
      ) : null}
      <div className="flex flex-col gap-4">
        {OAUTH_BUTTONS.filter(({ provider }) => providers.includes(provider)).map(
          ({ icon: Icon, label, provider }) => (
            <Button
              className="whitespace-nowrap"
              fullWidth
              key={provider}
              onClick={() => {
                void handleProvider(provider);
              }}
              purpose="neutral"
            >
              <Icon aria-hidden />
              {label}
            </Button>
          ),
        )}
      </div>
    </>
  );
}
