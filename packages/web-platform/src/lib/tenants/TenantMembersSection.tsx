import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TenantMember, TenantRole, TenantSummary } from '@ksojecki/platform-shared/contracts';
import { Button } from '@ksojecki/purpose-ui/actions';
import { Avatar, DataTable, type DataTableColumn } from '@ksojecki/purpose-ui/data';
import { Alert, Badge } from '@ksojecki/purpose-ui/feedback';
import { Select } from '@ksojecki/purpose-ui/forms';
import { ConfirmDialog } from '@ksojecki/purpose-ui/overlays';
import { Paragraph } from '@ksojecki/purpose-ui/typography';
import { useAuth } from '../auth/AuthProvider';
import { removeTenantMember, updateTenantMemberRole } from './tenantsApi';

export interface TenantMembersSectionProps {
  tenant: TenantSummary;
  members: TenantMember[];
  onChanged: () => Promise<void>;
}

function getMemberPermissions(
  tenant: TenantSummary,
  member: TenantMember,
  currentUserId: string | undefined,
) {
  const isOwner = tenant.role === 'owner';
  const isSelf = member.userId === currentUserId;
  const isPersonalOwner = tenant.kind === 'personal' && member.role === 'owner';
  return {
    isOwner,
    isSelf,
    canEditRole: isOwner && !isPersonalOwner,
    canRemove: isOwner && !isSelf && !isPersonalOwner,
    roleOptions: (tenant.kind === 'personal'
      ? ['editor', 'viewer']
      : ['owner', 'editor', 'viewer']) as TenantRole[],
  };
}

function MemberIdentityCell({ member, isSelf }: { member: TenantMember; isSelf: boolean }) {
  const { t } = useTranslation('tenants');
  return (
    <div className="flex items-center gap-3">
      <Avatar decorative name={member.displayName} size="sm" src={member.avatarUrl ?? undefined} />
      <div className="min-w-0">
        <div className="font-medium text-base-content">
          {member.displayName}
          {isSelf ? ` (${t('members.you')})` : ''}
        </div>
        <div className="text-sm text-base-content/70">{member.email}</div>
      </div>
    </div>
  );
}

function MemberRoleCell({
  busy,
  canEditRole,
  member,
  onChangeRole,
  roleOptions,
}: {
  busy: boolean;
  canEditRole: boolean;
  member: TenantMember;
  onChangeRole: (member: TenantMember, role: TenantRole) => void;
  roleOptions: TenantRole[];
}) {
  const { t } = useTranslation('tenants');
  if (!canEditRole) {
    return <Badge>{t(`roles.${member.role}`)}</Badge>;
  }
  return (
    <Select
      aria-label={t('members.roleFor', { name: member.displayName })}
      className="min-w-28"
      controlSize="sm"
      disabled={busy}
      fullWidth={false}
      onChange={(event) => onChangeRole(member, event.target.value as TenantRole)}
      value={member.role}
    >
      {roleOptions.map((role) => (
        <option key={role} value={role}>
          {t(`roles.${role}`)}
        </option>
      ))}
    </Select>
  );
}

function TenantMembersTable({
  busyUserId,
  currentUserId,
  members,
  onChangeRole,
  onRequestRemove,
  tenant,
}: {
  busyUserId: string | null;
  currentUserId: string | undefined;
  members: TenantMember[];
  onChangeRole: (member: TenantMember, role: TenantRole) => void;
  onRequestRemove: (member: TenantMember) => void;
  tenant: TenantSummary;
}) {
  const { t } = useTranslation('tenants');
  const isOwner = tenant.role === 'owner';

  const columns: DataTableColumn<TenantMember>[] = [
    {
      id: 'member',
      header: t('members.memberColumn'),
      render: (member) => (
        <MemberIdentityCell isSelf={member.userId === currentUserId} member={member} />
      ),
    },
    {
      id: 'role',
      header: t('members.roleColumn'),
      render: (member) => {
        const perms = getMemberPermissions(tenant, member, currentUserId);
        return (
          <MemberRoleCell
            busy={busyUserId === member.userId}
            canEditRole={perms.canEditRole}
            member={member}
            onChangeRole={onChangeRole}
            roleOptions={perms.roleOptions}
          />
        );
      },
    },
    {
      id: 'actions',
      header: t('members.actionsColumn'),
      className: 'text-right',
      hidden: !isOwner,
      render: (member) => {
        const perms = getMemberPermissions(tenant, member, currentUserId);
        return perms.canRemove ? (
          <Button
            disabled={busyUserId === member.userId}
            onClick={() => onRequestRemove(member)}
            purpose="delete"
            size="sm"
          >
            {t('members.removeAction')}
          </Button>
        ) : null;
      },
    },
  ];

  return (
    <DataTable
      columns={columns}
      getRowKey={(member) => member.userId}
      label={t('members.tableLabel')}
      rows={members}
    />
  );
}

function RemoveMemberConfirmDialog({
  member,
  onCancel,
  onConfirm,
}: {
  member: TenantMember | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation('tenants');
  return (
    <ConfirmDialog
      cancelLabel={t('actions.cancel')}
      confirmLabel={t('members.removeConfirm')}
      onCancel={onCancel}
      onConfirm={onConfirm}
      open={member !== null}
      purpose="delete"
      size="sm"
      title={t('members.removeTitle')}
    >
      <Paragraph>{t('members.removePrompt', { name: member?.displayName ?? '' })}</Paragraph>
    </ConfirmDialog>
  );
}

export function TenantMembersSection({ tenant, members, onChanged }: TenantMembersSectionProps) {
  const { t } = useTranslation('tenants');
  const { user } = useAuth();
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<TenantMember | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function runMemberAction(
    userId: string,
    action: () => Promise<void>,
    successMsg: string,
    fallbackErr: string,
  ) {
    setBusyUserId(userId);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await action();
      setStatusMessage(successMsg);
      await onChanged();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : fallbackErr);
    } finally {
      setBusyUserId(null);
    }
  }

  function handleRoleChange(target: TenantMember, role: TenantRole) {
    void runMemberAction(
      target.userId,
      () => updateTenantMemberRole(tenant.id, target.userId, { role }).then(() => undefined),
      t('members.roleUpdated', { name: target.displayName }),
      t('members.roleUpdateFailed'),
    );
  }

  function handleConfirmRemove() {
    if (!confirmRemove) {
      return;
    }
    const target = confirmRemove;
    void runMemberAction(
      target.userId,
      async () => {
        await removeTenantMember(tenant.id, target.userId);
        setConfirmRemove(null);
      },
      t('members.removed', { name: target.displayName }),
      t('members.removeFailed'),
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {statusMessage ? <Alert purpose="success">{statusMessage}</Alert> : null}
      {errorMessage ? <Alert purpose="error">{errorMessage}</Alert> : null}
      <TenantMembersTable
        busyUserId={busyUserId}
        currentUserId={user?.id}
        members={members}
        onChangeRole={handleRoleChange}
        onRequestRemove={setConfirmRemove}
        tenant={tenant}
      />
      <RemoveMemberConfirmDialog
        member={confirmRemove}
        onCancel={() => setConfirmRemove(null)}
        onConfirm={handleConfirmRemove}
      />
    </div>
  );
}
