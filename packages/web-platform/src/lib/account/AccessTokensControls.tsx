import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  PERSONAL_ACCESS_TOKEN_MAX_TTL_DAYS,
  PERSONAL_ACCESS_TOKEN_NAME_MAX_LENGTH,
  type PersonalAccessTokenSummary,
} from '@ksojecki/platform-shared/contracts';
import { Button, CopyButton } from '@ksojecki/purpose-ui/actions';
import { DataTable, type DataTableColumn } from '@ksojecki/purpose-ui/data';
import { Alert, Badge } from '@ksojecki/purpose-ui/feedback';
import { Checkbox, Input, NumberInput } from '@ksojecki/purpose-ui/forms';
import { Paragraph } from '@ksojecki/purpose-ui/typography';
import type { AccessTokenFormValues } from './accessTokenForm';

export interface TokenCreateFormProps {
  values: AccessTokenFormValues;
  submitting: boolean;
  onChange: (patch: Partial<AccessTokenFormValues>) => void;
  onSubmit: (event: FormEvent) => void;
}

export function TokenCreateForm({ values, submitting, onChange, onSubmit }: TokenCreateFormProps) {
  const { t } = useTranslation('account');

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <Input
            label={t('accessTokens.nameLabel')}
            maxLength={PERSONAL_ACCESS_TOKEN_NAME_MAX_LENGTH}
            onChange={(event) => {
              onChange({ name: event.target.value });
            }}
            placeholder={t('accessTokens.namePlaceholder')}
            required
            type="text"
            value={values.name}
          />
        </div>
        <div className="sm:w-44">
          <NumberInput
            label={t('accessTokens.expiresInDaysLabel')}
            max={PERSONAL_ACCESS_TOKEN_MAX_TTL_DAYS}
            min={1}
            onValueChange={(expiresInDays) => {
              onChange({ expiresInDays });
            }}
            step={1}
            unit={t('accessTokens.expiresUnit')}
            value={values.expiresInDays}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <fieldset className="flex flex-wrap items-center gap-4">
          <legend className="mb-1 text-sm font-medium">{t('accessTokens.scopesLabel')}</legend>
          <Checkbox
            checked={values.readScope}
            label={t('accessTokens.scopeRead')}
            onChange={(event) => {
              onChange({ readScope: event.target.checked });
            }}
          />
          <Checkbox
            checked={values.writeScope}
            label={t('accessTokens.scopeWrite')}
            onChange={(event) => {
              onChange({ writeScope: event.target.checked });
            }}
          />
        </fieldset>

        <Button isLoading={submitting} purpose="create" type="submit">
          {submitting ? t('accessTokens.creatingAction') : t('accessTokens.createAction')}
        </Button>
      </div>
    </form>
  );
}

export function CreatedTokenBanner({
  plaintext,
  onDismiss,
}: {
  plaintext: string;
  onDismiss: () => void;
}) {
  const { t } = useTranslation('account');

  return (
    <Alert emphasis="high" purpose="warning">
      <div className="flex flex-col gap-2">
        <Paragraph>{t('accessTokens.createdNotice')}</Paragraph>
        <div className="flex flex-wrap items-center gap-2">
          <code className="break-all font-mono text-sm">{plaintext}</code>
          <CopyButton
            copiedLabel={t('accessTokens.copied')}
            iconOnly={false}
            label={t('accessTokens.copyToken')}
            purpose="confirm"
            size="sm"
            value={plaintext}
          />
          <Button onClick={onDismiss} purpose="dismiss" size="sm" type="button">
            {t('accessTokens.dismissAction')}
          </Button>
        </div>
      </div>
    </Alert>
  );
}

function TokenStatusBadge({ token, now }: { token: PersonalAccessTokenSummary; now: number }) {
  const { t } = useTranslation('account');
  if (token.revokedAt !== null) {
    return <Badge purpose="error">{t('accessTokens.revokedStatus')}</Badge>;
  }
  if (token.expiresAt <= now) {
    return <Badge purpose="warning">{t('accessTokens.expiredStatus')}</Badge>;
  }
  return <Badge purpose="success">{t('accessTokens.activeStatus')}</Badge>;
}

function AccessTokenScopes({ scopes }: { scopes: PersonalAccessTokenSummary['scopes'] }) {
  const { t } = useTranslation('account');
  return (
    <div className="flex flex-wrap gap-1">
      {scopes.map((scope) => (
        <Badge key={scope} purpose="tag" size="sm">
          {scope === 'read' ? t('accessTokens.scopeRead') : t('accessTokens.scopeWrite')}
        </Badge>
      ))}
    </div>
  );
}

export function AccessTokensTable({
  tokens,
  now,
  onRequestRevoke,
}: {
  tokens: PersonalAccessTokenSummary[];
  now: number;
  onRequestRevoke: (token: PersonalAccessTokenSummary) => void;
}) {
  const { t, i18n } = useTranslation('account');
  const dateFormatter = new Intl.DateTimeFormat(i18n.language || 'en', { dateStyle: 'medium' });

  const columns: DataTableColumn<PersonalAccessTokenSummary>[] = [
    {
      id: 'name',
      header: t('accessTokens.nameColumn'),
      render: (token) => <span className="font-medium">{token.name}</span>,
    },
    {
      id: 'prefix',
      header: t('accessTokens.prefixColumn'),
      render: (token) => <code className="font-mono text-xs">{token.prefix}…</code>,
    },
    {
      id: 'scopes',
      header: t('accessTokens.scopesColumn'),
      render: (token) => <AccessTokenScopes scopes={token.scopes} />,
    },
    {
      id: 'createdAt',
      header: t('accessTokens.createdColumn'),
      render: (token) => dateFormatter.format(new Date(token.createdAt)),
    },
    {
      id: 'expiresAt',
      header: t('accessTokens.expiresColumn'),
      render: (token) => dateFormatter.format(new Date(token.expiresAt)),
    },
    {
      id: 'lastUsedAt',
      header: t('accessTokens.lastUsedColumn'),
      render: (token) =>
        token.lastUsedAt === null
          ? t('accessTokens.neverUsed')
          : dateFormatter.format(new Date(token.lastUsedAt)),
    },
    {
      id: 'status',
      header: t('accessTokens.statusColumn'),
      render: (token) => <TokenStatusBadge now={now} token={token} />,
    },
    {
      id: 'actions',
      header: t('accessTokens.actionsColumn'),
      className: 'text-right',
      render: (token) =>
        token.revokedAt === null ? (
          <Button
            emphasis="low"
            onClick={() => onRequestRevoke(token)}
            purpose="delete"
            size="sm"
            type="button"
          >
            {t('accessTokens.revokeAction')}
          </Button>
        ) : null,
    },
  ];

  return (
    <DataTable
      columns={columns}
      empty={<Paragraph tone="muted">{t('accessTokens.empty')}</Paragraph>}
      label={t('accessTokens.tableLabel')}
      rows={tokens}
    />
  );
}
