import { Button } from '@ksojecki/purpose-ui/actions';
import { Avatar } from '@ksojecki/purpose-ui/data';
import { Dropdown, Menu, MenuButton, MenuItem } from '@ksojecki/purpose-ui/navigation';
import { Link, useLocation } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { buildAuthPageHref } from '../auth/nextPath';

export interface AccountControlsProps {
  accountLabel: string;
  accountTo: string;
  loadingLabel: string;
  loginLabel: string;
  loginTo: string;
  logoutLabel: string;
  registerLabel?: string;
  registerTo?: string;
  registrationEnabled?: boolean;
  settingsLabel: string;
  showGuestRegisterLink?: boolean;
}

/** One account dropdown: the display name with settings and logout when signed in, login (and register) otherwise. */
export function AccountControls(props: AccountControlsProps) {
  const { status } = useAuth();

  if (status === 'loading') {
    return (
      <Button disabled isLoading purpose="dismiss">
        {props.loadingLabel}
      </Button>
    );
  }

  return status === 'authenticated' ? <SignedInAccount {...props} /> : <GuestAccount {...props} />;
}

function SignedInAccount(props: AccountControlsProps) {
  const { logout, user } = useAuth();
  const name = user?.displayName ?? props.accountLabel;
  const entries = (
    <SignedInEntries
      accountTo={props.accountTo}
      logoutLabel={props.logoutLabel}
      onLogout={() => {
        void logout();
      }}
      settingsLabel={props.settingsLabel}
    />
  );

  return (
    <Dropdown
      align="end"
      closeOnSelect
      trigger={
        <span className="flex min-w-0 items-center gap-2">
          <Avatar decorative name={name} size="sm" src={user?.avatarUrl ?? undefined} />
          <span className="hidden max-w-36 truncate sm:inline">{name}</span>
        </span>
      }
      triggerLabel={name}
      triggerSize="sm"
      triggerPurpose="dismiss"
    >
      <Menu>{entries}</Menu>
    </Dropdown>
  );
}

function GuestAccount(props: AccountControlsProps) {
  const entries = <GuestEntries {...props} />;

  return (
    <Dropdown
      align="end"
      closeOnSelect
      trigger={props.accountLabel}
      triggerSize="sm"
      triggerPurpose="dismiss"
    >
      <Menu>{entries}</Menu>
    </Dropdown>
  );
}

interface SignedInEntriesProps {
  accountTo: string;
  logoutLabel: string;
  onLogout: () => void;
  settingsLabel: string;
}

function SignedInEntries({
  accountTo,
  logoutLabel,
  onLogout,
  settingsLabel,
}: SignedInEntriesProps) {
  return (
    <>
      <MenuItem>
        <Link to={accountTo}>{settingsLabel}</Link>
      </MenuItem>
      <MenuItem>
        <MenuButton onClick={onLogout}>{logoutLabel}</MenuButton>
      </MenuItem>
    </>
  );
}

function useGuestReturnPath(loginTo: string, registerTo?: string) {
  const { pathname, search } = useLocation();
  if (
    pathname === '/' ||
    pathname === loginTo ||
    pathname === registerTo ||
    pathname.startsWith('/auth/oauth/callback/')
  ) {
    return undefined;
  }
  return pathname + search;
}

function GuestEntries({
  loginLabel,
  loginTo,
  registerLabel,
  registerTo,
  registrationEnabled = false,
  showGuestRegisterLink = false,
}: AccountControlsProps) {
  const next = useGuestReturnPath(loginTo, registerTo);
  const register =
    registrationEnabled &&
    showGuestRegisterLink &&
    registerTo !== undefined &&
    registerLabel !== undefined
      ? { label: registerLabel, to: buildAuthPageHref(registerTo, next) }
      : undefined;

  return (
    <>
      <MenuItem>
        <Link to={buildAuthPageHref(loginTo, next)}>{loginLabel}</Link>
      </MenuItem>
      {register ? (
        <MenuItem>
          <Link to={register.to}>{register.label}</Link>
        </MenuItem>
      ) : null}
    </>
  );
}
