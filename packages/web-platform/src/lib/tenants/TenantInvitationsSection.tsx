import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  TenantInvitationSummary,
  TenantRole,
  TenantSummary,
} from '@ksojecki/platform-shared/contracts';
import { Button, CopyButton } from '@ksojecki/purpose-ui/actions';
import { DataTable, type DataTableColumn } from '@ksojecki/purpose-ui/data';
import { Alert, Badge } from '@ksojecki/purpose-ui/feedback';
import { Input, Select } from '@ksojecki/purpose-ui/forms';
import { Paragraph } from '@ksojecki/purpose-ui/typography';
import { createTenantInvitation, revokeTenantInvitation } from './tenantsApi';

export interface TenantInvitationsSectionProps {
  tenant: TenantSummary;
  invitations: TenantInvitationSummary[];
  onChanged: () => Promise<void>;
}

function InvitationCreateForm({
  allowedRoles,
  email,
  onEmailChange,
  onRoleChange,
  onSubmit,
  role,
  submitting,
}: {
  allowedRoles: TenantRole[];
  email: string;
  onEmailChange: (value: string) => void;
  onRoleChange: (value: TenantRole) => void;
  onSubmit: (event: FormEvent) => void;
  role: TenantRole;
  submitting: boolean;
}) {
  const { t } = useTranslation('tenants');
  return (
    <form className="flex flex-col gap-4 sm:flex-row sm:items-end" onSubmit={onSubmit}>
      <div className="sm:w-40">
        <Select
          label={t('invitations.roleLabel')}
          onChange={(event) => {
            onRoleChange(event.target.value as TenantRole);
          }}
          value={role}
        >
          {allowedRoles.map((option) => (
            <option key={option} value={option}>
              {t(`roles.${option}`)}
            </option>
          ))}
        </Select>
      </div>
      <div className="min-w-0 flex-1">
        <Input
          label={t('invitations.emailLabel')}
          onChange={(event) => {
            onEmailChange(event.target.value);
          }}
          placeholder={t('invitations.emailPlaceholder')}
          type="email"
          value={email}
        />
      </div>
      <Button isLoading={submitting} purpose="confirm" type="submit">
        {t('invitations.createAction')}
      </Button>
    </form>
  );
}

function PendingInvitationsTable({
  invitations,
  onRevoke,
  revokingId,
}: {
  invitations: TenantInvitationSummary[];
  onRevoke: (invitationId: string) => void;
  revokingId: string | null;
}) {
  const { t, i18n } = useTranslation('tenants');
  const dateFormatter = new Intl.DateTimeFormat(i18n.language || 'en', { dateStyle: 'medium' });

  const columns: DataTableColumn<TenantInvitationSummary>[] = [
    {
      id: 'recipient',
      header: t('invitations.recipientColumn'),
      render: (invitation) => invitation.email ?? t('invitations.anyoneWithLink'),
    },
    {
      id: 'role',
      header: t('invitations.roleColumn'),
      render: (invitation) => <Badge>{t(`roles.${invitation.role}`)}</Badge>,
    },
    {
      id: 'expiresAt',
      header: t('invitations.expiresColumn'),
      render: (invitation) => dateFormatter.format(new Date(invitation.expiresAt)),
    },
    {
      id: 'actions',
      header: t('members.actionsColumn'),
      className: 'text-right',
      render: (invitation) => (
        <Button
          disabled={revokingId === invitation.id}
          onClick={() => {
            onRevoke(invitation.id);
          }}
          purpose="delete"
          size="sm"
        >
          {t('invitations.revokeAction')}
        </Button>
      ),
    },
  ];

  return (
    <DataTable
      columns={columns}
      empty={<Paragraph tone="muted">{t('invitations.empty')}</Paragraph>}
      label={t('invitations.tableLabel')}
      rows={invitations}
    />
  );
}

function CreatedInvitationAlert({ link }: { link: string }) {
  const { t } = useTranslation('tenants');
  return (
    <Alert purpose="info">
      <div className="flex flex-col gap-2">
        <Paragraph>{t('invitations.linkCreatedNotice')}</Paragraph>
        <div className="flex flex-wrap items-center gap-2">
          <code className="break-all text-sm">{link}</code>
          <CopyButton
            copiedLabel={t('invitations.copied')}
            iconOnly={false}
            label={t('invitations.copyLink')}
            purpose="confirm"
            size="sm"
            value={link}
          />
        </div>
      </div>
    </Alert>
  );
}

export function TenantInvitationsSection({
  tenant,
  invitations,
  onChanged,
}: TenantInvitationsSectionProps) {
  const { t } = useTranslation('tenants');
  const [role, setRole] = useState<TenantRole>('viewer');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [createdLink, setCreatedLink] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const allowedRoles: TenantRole[] =
    tenant.kind === 'personal' ? ['viewer', 'editor'] : ['viewer', 'editor', 'owner'];

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const response = await createTenantInvitation(tenant.id, {
        role,
        email: email.trim() || undefined,
      });
      const origin = typeof window === 'undefined' ? '' : window.location.origin;
      setCreatedLink(`${origin}/invite/${response.token}`);
      setEmail('');
      await onChanged();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : t('invitations.createFailed'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevoke(invitationId: string) {
    setRevokingId(invitationId);
    setErrorMessage(null);
    try {
      await revokeTenantInvitation(tenant.id, invitationId);
      await onChanged();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : t('invitations.revokeFailed'));
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <InvitationCreateForm
        allowedRoles={allowedRoles}
        email={email}
        onEmailChange={setEmail}
        onRoleChange={setRole}
        onSubmit={(event) => void handleCreate(event)}
        role={role}
        submitting={submitting}
      />
      {errorMessage ? <Alert purpose="error">{errorMessage}</Alert> : null}
      {createdLink ? <CreatedInvitationAlert link={createdLink} /> : null}
      <PendingInvitationsTable
        invitations={invitations}
        onRevoke={(id) => void handleRevoke(id)}
        revokingId={revokingId}
      />
    </div>
  );
}
