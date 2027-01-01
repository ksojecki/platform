import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { TENANT_NAME_MAX_LENGTH, type TenantSummary } from '@ksojecki/platform-shared/contracts';
import { Button } from '@ksojecki/purpose-ui/actions';
import { Alert } from '@ksojecki/purpose-ui/feedback';
import { Input } from '@ksojecki/purpose-ui/forms';
import { ConfirmDialog } from '@ksojecki/purpose-ui/overlays';
import { Paragraph } from '@ksojecki/purpose-ui/typography';
import { useAuth } from '../auth/AuthProvider';
import { useTenant } from './TenantProvider';
import { deleteTenantRequest, removeTenantMember, updateTenantRequest } from './tenantsApi';

export interface TenantGeneralSectionProps {
  tenant: TenantSummary;
  displayName: string;
  onSpaceExited: () => Promise<void>;
}

function TenantGeneralForm({
  initialName,
  onRenamed,
  tenant,
}: {
  initialName: string;
  onRenamed: () => Promise<void>;
  tenant: TenantSummary;
}) {
  const { t } = useTranslation('tenants');
  const { handleTenantError } = useTenant();
  const [nameInput, setNameInput] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function saveRename(trimmed: string) {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      await updateTenantRequest(tenant.id, { name: trimmed });
      await onRenamed();
      setMessage(t('settings.renamed'));
    } catch (err) {
      if (!handleTenantError(err)) {
        setError(err instanceof Error ? err.message : t('settings.renameFailed'));
      }
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setError(t('create.nameRequired'));
      return;
    }
    void saveRename(trimmed);
  }

  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex flex-col gap-4 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
      >
        <div className="min-w-0 flex-1">
          <Input
            label={t('create.nameLabel')}
            maxLength={TENANT_NAME_MAX_LENGTH}
            onChange={(event) => {
              setNameInput(event.target.value);
            }}
            value={nameInput}
          />
        </div>
        <Button isLoading={saving} purpose="confirm" type="submit">
          {t('settings.saveName')}
        </Button>
      </form>
      {message ? <Alert purpose="success">{message}</Alert> : null}
      {error ? <Alert purpose="error">{error}</Alert> : null}
    </div>
  );
}

function TenantExitDialogs({
  deleteOpen,
  displayName,
  leaveOpen,
  onCancelDelete,
  onCancelLeave,
  onConfirmDelete,
  onConfirmLeave,
}: {
  deleteOpen: boolean;
  displayName: string;
  leaveOpen: boolean;
  onCancelDelete: () => void;
  onCancelLeave: () => void;
  onConfirmDelete: () => void;
  onConfirmLeave: () => void;
}) {
  const { t } = useTranslation('tenants');
  return (
    <>
      <ConfirmDialog
        cancelLabel={t('actions.cancel')}
        confirmLabel={t('settings.deleteSpaceConfirm')}
        onCancel={onCancelDelete}
        onConfirm={onConfirmDelete}
        open={deleteOpen}
        purpose="delete"
        size="sm"
        title={t('settings.deleteSpaceTitle')}
      >
        <Paragraph>{t('settings.deleteSpacePrompt', { name: displayName })}</Paragraph>
      </ConfirmDialog>
      <ConfirmDialog
        cancelLabel={t('actions.cancel')}
        confirmLabel={t('settings.leaveSpaceConfirm')}
        onCancel={onCancelLeave}
        onConfirm={onConfirmLeave}
        open={leaveOpen}
        purpose="delete"
        size="sm"
        title={t('settings.leaveSpaceTitle')}
      >
        <Paragraph>{t('settings.leaveSpacePrompt', { name: displayName })}</Paragraph>
      </ConfirmDialog>
    </>
  );
}

export function TenantGeneralSection({
  tenant,
  displayName,
  onSpaceExited,
}: TenantGeneralSectionProps) {
  const { t } = useTranslation('tenants');
  const { user } = useAuth();
  const { handleTenantError, refreshTenants } = useTenant();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const isOwner = tenant.role === 'owner';

  async function confirmExit(kind: 'delete' | 'leave') {
    if (kind === 'leave' && !user) {
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      await (kind === 'delete'
        ? deleteTenantRequest(tenant.id)
        : removeTenantMember(tenant.id, user!.id));
      setDeleteOpen(false);
      setLeaveOpen(false);
      await onSpaceExited();
    } catch (err) {
      if (!handleTenantError(err)) {
        setActionError(
          err instanceof Error
            ? err.message
            : t(kind === 'delete' ? 'settings.deleteFailed' : 'settings.leaveFailed'),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {isOwner ? (
        <TenantGeneralForm
          initialName={tenant.name}
          key={`${tenant.id}:${tenant.name}`}
          onRenamed={() => refreshTenants(tenant.id).then(() => undefined)}
          tenant={tenant}
        />
      ) : (
        <Paragraph tone="muted">
          {t('settings.memberRoleSummary', { role: t(`roles.${tenant.role}`) })}
        </Paragraph>
      )}
      {actionError ? <Alert purpose="error">{actionError}</Alert> : null}
      <div className="flex flex-wrap gap-3">
        {isOwner && tenant.kind === 'shared' ? (
          <Button disabled={busy} onClick={() => setDeleteOpen(true)} purpose="delete">
            {t('settings.deleteSpaceAction')}
          </Button>
        ) : null}
        {!(tenant.kind === 'personal' && isOwner) ? (
          <Button disabled={busy} onClick={() => setLeaveOpen(true)} purpose="dismiss">
            {t('settings.leaveSpaceAction')}
          </Button>
        ) : null}
      </div>
      <TenantExitDialogs
        deleteOpen={deleteOpen}
        displayName={displayName}
        leaveOpen={leaveOpen}
        onCancelDelete={() => setDeleteOpen(false)}
        onCancelLeave={() => setLeaveOpen(false)}
        onConfirmDelete={() => void confirmExit('delete')}
        onConfirmLeave={() => void confirmExit('leave')}
      />
    </div>
  );
}
