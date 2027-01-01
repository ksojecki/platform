import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { Button } from '@ksojecki/purpose-ui/actions';
import { DescriptionList } from '@ksojecki/purpose-ui/data';
import { Alert, Badge, LoadingState } from '@ksojecki/purpose-ui/feedback';
import { Divider, PageContainer } from '@ksojecki/purpose-ui/layout';
import { Heading, Paragraph } from '@ksojecki/purpose-ui/typography';
import {
  fetchOAuthAuthorizeContext,
  submitOAuthAuthorizeDecision,
  type OAuthAuthorizeContext,
} from './oauthConsentApi';

export interface OAuthAuthorizePageProps {
  /** Optional redirect handler override for tests. */
  onRedirect?: (url: string) => void;
}

type ConsentLoadState =
  | { status: 'loading' }
  | { status: 'error'; errorCode: string | undefined }
  | { status: 'ready'; context: OAuthAuthorizeContext };

function defaultRedirect(url: string): void {
  window.location.assign(url);
}

function useAuthorizeContext(search: string): ConsentLoadState {
  const [state, setState] = useState<ConsentLoadState>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const result = await fetchOAuthAuthorizeContext(search, controller.signal);
        if (controller.signal.aborted) {
          return;
        }
        setState(
          result.ok
            ? { status: 'ready', context: result.context }
            : { status: 'error', errorCode: result.errorCode },
        );
      } catch {
        if (!controller.signal.aborted) {
          setState({ status: 'error', errorCode: undefined });
        }
      }
    }
    void load();
    return () => {
      controller.abort();
    };
  }, [search]);

  return state;
}

function resolveErrorMessage(errorCode: string | undefined, t: (key: string) => string): string {
  if (errorCode === 'invalid_client') {
    return t('oauthConsent.invalidClientError');
  }
  if (errorCode === 'invalid_request' || errorCode === 'unsupported_response_type') {
    return t('oauthConsent.invalidRequestError');
  }
  return t('oauthConsent.loadError');
}

function ScopePermissionsList({ scopes }: { scopes: OAuthAuthorizeContext['scopes'] }) {
  const { t } = useTranslation('auth');

  return (
    <div className="space-y-3">
      <Heading level={2}>{t('oauthConsent.scopesLabel')}</Heading>
      <ul className="space-y-3">
        {scopes.map((scope) => (
          <li key={scope} className="flex flex-col gap-1">
            <div>
              <Badge purpose="tag">
                {scope === 'write' ? t('oauthConsent.scopeWrite') : t('oauthConsent.scopeRead')}
              </Badge>
            </div>
            <Paragraph tone="muted">
              {scope === 'write'
                ? t('oauthConsent.scopeWriteDescription')
                : t('oauthConsent.scopeReadDescription')}
            </Paragraph>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ConsentDecisionBody({
  context,
  submitting,
  submitError,
  onDecision,
}: {
  context: OAuthAuthorizeContext;
  submitting: 'approve' | 'deny' | null;
  submitError: boolean;
  onDecision: (decision: 'approve' | 'deny') => void;
}) {
  const { t } = useTranslation('auth');

  return (
    <>
      <Divider className="my-0" />
      <DescriptionList
        items={[
          { term: t('oauthConsent.clientLabel'), description: context.clientName },
          { term: t('oauthConsent.redirectHostLabel'), description: context.redirectHost },
        ]}
      />
      <Divider className="my-0" />
      <ScopePermissionsList scopes={context.scopes} />
      {submitError ? <Alert purpose="error">{t('oauthConsent.submitError')}</Alert> : null}
      <div className="flex flex-wrap items-center gap-3 pt-2">
        <Button
          disabled={submitting !== null}
          emphasis="high"
          isLoading={submitting === 'approve'}
          purpose="confirm"
          type="button"
          onClick={() => onDecision('approve')}
        >
          {submitting === 'approve'
            ? t('oauthConsent.approvingAction')
            : t('oauthConsent.approveAction')}
        </Button>
        <Button
          disabled={submitting !== null}
          emphasis="low"
          isLoading={submitting === 'deny'}
          purpose="cancel"
          type="button"
          onClick={() => onDecision('deny')}
        >
          {submitting === 'deny' ? t('oauthConsent.denyingAction') : t('oauthConsent.denyAction')}
        </Button>
      </div>
    </>
  );
}

export function OAuthAuthorizePage({ onRedirect = defaultRedirect }: OAuthAuthorizePageProps) {
  const { t } = useTranslation('auth');
  const { search } = useLocation();
  const loadState = useAuthorizeContext(search);
  const [submitting, setSubmitting] = useState<'approve' | 'deny' | null>(null);
  const [submitError, setSubmitError] = useState(false);

  async function handleDecision(decision: 'approve' | 'deny') {
    setSubmitting(decision);
    setSubmitError(false);
    try {
      const result = await submitOAuthAuthorizeDecision({ search, decision });
      if (!result.ok) {
        setSubmitError(true);
        setSubmitting(null);
        return;
      }
      onRedirect(result.redirectTo);
    } catch {
      setSubmitError(true);
      setSubmitting(null);
    }
  }

  return (
    <PageContainer>
      <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
        <div className="space-y-2">
          <Heading level={1}>{t('oauthConsent.title')}</Heading>
          {loadState.status === 'ready' ? (
            <Paragraph tone="muted">
              {t('oauthConsent.subtitle', { clientName: loadState.context.clientName })}
            </Paragraph>
          ) : null}
        </div>
        {loadState.status === 'loading' ? <LoadingState label={t('oauthConsent.loading')} /> : null}
        {loadState.status === 'error' ? (
          <Alert purpose="error" title={t('oauthConsent.invalidRequestTitle')}>
            {resolveErrorMessage(loadState.errorCode, t)}
          </Alert>
        ) : null}
        {loadState.status === 'ready' ? (
          <ConsentDecisionBody
            context={loadState.context}
            submitError={submitError}
            submitting={submitting}
            onDecision={(decision) => {
              void handleDecision(decision);
            }}
          />
        ) : null}
      </div>
    </PageContainer>
  );
}
