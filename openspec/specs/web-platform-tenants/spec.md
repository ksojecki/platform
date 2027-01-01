# web-platform-tenants Specification

## Purpose

Defines the shared multitenant UI in `web-platform`: active space state, navbar space switcher, creating spaces, member and invitation management screens, invitation acceptance, and revoked-access recovery.

## Requirements

### Requirement: Active tenant state and persistence

`web-platform` SHALL provide a `TenantProvider` that loads the authenticated user's tenants, exposes the active tenant and membership role, and persists the last selected tenant per user in browser storage. When no valid stored selection exists, the provider SHALL select the user's `personal` tenant. On sign-out, tenant state SHALL clear.

#### Scenario: First sign-in defaults to personal space

- **WHEN** an authenticated user with no stored tenant preference loads a multitenant app
- **THEN** the active tenant is their `personal` tenant

#### Scenario: Reload restores last selected tenant

- **WHEN** a user switches to "Bistro Roma" and reloads the page
- **THEN** "Bistro Roma" remains the active tenant while they are still a member

#### Scenario: Stored tenant is no longer accessible

- **WHEN** a user reloads the page after being removed from their previously selected tenant
- **THEN** the provider falls back to their `personal` tenant

### Requirement: Navbar space switcher in AccountLayout

When tenancy is enabled and the user is authenticated, `AccountLayout` SHALL render a space switcher control in the navbar alongside the existing navigation and account controls. The switcher SHALL display the active space name, list all accessible spaces grouped into Personal and Shared with the active space marked, and provide actions to create a space and open space settings.

#### Scenario: Switch between personal space and restaurant

- **WHEN** a user opens the navbar space switcher and selects "Bistro Roma"
- **THEN** the active tenant changes to "Bistro Roma", the switcher trigger updates to show "Bistro Roma", and tenant-scoped views refresh

#### Scenario: Mobile navbar width

- **WHEN** a multitenant app renders the navbar at 375px wide
- **THEN** the space switcher truncates long space names cleanly, keeps the full space name as its accessible name, and causes no horizontal overflow

#### Scenario: Single-tenant app hides switcher

- **WHEN** `AccountLayout` renders without tenancy enabled
- **THEN** no space switcher control appears in the navbar

### Requirement: Create a shared space from the UI

The platform UI SHALL let any authenticated user create a new shared space by entering a name. Submitting a valid name SHALL create the tenant, refresh the tenant list, and switch the active tenant to the new space. Submitting an empty name SHALL show an inline validation error without calling the server.

#### Scenario: Create a restaurant space

- **WHEN** a user opens the create-space dialog, enters "Bistro Roma", and submits
- **THEN** the dialog closes, "Bistro Roma" appears in the space switcher, and "Bistro Roma" becomes the active space

#### Scenario: Empty space name

- **WHEN** a user submits the create-space form with a blank name
- **THEN** an inline error appears on the name field and no request is sent

### Requirement: Space settings and member management page

`web-platform` SHALL provide a space management screen laid out with plain sections and dividers (no card frames around sections). For an `owner`, it SHALL show space details (rename and delete for `shared` spaces), the member list with role controls and a confirmation-gated Remove action, and the invitations section. For an `editor` or `viewer`, it SHALL show read-only details, their own role, and a Leave action.

#### Scenario: Owner revokes an employee's access

- **WHEN** the owner of "Bistro Roma" selects Remove next to an employee and confirms in the dialog
- **THEN** the employee is removed from the member list and a confirmation message appears

#### Scenario: Owner invites an employee or personal collaborator

- **WHEN** an owner of either "Bistro Roma" or their personal space chooses a role (`viewer` or `editor`), optionally enters an email, and creates an invitation
- **THEN** a copyable invitation URL is displayed once with a Copy button, and the invitation appears in the pending invitations list with its expiry and a Revoke action

#### Scenario: Owner revokes a pending invitation

- **WHEN** an owner selects Revoke on a pending invitation
- **THEN** the invitation is removed from the pending list

#### Scenario: Personal space disables deletion and owner promotion

- **WHEN** an owner views settings for their `personal` space
- **THEN** no Delete space or Leave action appears, and the role selector for invitations and members offers only `editor` and `viewer`

### Requirement: Invitation acceptance page

`web-platform` SHALL provide an `/invite/:token` page that displays the invited space name and role without rendering OAuth sign-in buttons. An authenticated user SHALL be able to accept the invitation in one action and land in that space. A guest SHALL see options to sign in with an existing account (returning to `/invite/:token`) or register with email and password to accept the invitation, even when open registration is disabled.

#### Scenario: Signed-in user accepts an invite link

- **WHEN** a signed-in user opens a valid `/invite/:token` link and selects "Join"
- **THEN** the app adds them to the space, switches the active space to it, and navigates to the app's home route

#### Scenario: Guest registers from an invite link

- **WHEN** a guest opens a valid `/invite/:token` link and submits the email and password registration form
- **THEN** the account is created, the user is signed in, the active space is set to the invited space, and the browser navigates to the app's home route

#### Scenario: Invalid or revoked invite link

- **WHEN** a user opens an expired, revoked, or already-used `/invite/:token` link
- **THEN** the page displays a clear unavailable-invitation message and a link back to sign in or home

### Requirement: Graceful recovery when access is revoked mid-session

When a tenant-scoped request fails with `403` and error code `TENANT_ACCESS_DENIED`, the UI SHALL refresh the tenant list, switch back to the user's `personal` space, and display a clear notice that access to the previous space ended. A `403` with code `TENANT_ROLE_REQUIRED` SHALL NOT switch the active space.

#### Scenario: Active space access revoked during use

- **WHEN** a user working in "Bistro Roma" triggers a request that returns `403` with code `TENANT_ACCESS_DENIED`
- **THEN** the app refreshes the tenant list, switches to the user's `personal` space, and shows a notice explaining that access to "Bistro Roma" ended

#### Scenario: Viewer write rejection stays in current space

- **WHEN** a `viewer` in "Bistro Roma" triggers a request that returns `403` with code `TENANT_ROLE_REQUIRED`
- **THEN** the active space remains "Bistro Roma" and an insufficient-permission error is shown
