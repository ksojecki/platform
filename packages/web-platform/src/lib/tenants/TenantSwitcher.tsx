import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { TenantSummary } from '@ksojecki/platform-shared/contracts';
import { Divider } from '@ksojecki/purpose-ui/layout';
import { Dropdown, Menu, MenuButton, MenuItem, MenuTitle } from '@ksojecki/purpose-ui/navigation';
import type { ModalWindowApi } from '@ksojecki/purpose-ui/overlays';
import { CreateTenantDialog } from './CreateTenantDialog';
import { useTenant } from './TenantProvider';

export interface TenantSwitcherProps {
  settingsTo: string;
}

function formatTenantLabel(tenant: TenantSummary, personalDefaultName: string): string {
  return tenant.kind === 'personal' && tenant.name === 'Personal'
    ? personalDefaultName
    : tenant.name;
}

function TenantSwitcherGroup({
  activeTenantId,
  onSelect,
  personalDefaultName,
  tenants,
  title,
}: {
  activeTenantId: string;
  onSelect: (tenantId: string) => void;
  personalDefaultName: string;
  tenants: TenantSummary[];
  title: string;
}) {
  if (tenants.length === 0) {
    return null;
  }

  return (
    <>
      <MenuTitle>{title}</MenuTitle>
      {tenants.map((tenant) => (
        <MenuItem active={tenant.id === activeTenantId} key={tenant.id}>
          <MenuButton
            onClick={() => {
              onSelect(tenant.id);
            }}
          >
            {formatTenantLabel(tenant, personalDefaultName)}
          </MenuButton>
        </MenuItem>
      ))}
    </>
  );
}

export function TenantSwitcher({ settingsTo }: TenantSwitcherProps) {
  const { t } = useTranslation('tenants');
  const { activeTenant, selectTenant, tenants } = useTenant();
  const createDialogApi = useRef<ModalWindowApi | null>(null);

  if (activeTenant === null) {
    return null;
  }

  const personalDefaultName = t('personalDefaultName');
  const personalTenants = tenants.filter((tenant) => tenant.kind === 'personal');
  const sharedTenants = tenants.filter((tenant) => tenant.kind === 'shared');
  const displayName = formatTenantLabel(activeTenant, personalDefaultName);

  return (
    <>
      <Dropdown
        align="end"
        closeOnSelect
        trigger={<span className="max-w-28 truncate sm:max-w-44">{displayName}</span>}
        triggerLabel={t('switcher.triggerLabel', { name: displayName })}
        triggerPurpose="dismiss"
        triggerSize="sm"
      >
        <Menu>
          <TenantSwitcherGroup
            activeTenantId={activeTenant.id}
            onSelect={selectTenant}
            personalDefaultName={personalDefaultName}
            tenants={personalTenants}
            title={t('switcher.personalGroup')}
          />
          <TenantSwitcherGroup
            activeTenantId={activeTenant.id}
            onSelect={selectTenant}
            personalDefaultName={personalDefaultName}
            tenants={sharedTenants}
            title={t('switcher.sharedGroup')}
          />
          <Divider className="my-1" />
          <MenuItem>
            <MenuButton
              onClick={() => {
                createDialogApi.current?.show();
              }}
            >
              {t('switcher.createSpace')}
            </MenuButton>
          </MenuItem>
          <MenuItem>
            <Link to={settingsTo}>{t('switcher.spaceSettings')}</Link>
          </MenuItem>
        </Menu>
      </Dropdown>
      <CreateTenantDialog api={createDialogApi} />
    </>
  );
}
