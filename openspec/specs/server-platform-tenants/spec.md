# server-platform-tenants Specification

## Purpose

Defines opt-in multitenancy for `server-platform`: personal and shared tenants, role-based memberships, revocable invitation links with password invite-gated registration, cross-tenant avatar isolation, and per-request tenant authorization.

## Requirements

### Requirement: Multitenancy is opt-in per project

`server-platform` SHALL disable tenant routes, tenant enforcement, and cross-tenant avatar checks unless the project enables tenancy in its server configuration. Single-tenant projects SHALL continue running without tenant headers, tenant routes, or tenant checks.

#### Scenario: Single-tenant project disables tenancy by default

- **WHEN** a project starts without enabling tenancy and a client requests `GET /api/tenants`
- **THEN** the server responds with `404` and existing auth and project routes behave unchanged

#### Scenario: Multitenant project enables tenancy

- **WHEN** a project starts with tenancy enabled and an authenticated user requests `GET /api/tenants`
- **THEN** the server responds with `200` and the list of tenants the user belongs to

### Requirement: Every user has a non-deletable personal tenant

When tenancy is enabled, the system SHALL provision exactly one `personal` tenant for each user when the user is created (including via `db:initialize` administrator provisioning and migration backfill), with that user as `owner`. A personal tenant SHALL NOT be deleted, and its owner SHALL NOT leave or be demoted from `owner`.

#### Scenario: New user gets a personal tenant

- **WHEN** a new user account is created in a multitenant project
- **THEN** the user has one tenant with `kind: "personal"` and `role: "owner"`

#### Scenario: Personal tenant cannot be deleted

- **WHEN** the owner of a personal tenant sends `DELETE /api/tenants/:tenantId`
- **THEN** the server rejects the request with `400` and keeps the personal tenant intact

#### Scenario: Personal tenant owner cannot be removed or demoted

- **WHEN** an attempt is made to remove the personal tenant's owner or change their role
- **THEN** the server rejects the request with `400`

### Requirement: Users can create and manage shared tenants

Any authenticated user SHALL be able to create a `shared` tenant with a non-empty display name and becomes its initial `owner`. Only an `owner` SHALL be able to rename or delete a `shared` tenant. Deleting a shared tenant SHALL remove its memberships and pending invitations.

#### Scenario: Create a shared tenant

- **WHEN** an authenticated user sends `POST /api/tenants` with `{ "name": "Bistro Roma" }`
- **THEN** the server responds with `201`, creates a tenant with `kind: "shared"`, and adds the caller as `owner`

#### Scenario: Non-owner cannot rename or delete a shared tenant

- **WHEN** an `editor` or `viewer` sends `PATCH /api/tenants/:tenantId` or `DELETE /api/tenants/:tenantId`
- **THEN** the server responds with `403`

#### Scenario: Owner deletes a shared tenant

- **WHEN** an `owner` sends `DELETE /api/tenants/:tenantId` for a shared tenant
- **THEN** the server deletes the tenant, its memberships, and its pending invitations and responds with `204`

### Requirement: Tenant memberships use owner, editor, and viewer roles

Each membership SHALL grant one role: `owner`, `editor`, or `viewer`. Only an `owner` SHALL list members, change a member's role, or remove another member. A shared tenant SHALL always retain at least one `owner`. Any member other than a personal tenant's owner or the sole owner of a shared tenant SHALL be able to leave the tenant.

#### Scenario: Owner changes a member role

- **WHEN** an `owner` sends `PATCH /api/tenants/:tenantId/members/:userId` with `{ "role": "editor" }`
- **THEN** the member's role becomes `editor` on subsequent requests

#### Scenario: Last owner cannot be removed or demoted

- **WHEN** the sole `owner` of a shared tenant attempts to demote themselves or leave the tenant
- **THEN** the server rejects the request with `409`

#### Scenario: Personal space collaborator cannot be promoted to owner

- **WHEN** the owner of a `personal` tenant attempts to set another member's role to `owner`
- **THEN** the server rejects the request with `400`

#### Scenario: Member leaves a shared tenant

- **WHEN** a `viewer` or `editor` removes their own membership from a tenant
- **THEN** the server deletes their membership and responds with `204`

### Requirement: Revoking membership takes effect immediately

Every tenant-scoped request SHALL verify the authenticated user's current membership and role against persistent storage. Removing a member SHALL revoke their access on the next request without requiring them to sign out.

#### Scenario: Fired employee loses access immediately

- **WHEN** an `owner` removes an employee's membership from "Bistro Roma" and the employee sends a request to a "Bistro Roma" endpoint with their existing session cookie
- **THEN** the server responds with `403` and error code `TENANT_ACCESS_DENIED`, returning no tenant data

#### Scenario: Removed member no longer sees the tenant in their list

- **WHEN** the removed employee calls `GET /api/tenants`
- **THEN** "Bistro Roma" is absent from the returned tenant list

### Requirement: Owners can create and revoke shareable invitation links

An `owner` of either a `personal` or `shared` tenant SHALL be able to create a single-use invitation with a target role (`editor` or `viewer`; `owner` on `shared` tenants only), an optional target email, and an expiration timestamp. The raw token SHALL be returned only at creation time and stored hashed. Owners SHALL be able to list and revoke pending invitations.

#### Scenario: Create an invitation for an employee

- **WHEN** the owner of "Bistro Roma" sends `POST /api/tenants/:tenantId/invitations` with `{ "role": "viewer" }`
- **THEN** the server responds with `201`, stores only a hash of the token, and returns the invitation metadata plus the one-time token

#### Scenario: Revoke a pending invitation

- **WHEN** the owner sends `DELETE /api/tenants/:tenantId/invitations/:invitationId`
- **THEN** the server marks the invitation revoked and subsequent attempts to inspect or accept that token fail with `410` and error code `INVITATION_UNAVAILABLE`

#### Scenario: Non-owner cannot manage invitations

- **WHEN** an `editor` or `viewer` calls invitation list, create, or revoke endpoints for a tenant
- **THEN** the server responds with `403`

### Requirement: Invitations support existing users and password invite-gated onboarding

Invitation inspect, accept, and register endpoints SHALL be rate-limited and return `Cache-Control: no-store`. Inspecting a valid token (`GET /api/invitations/:token`) SHALL return tenant name, kind, role, expiry, and whether an email restriction applies. Accepting or registering with a token SHALL lock the invitation row transactionally so it is consumed once. A guest with a valid token SHALL be able to register with email and password even when open registration is disabled.

#### Scenario: Signed-in user accepts an invitation

- **WHEN** an authenticated non-member sends `POST /api/invitations/:token/accept` for a valid, unconsumed invitation
- **THEN** the user becomes a member of the tenant with the invited role and the invitation cannot be reused

#### Scenario: Existing member cannot overwrite their membership via invitation

- **WHEN** a user who is already a member of "Bistro Roma" sends `POST /api/invitations/:token/accept` for a "Bistro Roma" invitation
- **THEN** the server responds with `409`, leaves their existing role unchanged, and leaves the invitation unconsumed

#### Scenario: Email-restricted invitation rejects a different email

- **WHEN** an invitation specifies `email: "chef@roma.example"` and a user signed in as `"other@roma.example"` attempts to accept it
- **THEN** the server responds with `403` and error code `INVITATION_EMAIL_MISMATCH`, leaving the invitation unconsumed

#### Scenario: Guest registers via invitation when open registration is disabled

- **WHEN** a project sets `allowRegistration: false` and a guest submits valid email, name, surname, and password to `POST /api/invitations/:token/register`
- **THEN** the server creates the user account, provisions their personal tenant, adds them to the invited tenant, starts their session, and marks the invitation consumed

#### Scenario: Expired, revoked, or already-used invitation is rejected

- **WHEN** a user inspects or attempts to accept an expired, revoked, or already-accepted invitation token
- **THEN** the server responds with `410` and error code `INVITATION_UNAVAILABLE`

### Requirement: Tenant authorization guard distinguishes non-members from insufficient roles

`server-platform` SHALL provide a request authorization hook for tenant-scoped routes that authenticates the session, resolves the target tenant, verifies membership and minimum role (`viewer` <= `editor` <= `owner`), and attaches the resolved tenant context. Non-members SHALL receive `403` with code `TENANT_ACCESS_DENIED`; members with insufficient role SHALL receive `403` with code `TENANT_ROLE_REQUIRED`.

#### Scenario: Insufficient role is rejected with role error code

- **WHEN** a `viewer` calls a route requiring at least `editor`
- **THEN** the server responds with `403` and error code `TENANT_ROLE_REQUIRED`

#### Scenario: Non-member is rejected with access-denied error code

- **WHEN** an authenticated user who is not a member of tenant B calls a route scoped to tenant B
- **THEN** the server responds with `403` and error code `TENANT_ACCESS_DENIED`

### Requirement: Cross-tenant avatar isolation

When tenancy is enabled, `GET /api/users/:id/avatar` SHALL serve a user's avatar only when the requester is that same user or shares at least one tenant membership with them. Requests for users outside the requester's tenants SHALL receive `404`.

#### Scenario: User fetches avatar of a teammate in a shared tenant

- **WHEN** an authenticated user in "Bistro Roma" requests `GET /api/users/:teammateId/avatar` for another member of "Bistro Roma"
- **THEN** the server responds with `200` and the avatar image

#### Scenario: User probes avatar of a user in an unrelated tenant

- **WHEN** an authenticated user requests `GET /api/users/:strangerId/avatar` for a user who shares no tenant with them
- **THEN** the server responds with `404`
