import { useId, useState, type FormEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { TENANT_NAME_MAX_LENGTH } from '@ksojecki/platform-shared/contracts';
import { Button } from '@ksojecki/purpose-ui/actions';
import { Alert } from '@ksojecki/purpose-ui/feedback';
import { Input } from '@ksojecki/purpose-ui/forms';
import { ModalWindow, type ModalWindowApi } from '@ksojecki/purpose-ui/overlays';
import { useTenant } from './TenantProvider';

export interface CreateTenantDialogProps {
  api: RefObject<ModalWindowApi | null>;
  onCreated?: (tenantId: string) => void;
}

function validateTenantName(
  name: string,
  t: ReturnType<typeof useTranslation<'tenants'>>['t'],
): string | null {
  const trimmed = name.trim();
  if (!trimmed) {
    return t('create.nameRequired');
  }
  if (trimmed.length > TENANT_NAME_MAX_LENGTH) {
    return t('create.nameTooLong', { max: TENANT_NAME_MAX_LENGTH });
  }
  return null;
}

function CreateTenantDialogActions({
  formId,
  onCancel,
  submitting,
  t,
}: {
  formId: string;
  onCancel: () => void;
  submitting: boolean;
  t: ReturnType<typeof useTranslation<'tenants'>>['t'];
}) {
  return (
    <>
      <Button disabled={submitting} onClick={onCancel} purpose="dismiss">
        {t('actions.cancel')}
      </Button>
      <Button form={formId} isLoading={submitting} purpose="confirm" type="submit">
        {submitting ? t('create.submitting') : t('create.submit')}
      </Button>
    </>
  );
}

export function CreateTenantDialog({ api, onCreated }: CreateTenantDialogProps) {
  const { t } = useTranslation('tenants');
  const { createTenant } = useTenant();
  const [name, setName] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const formId = useId();

  function resetState() {
    setName('');
    setFieldError(null);
    setSubmitError(null);
    setSubmitting(false);
  }

  async function submitCreate() {
    setFieldError(null);
    setSubmitError(null);
    setSubmitting(true);
    try {
      const created = await createTenant(name.trim());
      api.current?.close();
      resetState();
      onCreated?.(created.id);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : t('create.failed'));
      setSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const validationError = validateTenantName(name, t);
    if (validationError) {
      setFieldError(validationError);
      return;
    }
    void submitCreate();
  }

  return (
    <ModalWindow
      actions={
        <CreateTenantDialogActions
          formId={formId}
          onCancel={() => {
            api.current?.close();
            resetState();
          }}
          submitting={submitting}
          t={t}
        />
      }
      api={api}
      closeLabel={t('actions.close')}
      onClose={resetState}
      size="sm"
      title={t('create.title')}
    >
      <form className="flex flex-col gap-4" id={formId} noValidate onSubmit={handleSubmit}>
        <Input
          error={fieldError ?? undefined}
          label={t('create.nameLabel')}
          maxLength={TENANT_NAME_MAX_LENGTH}
          onChange={(event) => {
            setName(event.target.value);
            if (fieldError) {
              setFieldError(null);
            }
          }}
          placeholder={t('create.namePlaceholder')}
          value={name}
        />
        {submitError ? <Alert purpose="error">{submitError}</Alert> : null}
      </form>
    </ModalWindow>
  );
}
