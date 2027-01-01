import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  AuthenticationMethodStatus,
  OAuthProviderType,
} from '@ksojecki/platform-shared/contracts';
import { Button } from '@ksojecki/purpose-ui/actions';
import { Alert } from '@ksojecki/purpose-ui/feedback';
import type { IconType } from 'react-icons';
import { TbBrandApple, TbBrandFacebook, TbBrandGoogle, TbFingerprint, TbKey } from 'react-icons/tb';
import { Paragraph } from '@ksojecki/purpose-ui/typography';
import { PasswordMethodForm } from './PasswordMethodForm';
import type { AccountAuthenticationMethodsPanelProps } from './types';

type OAuthMethod = Extract<AuthenticationMethodStatus, { type: 'oauth' }>;
type PasswordMethod = Extract<AuthenticationMethodStatus, { type: 'password' }>;

const OAUTH_PROVIDER_LABELS: Record<OAuthProviderType, string> = {
  google: 'Google',
  apple: 'Apple',
  facebook: 'Facebook',
  pocketid: 'Pocket ID',
};

const OAUTH_PROVIDER_ICONS: Record<OAuthProviderType, IconType> = {
  google: TbBrandGoogle,
  apple: TbBrandApple,
  facebook: TbBrandFacebook,
  pocketid: TbFingerprint,
};

export function AuthenticationMethodsPanel({
  errorMessage,
  methods,
  onConnectProvider,
  onDisconnectProvider,
  onPasswordCancel,
  onPasswordSuccess,
  onTogglePasswordForm,
  pendingMethod,
  showPasswordForm,
  successMessage,
}: AccountAuthenticationMethodsPanelProps) {
  const oauthMethods = useMemo(() => sortOAuthMethods(methods), [methods]);
  const passwordMethod = methods.find((method) => method.type === 'password') ?? null;

  return (
    <div className="space-y-3">
      {errorMessage !== null ? <Alert purpose="error">{errorMessage}</Alert> : null}
      {successMessage !== null ? <Alert purpose="success">{successMessage}</Alert> : null}

      <div className="divide-y divide-base-300">
        {passwordMethod !== null ? (
          <PasswordMethodRow method={passwordMethod} onTogglePasswordForm={onTogglePasswordForm} />
        ) : null}

        {showPasswordForm && passwordMethod !== null ? (
          <PasswordMethodForm
            hasPassword={passwordMethod.connected}
            onCancel={onPasswordCancel}
            onSuccess={onPasswordSuccess}
          />
        ) : null}

        {oauthMethods.map((method) => (
          <OAuthMethodRow
            isPending={pendingMethod === method.provider}
            key={method.provider}
            method={method}
            onConnectProvider={onConnectProvider}
            onDisconnectProvider={onDisconnectProvider}
          />
        ))}
      </div>
    </div>
  );
}

function sortOAuthMethods(methods: AuthenticationMethodStatus[]): OAuthMethod[] {
  return methods
    .filter((method): method is OAuthMethod => method.type === 'oauth')
    .sort((left, right) =>
      OAUTH_PROVIDER_LABELS[left.provider].localeCompare(OAUTH_PROVIDER_LABELS[right.provider]),
    );
}

interface PasswordMethodRowProps {
  method: PasswordMethod;
  onTogglePasswordForm: () => void;
}

function PasswordMethodRow({ method, onTogglePasswordForm }: PasswordMethodRowProps) {
  const { t } = useTranslation('account');

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <MethodStatus
        connected={method.connected}
        hint={method.connected ? t('authentication.passwordCannotBeDisabled') : undefined}
        icon={TbKey}
        label={t('authentication.passwordLabel')}
      />

      <Button
        onClick={onTogglePasswordForm}
        purpose={method.connected ? 'edit' : undefined}
        size="sm"
        type="button"
      >
        {method.connected
          ? t('authentication.changePasswordAction')
          : t('authentication.setPasswordAction')}
      </Button>
    </div>
  );
}

interface OAuthMethodRowProps {
  isPending: boolean;
  method: OAuthMethod;
  onConnectProvider: (provider: OAuthProviderType) => Promise<void> | void;
  onDisconnectProvider: (provider: OAuthProviderType) => Promise<void> | void;
}

function OAuthMethodRow({
  isPending,
  method,
  onConnectProvider,
  onDisconnectProvider,
}: OAuthMethodRowProps) {
  const { t } = useTranslation('account');

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <MethodStatus
        connected={method.connected}
        hint={
          method.connected && !method.canDisconnect ? t('authentication.lastMethodHint') : undefined
        }
        icon={OAUTH_PROVIDER_ICONS[method.provider]}
        label={OAUTH_PROVIDER_LABELS[method.provider]}
      />

      {method.connected ? (
        <Button
          disabled={isPending || !method.canDisconnect}
          onClick={() => {
            void onDisconnectProvider(method.provider);
          }}
          purpose={method.canDisconnect ? 'delete' : 'dismiss'}
          size="sm"
          type="button"
        >
          {isPending
            ? t('authentication.disconnectingAction')
            : method.canDisconnect
              ? t('authentication.disconnectAction')
              : t('authentication.requiredAction')}
        </Button>
      ) : (
        <Button
          disabled={isPending}
          onClick={() => {
            void onConnectProvider(method.provider);
          }}
          size="sm"
          type="button"
        >
          {isPending ? t('authentication.connectingAction') : t('authentication.connectAction')}
        </Button>
      )}
    </div>
  );
}

function MethodStatus({
  connected,
  hint,
  icon: Icon,
  label,
}: {
  connected: boolean;
  hint?: string;
  icon: IconType;
  label: string;
}) {
  const { t } = useTranslation('account');

  return (
    <div className="flex min-w-0 flex-1 basis-40 items-start gap-3">
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <div>
        <Paragraph className="font-medium">{label}</Paragraph>
        <Paragraph className="text-sm" tone="muted">
          {connected ? t('authentication.connected') : t('authentication.notConnected')}
        </Paragraph>
        {hint ? (
          <Paragraph className="text-sm" tone="muted">
            {hint}
          </Paragraph>
        ) : null}
      </div>
    </div>
  );
}
