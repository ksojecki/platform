import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import type { PublicInvitationInfo } from '@ksojecki/platform-shared/contracts';
import { Button } from '@ksojecki/purpose-ui/actions';
import { Alert } from '@ksojecki/purpose-ui/feedback';
import { Link } from '@ksojecki/purpose-ui/navigation';
import { Paragraph } from '@ksojecki/purpose-ui/typography';
import { AuthPageLayout } from '../auth/AuthPageLayout';
import { useAuth } from '../auth/AuthProvider';
import { LoadingState } from '../shell/LoadingState';
import { InviteGuestRegisterView } from './InviteGuestRegisterView';
import { useOptionalTenant } from './TenantProvider';
import { acceptInvitation, inspectInvitation } from './tenantsApi';

export interface InviteAcceptPageProps {
  brandLabel: string;
  homeTo?: string;
  loginTo?: string;
}

interface InviteInspectionState {
  token: string;
  status: 'ready' | 'unavailable';
  invitation: PublicInvitationInfo | null;
}

function useInspectInvitation(token: string) {
  const [state, setState] = useState<InviteInspectionState | null>(null);

  useEffect(() => {
    let active = true;
    void inspectInvitation(token)
      .then((info) => {
        if (active) {
          setState({ token, status: 'ready', invitation: info });
        }
        return info;
      })
      .catch(() => {
        if (active) {
          setState({ token, status: 'unavailable', invitation: null });
        }
      });
    return () => {
      active = false;
    };
  }, [token]);

  if (state === null || state.token !== token) {
    return { loadState: 'loading' as const, invitation: null };
  }
  return { loadState: state.status, invitation: state.invitation };
}

function InviteSignedInView({
  homeTo,
  invitation,
  token,
}: {
  homeTo: string;
  invitation: PublicInvitationInfo;
  token: string;
}) {
  const { t } = useTranslation('tenants');
  const tenantContext = useOptionalTenant();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAccept() {
    setSubmitting(true);
    setError(null);
    try {
      const response = await acceptInvitation(token);
      if (tenantContext) {
        await tenantContext.refreshTenants(response.tenant.id);
      }
      await navigate(homeTo, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('invite.acceptFailed'));
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Paragraph>
        {t('invite.summary', {
          space: invitation.tenantName,
          role: t(`roles.${invitation.role}`),
        })}
      </Paragraph>
      {error ? <Alert purpose="error">{error}</Alert> : null}
      <Button
        isLoading={submitting}
        onClick={() => {
          void handleAccept();
        }}
        purpose="confirm"
      >
        {submitting ? t('invite.joining') : t('invite.joinAction')}
      </Button>
    </div>
  );
}

function InviteBody({
  authStatus,
  homeTo,
  invitation,
  loadState,
  loginTo,
  token,
}: {
  authStatus: string;
  homeTo: string;
  invitation: PublicInvitationInfo | null;
  loadState: 'loading' | 'ready' | 'unavailable';
  loginTo: string;
  token: string;
}) {
  const { t } = useTranslation('tenants');
  if (loadState === 'loading' || authStatus === 'loading') {
    return <LoadingState />;
  }
  if (loadState === 'unavailable' || invitation === null) {
    const isAuthed = authStatus === 'authenticated';
    return (
      <div className="flex flex-col gap-4">
        <Alert purpose="error">{t('invite.unavailable')}</Alert>
        <Link to={isAuthed ? homeTo : loginTo}>
          {isAuthed ? t('invite.backHome') : t('invite.goToLogin')}
        </Link>
      </div>
    );
  }
  if (authStatus === 'authenticated') {
    return <InviteSignedInView homeTo={homeTo} invitation={invitation} token={token} />;
  }
  return (
    <InviteGuestRegisterView
      homeTo={homeTo}
      invitation={invitation}
      key={invitation.tenantId}
      loginTo={loginTo}
      token={token}
    />
  );
}

export function InviteAcceptPage({
  brandLabel,
  homeTo = '/',
  loginTo = '/login',
}: InviteAcceptPageProps) {
  const { token = '' } = useParams<{ token: string }>();
  const { t } = useTranslation('tenants');
  const { status: authStatus } = useAuth();
  const { invitation, loadState } = useInspectInvitation(token);

  return (
    <AuthPageLayout
      brandLabel={brandLabel}
      redirectTo={homeTo}
      showOAuth={false}
      title={t('invite.title')}
    >
      <InviteBody
        authStatus={authStatus}
        homeTo={homeTo}
        invitation={invitation}
        loadState={loadState}
        loginTo={loginTo}
        token={token}
      />
    </AuthPageLayout>
  );
}
