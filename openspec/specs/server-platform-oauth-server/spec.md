# server-platform-oauth-server Specification

## Purpose

Defines the OAuth 2.1 authorization server that apps enable with `createServerPlatform({ oauthServer: { enabled: true } })`, letting browser and cloud MCP clients to discover metadata, register dynamically, obtain user consent with PKCE, and manage access and refresh tokens.

## Requirements

### Requirement: Protected Resource Metadata discovery

The platform OAuth server SHALL serve RFC 9728 Protected Resource Metadata at `GET /.well-known/oauth-protected-resource`. The response SHALL advertise the app's protected resource URL, the platform issuer URL in `authorization_servers`, `bearer_methods_supported: ["header"]`, and `scopes_supported: ["read", "write"]`.

#### Scenario: Client discovers protected resource metadata

- **WHEN** an MCP client fetches `GET /.well-known/oauth-protected-resource`
- **THEN** the server responds with `200` and JSON metadata whose `resource` and `authorization_servers` match the configured public origin

### Requirement: Authorization Server Metadata discovery

The platform OAuth server SHALL serve RFC 8414 Authorization Server Metadata at `GET /.well-known/oauth-authorization-server`. The response SHALL advertise the platform issuer, `/oauth/authorize`, `/api/oauth/token`, `/api/oauth/register`, `/api/oauth/revoke`, `code` response type, `authorization_code` and `refresh_token` grant types, `S256` PKCE, `none` token auth method, and `read`/`write` scopes.

#### Scenario: Client discovers authorization server metadata

- **WHEN** an MCP client fetches `GET /.well-known/oauth-authorization-server`
- **THEN** the server responds with `200` and JSON metadata listing all supported OAuth 2.1 endpoints, grants, scopes, and `S256` PKCE

### Requirement: Dynamic Client Registration for public MCP clients

The platform OAuth server SHALL expose `POST /api/oauth/register` implementing RFC 7591 Dynamic Client Registration for public (`token_endpoint_auth_method: "none"`) OAuth 2.1 clients. Every registered `redirect_uri` SHALL be an `https://` URI or a loopback `http://localhost`, `http://127.0.0.1`, or `http://[::1]` URI without fragments; invalid URIs SHALL be rejected with `400`.

#### Scenario: MCP client registers dynamically with an HTTPS redirect URI

- **WHEN** a client sends `POST /api/oauth/register` with `client_name`, `redirect_uris: ["https://claude.ai/api/mcp/auth_callback"]`, and `token_endpoint_auth_method: "none"`
- **THEN** the server persists the client and responds with `201` containing a generated `client_id` and the registered metadata

#### Scenario: Registration rejects insecure non-loopback redirect URI

- **WHEN** a client sends `POST /api/oauth/register` with `redirect_uris: ["http://example.com/callback"]`
- **THEN** the server responds with `400` and does not persist the client

### Requirement: Authorization Code and PKCE S256 consent flow

The platform OAuth server SHALL serve a consent page at `/oauth/authorize` for registered clients requesting `response_type=code`, `code_challenge_method=S256`, an exact registered `redirect_uri`, and valid `read`/`write` scopes. Unauthenticated users SHALL sign in first and return to `/oauth/authorize`. The page SHALL show the client name and scopes and require explicit approval or denial before redirecting with a single-use `code` or `error=access_denied`.

#### Scenario: Signed-in user approves MCP client authorization

- **WHEN** an authenticated user visits `/oauth/authorize` with valid `client_id`, exact `redirect_uri`, `code_challenge`, `code_challenge_method=S256`, `scope=read write`, and `state`, and clicks approve
- **THEN** the server mints a short-lived single-use authorization code bound to that user, client, redirect URI, scopes, and PKCE challenge, and redirects the browser to `redirect_uri?code=...&state=...`

#### Scenario: Signed-in user denies MCP client authorization

- **WHEN** an authenticated user clicks deny on `/oauth/authorize`
- **THEN** the browser redirects to `redirect_uri?error=access_denied&state=...` and no authorization code is issued

#### Scenario: Unregistered redirect URI is rejected without redirecting

- **WHEN** a request to `/oauth/authorize` supplies a `client_id` or `redirect_uri` that does not match a registered client
- **THEN** the page displays an error and does not redirect the browser to the untrusted `redirect_uri`

#### Scenario: Missing or non-S256 PKCE challenge is rejected

- **WHEN** a request to `/oauth/authorize` omits `code_challenge` or specifies `code_challenge_method=plain`
- **THEN** the authorization request is rejected with `invalid_request`

### Requirement: Token exchange, refresh rotation, and revocation

The platform OAuth server SHALL expose `POST /api/oauth/token` (`authorization_code` and `refresh_token` grants) and `POST /api/oauth/revoke` (RFC 7009). Codes, access tokens, and refresh tokens SHALL be stored only as hashes. Code exchange SHALL verify PKCE `S256` and consume the code atomically. Refreshing SHALL rotate the refresh token; reusing a rotated refresh token SHALL revoke the entire grant family.

#### Scenario: Exchange authorization code with valid PKCE verifier

- **WHEN** the client posts `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id`, and the matching `code_verifier` to `POST /api/oauth/token`
- **THEN** the server responds with `200`, `Cache-Control: no-store`, an `access_token`, `token_type: "Bearer"`, `expires_in`, `scope`, and a `refresh_token`

#### Scenario: Reusing a consumed authorization code fails

- **WHEN** a client submits the same authorization `code` a second time to `POST /api/oauth/token`
- **THEN** the server responds with `400` (`invalid_grant`)

#### Scenario: Refresh token rotation and replay detection

- **WHEN** a client exchanges a valid `refresh_token` at `POST /api/oauth/token`
- **THEN** the server issues a new `access_token` and new `refresh_token` and invalidates the old `refresh_token`
- **AND** if the old `refresh_token` is submitted again, the server responds with `400` (`invalid_grant`) and revokes active tokens in that grant family

#### Scenario: Revoking a token immediately disables it

- **WHEN** a client submits an access or refresh token to `POST /api/oauth/revoke`
- **THEN** the server responds with `200` and subsequent requests using that token are rejected with `401` or `invalid_grant`

### Requirement: OAuth server is opt-in per app

The platform SHALL register OAuth server routes only when the app passes `oauthServer: { enabled: true }` to `createServerPlatform`. The `oauth_clients`, `oauth_codes`, and `oauth_tokens` tables SHALL be part of `platformPostgresMigrations` for every app.

#### Scenario: App without the OAuth server

- **WHEN** an app does not enable `oauthServer` and a client fetches `GET /.well-known/oauth-authorization-server`
- **THEN** the route is not registered and the server does not return OAuth metadata

### Requirement: OAuth access tokens authenticate existing bearer routes

`requireAuthenticatedSession` SHALL accept an active OAuth access token wherever it accepts a personal access token, applying the same `tokenAccess` scope check. Personal access token behaviour SHALL stay unchanged.

#### Scenario: OAuth token calls a PAT-enabled REST route

- **WHEN** a client calls a route with `config.tokenAccess: 'read'` using an active OAuth access token granted `read`
- **THEN** the request is authenticated as the token's user

#### Scenario: OAuth token lacks the route scope

- **WHEN** a client calls a route with `config.tokenAccess: 'write'` using an OAuth access token granted only `read`
- **THEN** the server responds with `403`
