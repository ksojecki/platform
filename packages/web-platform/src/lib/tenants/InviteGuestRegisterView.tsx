import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import {
  MIN_PASSWORD_LENGTH,
  type PublicInvitationInfo,
} from '@ksojecki/platform-shared/contracts';
import { Button } from '@ksojecki/purpose-ui/actions';
import { Alert } from '@ksojecki/purpose-ui/feedback';
import { Input } from '@ksojecki/purpose-ui/forms';
import { Divider } from '@ksojecki/purpose-ui/layout';
import { Link } from '@ksojecki/purpose-ui/navigation';
import { Paragraph } from '@ksojecki/purpose-ui/typography';
import { useAuth } from '../auth/AuthProvider';
import { buildAuthPageHref } from '../auth/nextPath';
import { registerSchema } from '../auth/schemas/registerSchema';
import { rememberActiveTenantId, useOptionalTenant } from './TenantProvider';
import { registerFromInvitation } from './tenantsApi';

interface GuestRegisterValues {
  name: string;
  surname: string;
  email: string;
  password: string;
}

function validateGuestRegister(
  values: GuestRegisterValues,
  t: ReturnType<typeof useTranslation<'tenants'>>['t'],
  tAuth: ReturnType<typeof useTranslation<'auth'>>['t'],
): string | null {
  if (!values.email.trim() || !values.name.trim() || !values.surname.trim() || !values.password) {
    return t('invite.fieldsRequired');
  }
  if (!registerSchema.shape.email.safeParse(values.email.trim()).success) {
    return tAuth('register.emailInvalid');
  }
  if (values.password.length < MIN_PASSWORD_LENGTH) {
    return tAuth('register.passwordMinLength');
  }
  return null;
}

function InviteGuestRegisterFields({
  emailLocked,
  onChange,
  values,
}: {
  emailLocked: boolean;
  onChange: (patch: Partial<GuestRegisterValues>) => void;
  values: GuestRegisterValues;
}) {
  const { t: tAuth } = useTranslation('auth');
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          autoComplete="given-name"
          label={tAuth('register.nameLabel')}
          onChange={(event) => onChange({ name: event.target.value })}
          value={values.name}
        />
        <Input
          autoComplete="family-name"
          label={tAuth('register.surnameLabel')}
          onChange={(event) => onChange({ surname: event.target.value })}
          value={values.surname}
        />
      </div>
      <Input
        autoComplete="email"
        disabled={emailLocked}
        label={tAuth('emailLabel')}
        onChange={(event) => onChange({ email: event.target.value })}
        type="email"
        value={values.email}
      />
      <Input
        autoComplete="new-password"
        label={tAuth('passwordLabel')}
        onChange={(event) => onChange({ password: event.target.value })}
        type="password"
        value={values.password}
      />
    </>
  );
}

function buildRegisterPayload(values: GuestRegisterValues) {
  return {
    email: values.email.trim(),
    name: values.name.trim(),
    surname: values.surname.trim(),
    password: values.password,
  };
}

export function InviteGuestRegisterView({
  homeTo,
  invitation,
  loginTo,
  token,
}: {
  homeTo: string;
  invitation: PublicInvitationInfo;
  loginTo: string;
  token: string;
}) {
  const { t } = useTranslation('tenants');
  const { t: tAuth } = useTranslation('auth');
  const { refreshSession } = useAuth();
  const tenantContext = useOptionalTenant();
  const navigate = useNavigate();
  const [values, setValues] = useState<GuestRegisterValues>({
    name: '',
    surname: '',
    email: invitation.email ?? '',
    password: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitRegister() {
    setSubmitting(true);
    setError(null);
    try {
      const response = await registerFromInvitation(token, buildRegisterPayload(values));
      rememberActiveTenantId(response.user.id, response.tenant.id);
      await refreshSession();
      await tenantContext?.refreshTenants(response.tenant.id);
      await navigate(homeTo, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('invite.registerFailed'));
      setSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const validationError = validateGuestRegister(values, t, tAuth);
    if (validationError) {
      setError(validationError);
      return;
    }
    void submitRegister();
  }

  return (
    <div className="flex flex-col gap-4">
      <Paragraph>
        {t('invite.summary', { space: invitation.tenantName, role: t(`roles.${invitation.role}`) })}
      </Paragraph>
      <Paragraph tone="muted">
        {t('invite.existingAccountPrompt')}{' '}
        <Link to={buildAuthPageHref(loginTo, `/invite/${encodeURIComponent(token)}`)}>
          {tAuth('register.loginLink')}
        </Link>
      </Paragraph>
      <Divider className="my-0">{tAuth('or')}</Divider>
      <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit}>
        <InviteGuestRegisterFields
          emailLocked={invitation.email !== null}
          onChange={(patch) => setValues((prev) => ({ ...prev, ...patch }))}
          values={values}
        />
        {error ? <Alert purpose="error">{error}</Alert> : null}
        <Button isLoading={submitting} purpose="confirm" type="submit">
          {submitting ? t('invite.creatingAccount') : t('invite.createAndJoin')}
        </Button>
      </form>
    </div>
  );
}
