import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OAuthProviderType } from '@ksojecki/platform-shared/contracts';
import { Button } from '@ksojecki/purpose-ui/actions';
import { Alert } from '@ksojecki/purpose-ui/feedback';
import { PageContainer } from '@ksojecki/purpose-ui/layout';
import { Heading, Paragraph } from '@ksojecki/purpose-ui/typography';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import type { NavigateFunction } from 'react-router';
import { useAuth } from './AuthProvider';
import { completeOAuthCallback } from './authApi';
import { retrieveOAuthState } from './storage';

export interface OAuthCallbackPageProps {
  authenticatedFallbackTo?: string;
  guestFallbackTo?: string;
}

type CallbackError =
  | { key: 'oauthCallback.providerError'; code: string }
  | {
      key:
        | 'oauthCallback.missingParameters'
        | 'oauthCallback.missingProvider'
        | 'oauthCallback.processingError';
    }
  | { raw: string };

const ERROR_DEFAULT_VALUES = {
  'oauthCallback.providerError': 'OAuth error: {{error}}',
  'oauthCallback.missingParameters': 'Missing OAuth callback parameters',
  'oauthCallback.missingProvider': 'Missing OAuth provider parameter',
  'oauthCallback.processingError': 'Failed to process OAuth callback',
} as const;

interface ValidatedCallback {
  code: string;
  provider: OAuthProviderType;
  state: string;
}

interface RunOAuthCallbackOptions {
  navigate: NavigateFunction;
  provider: OAuthProviderType | undefined;
  refreshSession: () => Promise<void>;
  searchParams: URLSearchParams;
  setError: (error: CallbackError) => void;
}

export function OAuthCallbackPage({
  authenticatedFallbackTo = '/',
  guestFallbackTo = '/',
}: OAuthCallbackPageProps) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { provider } = useParams<{ provider: OAuthProviderType }>();
  const { refreshSession, status } = useAuth();
  const [error, setError] = useState<CallbackError | null>(null);

  useEffect(() => {
    void runOAuthCallback({ navigate, provider, refreshSession, searchParams, setError });
  }, [navigate, provider, refreshSession, searchParams]);

  if (error !== null) {
    const handleBackToLogin = () => {
      void navigate(status === 'authenticated' ? authenticatedFallbackTo : guestFallbackTo, {
        replace: true,
      });
    };

    return <OAuthCallbackErrorView error={error} onBackToLogin={handleBackToLogin} />;
  }

  return <OAuthCallbackProcessingView />;
}

function validateCallback(
  searchParams: URLSearchParams,
  provider: OAuthProviderType | undefined,
): { error: CallbackError } | { value: ValidatedCallback } {
  const callbackError = searchParams.get('error');

  if (callbackError) {
    return { error: { key: 'oauthCallback.providerError', code: callbackError } };
  }

  const code = searchParams.get('code');
  const state = searchParams.get('state');

  if (!code || !state) {
    return { error: { key: 'oauthCallback.missingParameters' } };
  }

  if (provider === undefined) {
    return { error: { key: 'oauthCallback.missingProvider' } };
  }

  return { value: { code, provider, state } };
}

async function runOAuthCallback({
  navigate,
  provider,
  refreshSession,
  searchParams,
  setError,
}: RunOAuthCallbackOptions): Promise<void> {
  const result = validateCallback(searchParams, provider);

  if ('error' in result) {
    setError(result.error);
    return;
  }

  try {
    await completeCallback({ navigate, refreshSession, ...result.value });
  } catch (nextError) {
    setError(
      nextError instanceof Error
        ? { raw: nextError.message }
        : { key: 'oauthCallback.processingError' },
    );
  }
}

interface CompleteCallbackOptions extends ValidatedCallback {
  navigate: NavigateFunction;
  refreshSession: () => Promise<void>;
}

async function completeCallback({
  code,
  navigate,
  provider,
  refreshSession,
  state,
}: CompleteCallbackOptions): Promise<void> {
  retrieveOAuthState(state);

  const response = await completeOAuthCallback(provider, {
    code,
    state,
  });

  await refreshSession();
  await navigate(response.redirectTo, { replace: true });
}

function OAuthCallbackErrorView({
  error,
  onBackToLogin,
}: {
  error: CallbackError;
  onBackToLogin: () => void;
}) {
  const { t } = useTranslation('auth');
  const errorMessage =
    'raw' in error
      ? error.raw
      : t(error.key, {
          error: 'code' in error ? error.code : undefined,
          defaultValue: ERROR_DEFAULT_VALUES[error.key],
        });

  return (
    <PageContainer className="p-8 text-center">
      <Heading level={1}>
        {t('oauthCallback.errorTitle', { defaultValue: 'Authentication Error' })}
      </Heading>
      <Alert className="mt-4" purpose="error">
        {errorMessage}
      </Alert>
      <div className="mt-4">
        <Button onClick={onBackToLogin} purpose="confirm">
          {t('oauthCallback.backToLogin', { defaultValue: 'Back to Login' })}
        </Button>
      </div>
    </PageContainer>
  );
}

function OAuthCallbackProcessingView() {
  const { t } = useTranslation('auth');

  return (
    <PageContainer className="p-8 text-center">
      <Heading level={1}>
        {t('oauthCallback.processingTitle', {
          defaultValue: 'Processing OAuth callback...',
        })}
      </Heading>
      <Paragraph>
        {t('oauthCallback.processingDescription', {
          defaultValue: 'Please wait while we complete your authentication.',
        })}
      </Paragraph>
    </PageContainer>
  );
}
