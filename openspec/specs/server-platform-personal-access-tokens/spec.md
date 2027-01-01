# server-platform-personal-access-tokens Specification

## Purpose

Defines scoped, expiring personal access tokens and the routes that accept them.

## Requirements

### Requirement: Users create personal access tokens

An authenticated user SHALL be able to create a personal access token with a required name (1–80 characters), a non-empty `scopes` list and an expiry. The response SHALL include the plaintext token exactly once. The system SHALL store only a hash of the token plus a short display prefix. A user SHALL have at most 20 active tokens.

#### Scenario: Create a token

- **WHEN** a signed-in user posts `{ "name": "data import", "scopes": ["read", "write"] }` to `/api/auth/tokens`
- **THEN** the server responds `201` with the token record (id, name, scopes, prefix, createdAt, expiresAt 7 days ahead) and the plaintext token

#### Scenario: Plaintext is never retrievable again

- **WHEN** the user lists tokens after creating one
- **THEN** the list shows id, name, scopes, prefix, createdAt, expiresAt, lastUsedAt and revoked state, and never the plaintext or hash

#### Scenario: Token limit

- **WHEN** a user with 20 active tokens creates another
- **THEN** the server responds `409` and creates nothing

### Requirement: Tokens always expire

A token SHALL expire `expiresInDays` days after creation, an integer from 1 to 365 that defaults to 7. Tokens without an expiry SHALL NOT exist: `null`, `0`, negative, non-integer or values above 365 SHALL be rejected with `400`.

#### Scenario: No non-expiring token

- **WHEN** a user posts `{ "name": "x", "expiresInDays": null }` or `"expiresInDays": 400`
- **THEN** the server responds `400` and creates nothing

### Requirement: Bearer tokens authenticate opted-in routes

A route SHALL accept a token only when it declares `tokenAccess` in its route config. On such a route, a request with `Authorization: Bearer <token>` SHALL act as the token's owner, with the owner's current role and tenant memberships; the bearer header SHALL take precedence over a cookie, and a malformed, unknown, expired or revoked token SHALL produce `401` without falling back to the cookie and without clearing it. `GET /api/tenants` SHALL declare `tokenAccess: 'read'`.

#### Scenario: Token reaches an opted-in route

- **WHEN** a client calls `GET /api/tenants` with a valid `read` token
- **THEN** the server returns the owner's tenants

#### Scenario: Role limits still apply

- **WHEN** the token's owner is only a `viewer` of a tenant and the client calls a tenant route that requires `editor`
- **THEN** the server responds `403`

#### Scenario: Expired or revoked token

- **WHEN** a client presents an expired or revoked token to an opted-in route
- **THEN** the server responds `401` with `Not authenticated.`

#### Scenario: Usage is recorded

- **WHEN** a token authenticates a request
- **THEN** its `lastUsedAt` is updated, at most once per minute

### Requirement: Token scopes limit what a token can do

An opted-in route SHALL refuse a token that does not hold the scope named by its `tokenAccess` with `403`. `write` SHALL NOT imply `read`. Creating a token with no scopes or an unknown scope SHALL fail with `400`.

#### Scenario: Read-only token on a write route

- **WHEN** a client with a `read`-only token calls a route declaring `tokenAccess: 'write'`
- **THEN** the server responds `403` and nothing changes

#### Scenario: Write-only token on a read route

- **WHEN** a client with a `write`-only token calls `GET /api/tenants`
- **THEN** the server responds `403`

#### Scenario: Invalid scopes

- **WHEN** a user creates a token with `scopes: []` or `scopes: ["admin"]`
- **THEN** the server responds `400` and creates nothing

### Requirement: Users revoke tokens

A user SHALL be able to revoke any of their own tokens via `DELETE /api/auth/tokens/:id`. Revocation SHALL take effect on the next request. A user SHALL NOT see or revoke another user's tokens. Deleting a user SHALL delete their tokens.

#### Scenario: Revoke

- **WHEN** a user revokes a token and the client then uses it
- **THEN** the revoke call responds `204` and the next request with that token gets `401`

#### Scenario: Another user's token

- **WHEN** a user revokes a token id owned by someone else
- **THEN** the server responds `404`

### Requirement: Routes without tokenAccess stay cookie-only

On a route without `tokenAccess`, the server SHALL ignore the `Authorization` header and require a cookie session. Platform auth routes (including token management, session, logout, password and OAuth) and tenant administration routes SHALL NOT declare `tokenAccess`. A request to them with only a bearer token SHALL get `401`, and a bearer header SHALL NOT change which cookie session they act on.

#### Scenario: Token tries to mint a token

- **WHEN** a client posts to `/api/auth/tokens` with only a bearer token holding `write`
- **THEN** the server responds `401` and creates nothing

#### Scenario: Token tries tenant administration

- **WHEN** a client with only a `write` token posts to `/api/tenants/:tenantId/invitations`
- **THEN** the server responds `401`

#### Scenario: Cookie session with a stray bearer header

- **WHEN** a signed-in browser request to `/api/auth/logout` also carries a bearer token
- **THEN** the server ends the cookie session and the token stays valid
