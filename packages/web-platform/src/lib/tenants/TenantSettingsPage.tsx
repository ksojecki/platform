import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type {
  TenantInvitationSummary,
  TenantMember,
  TenantSummary,
} from '@ksojecki/platform-shared/contracts';
import { Badge } from '@ksojecki/purpose-ui/feedback';
import { Divider, PageContainer, PageHeader, Section } from '@ksojecki/purpose-ui/layout';
import { ErrorState } from '../shell/ErrorState';
import { LoadingState } from '../shell/LoadingState';
import { TenantGeneralSection } from './TenantGeneralSection';
import { TenantInvitationsSection } from './TenantInvitationsSection';
import { TenantMembersSection } from './TenantMembersSection';
import { useTenant } from './TenantProvider';
import { listTenantInvitations, listTenantMembers } from './tenantsApi';

export interface TenantSettingsPageProps {
  homeTo?: string;
}

interface TenantDetailsState {
  forTenantId: string | null;
  members: TenantMember[];
  invitations: TenantInvitationSummary[];
  error: string | null;
}

const EMPTY_DETAILS: TenantDetailsState = {
  forTenantId: null,
  members: [],
  invitations: [],
  error: null,
};

async function fetchTenantDetails(tenantId: string, isOwner: boolean) {
  if (!isOwner) {
    return { members: [], invitations: [] };
  }
  const [membersRes, invitationsRes] = await Promise.all([
    listTenantMembers(tenantId),
    listTenantInvitations(tenantId),
  ]);
  return { members: membersRes.members, invitations: invitationsRes.invitations };
}

function useTenantDetails(tenantId: string | null, isOwner: boolean) {
  const { t } = useTranslation('tenants');
  const { handleTenantError } = useTenant();
  const [details, setDetails] = useState<TenantDetailsState>(EMPTY_DETAILS);

  const reload = useCallback(async () => {
    if (!tenantId) {
      return;
    }
    try {
      const data = await fetchTenantDetails(tenantId, isOwner);
      setDetails({ forTenantId: tenantId, ...data, error: null });
    } catch (error) {
      if (!handleTenantError(error)) {
        setDetails({
          forTenantId: tenantId,
          members: [],
          invitations: [],
          error: error instanceof Error ? error.message : t('settings.loadError'),
        });
      }
    }
  }, [tenantId, isOwner, handleTenantError, t]);

  useEffect(() => {
    if (!tenantId) {
      return undefined;
    }
    let active = true;
    void fetchTenantDetails(tenantId, isOwner)
      .then((data) => {
        if (active) {
          setDetails({ forTenantId: tenantId, ...data, error: null });
        }
        return data;
      })
      .catch((error: unknown) => {
        if (active && !handleTenantError(error)) {
          setDetails({
            forTenantId: tenantId,
            members: [],
            invitations: [],
            error: error instanceof Error ? error.message : t('settings.loadError'),
          });
        }
      });
    return () => {
      active = false;
    };
  }, [tenantId, isOwner, handleTenantError, t]);

  return { ...details, loading: tenantId !== null && details.forTenantId !== tenantId, reload };
}

function TenantMembersBlock({
  details,
  tenant,
}: {
  details: ReturnType<typeof useTenantDetails>;
  tenant: TenantSummary;
}) {
  if (details.loading) {
    return <LoadingState />;
  }
  if (details.error) {
    return <ErrorState message={details.error} onRetry={() => void details.reload()} />;
  }
  return (
    <TenantMembersSection members={details.members} onChanged={details.reload} tenant={tenant} />
  );
}

function getTenantDisplayName(
  tenant: TenantSummary,
  t: ReturnType<typeof useTranslation<'tenants'>>['t'],
): string {
  return tenant.kind === 'personal' && tenant.name === 'Personal'
    ? t('personalDefaultName')
    : tenant.name;
}

export function TenantSettingsPage({ homeTo = '/' }: TenantSettingsPageProps) {
  const { t } = useTranslation('tenants');
  const { activeTenant, refreshTenants, status } = useTenant();
  const navigate = useNavigate();
  const isOwner = activeTenant?.role === 'owner';
  const details = useTenantDetails(activeTenant?.id ?? null, isOwner);

  if (status === 'loading' || activeTenant === null) {
    return <LoadingState />;
  }

  const displayName = getTenantDisplayName(activeTenant, t);

  return (
    <div className="w-full p-4">
      <PageContainer className="flex flex-col gap-4">
        <PageHeader
          appearance="plain"
          description={t('settings.subtitle')}
          meta={
            <div className="flex items-center gap-2">
              <Badge>{t(`kinds.${activeTenant.kind}`)}</Badge>
              <Badge>{t(`roles.${activeTenant.role}`)}</Badge>
            </div>
          }
          title={displayName}
        />
        <Divider />
        <Section
          appearance="plain"
          description={t('settings.generalDescription')}
          title={t('settings.generalTitle')}
        >
          <TenantGeneralSection
            displayName={displayName}
            onSpaceExited={async () => {
              await refreshTenants();
              await navigate(homeTo, { replace: true });
            }}
            tenant={activeTenant}
          />
        </Section>
        {isOwner ? (
          <>
            <Divider />
            <Section
              appearance="plain"
              description={t('members.description')}
              title={t('members.title')}
            >
              <TenantMembersBlock details={details} tenant={activeTenant} />
            </Section>
            <Divider />
            <Section
              appearance="plain"
              description={t('invitations.description')}
              title={t('invitations.title')}
            >
              {details.loading ? (
                <LoadingState />
              ) : (
                <TenantInvitationsSection
                  invitations={details.invitations}
                  onChanged={details.reload}
                  tenant={activeTenant}
                />
              )}
            </Section>
          </>
        ) : null}
      </PageContainer>
    </div>
  );
}
