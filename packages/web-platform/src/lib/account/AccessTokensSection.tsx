import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  PERSONAL_ACCESS_TOKEN_DEFAULT_TTL_DAYS,
  type PersonalAccessTokenSummary,
} from '@ksojecki/platform-shared/contracts';
import { Alert, ErrorState, LoadingState } from '@ksojecki/purpose-ui/feedback';
import { ConfirmDialog } from '@ksojecki/purpose-ui/overlays';
import { AccessTokensTable, CreatedTokenBanner, TokenCreateForm } from './AccessTokensControls';
import { validateAccessTokenForm, type AccessTokenFormValues } from './accessTokenForm';
import { createAccessToken, listAccessTokens, revokeAccessToken } from './accessTokensApi';

const DEFAULT_FORM_VALUES: AccessTokenFormValues = {
  name: '',
  readScope: true,
  writeScope: true,
  expiresInDays: PERSONAL_ACCESS_TOKEN_DEFAULT_TTL_DAYS,
};

interface ListState {
  tokens: PersonalAccessTokenSummary[];
  loading: boolean;
  error: string | null;
  now: number;
}

function useAccessTokensList() {
  const { t } = useTranslation('account');
  const [state, setState] = useState<ListState>(() => ({
    tokens: [],
    loading: true,
    error: null,
    now: Date.now(),
  }));

  const refresh = useCallback(async () => {
    setState((current) => ({ ...current, loading: true, error: null }));
    try {
      const tokens = await listAccessTokens();
      setState({ tokens, loading: false, error: null, now: Date.now() });
    } catch (error) {
      setState((current) => ({
        ...current,
        loading: false,
        error: error instanceof Error ? error.message : t('accessTokens.loadError'),
      }));
    }
  }, [t]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const tokens = await listAccessTokens();
        if (active) {
          setState({ tokens, loading: false, error: null, now: Date.now() });
        }
      } catch (error) {
        if (active) {
          setState((current) => ({
            ...current,
            loading: false,
            error: error instanceof Error ? error.message : t('accessTokens.loadError'),
          }));
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [t]);

  const prependToken = useCallback((token: PersonalAccessTokenSummary) => {
    setState((current) => ({ ...current, tokens: [token, ...current.tokens], now: Date.now() }));
  }, []);

  const markRevoked = useCallback((tokenId: string) => {
    const revokedAt = Date.now();
    setState((current) => ({
      ...current,
      now: revokedAt,
      tokens: current.tokens.map((item) => (item.id === tokenId ? { ...item, revokedAt } : item)),
    }));
  }, []);

  return { state, refresh, prependToken, markRevoked };
}

function useCreateAccessTokenForm(onCreated: (token: PersonalAccessTokenSummary) => void) {
  const { t } = useTranslation('account');
  const [values, setValues] = useState<AccessTokenFormValues>(DEFAULT_FORM_VALUES);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdPlaintext, setCreatedPlaintext] = useState<string | null>(null);

  const submitValidated = useCallback(
    async (payload: Parameters<typeof createAccessToken>[0]) => {
      setError(null);
      setSubmitting(true);
      try {
        const response = await createAccessToken(payload);
        setCreatedPlaintext(response.plaintext);
        onCreated(response.token);
        setValues(DEFAULT_FORM_VALUES);
      } catch (err) {
        setError(err instanceof Error ? err.message : t('accessTokens.createError'));
      } finally {
        setSubmitting(false);
      }
    },
    [onCreated, t],
  );

  const submit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const result = validateAccessTokenForm(values);
      if (!result.ok) {
        setError(t(result.errorKey, result.errorParams ?? {}));
        return;
      }
      await submitValidated(result.payload);
    },
    [submitValidated, t, values],
  );

  const update = useCallback((patch: Partial<AccessTokenFormValues>) => {
    setValues((current) => ({ ...current, ...patch }));
  }, []);

  const dismissPlaintext = useCallback(() => {
    setCreatedPlaintext(null);
  }, []);

  return { values, submitting, error, createdPlaintext, submit, update, dismissPlaintext };
}

function useRevokeAccessTokenDialog(onRevoked: (tokenId: string) => void) {
  const { t } = useTranslation('account');
  const [pending, setPending] = useState<PersonalAccessTokenSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const request = useCallback((token: PersonalAccessTokenSummary) => {
    setError(null);
    setPending(token);
  }, []);

  const cancel = useCallback(() => {
    setPending(null);
    setError(null);
  }, []);

  const confirm = useCallback(async () => {
    if (pending === null) {
      return;
    }
    setError(null);
    try {
      await revokeAccessToken(pending.id);
      onRevoked(pending.id);
      setPending(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('accessTokens.revokeError'));
    }
  }, [onRevoked, pending, t]);

  return { pending, error, request, cancel, confirm };
}

export function AccessTokensSection() {
  const { t } = useTranslation('account');
  const { state, refresh, prependToken, markRevoked } = useAccessTokensList();
  const create = useCreateAccessTokenForm(prependToken);
  const revoke = useRevokeAccessTokenDialog(markRevoked);

  return (
    <div className="flex flex-col gap-6">
      <TokenCreateForm
        onChange={create.update}
        onSubmit={(event) => {
          void create.submit(event);
        }}
        submitting={create.submitting}
        values={create.values}
      />

      {create.error !== null ? <Alert purpose="error">{create.error}</Alert> : null}

      {create.createdPlaintext !== null ? (
        <CreatedTokenBanner
          onDismiss={create.dismissPlaintext}
          plaintext={create.createdPlaintext}
        />
      ) : null}

      {state.loading ? (
        <LoadingState label={t('accessTokens.tableLabel')} />
      ) : state.error !== null ? (
        <ErrorState
          message={state.error}
          onRetry={() => {
            void refresh();
          }}
        />
      ) : (
        <AccessTokensTable now={state.now} onRequestRevoke={revoke.request} tokens={state.tokens} />
      )}

      <ConfirmDialog
        cancelLabel={t('accessTokens.cancelAction')}
        confirmLabel={t('accessTokens.revokeConfirmAction')}
        error={revoke.error}
        onCancel={revoke.cancel}
        onConfirm={revoke.confirm}
        open={revoke.pending !== null}
        purpose="delete"
        title={t('accessTokens.revokeConfirmTitle')}
      >
        {revoke.pending !== null
          ? t('accessTokens.revokeConfirmBody', { name: revoke.pending.name })
          : null}
      </ConfirmDialog>
    </div>
  );
}
