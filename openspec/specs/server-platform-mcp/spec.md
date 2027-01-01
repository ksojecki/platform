# server-platform-mcp Specification

## Purpose

Defines `registerMcpEndpoint`, the platform host for stateless Streamable HTTP MCP endpoints with bearer authentication and per-tool scope and tenant-role checks.

## Requirements

### Requirement: Stateless Streamable HTTP MCP endpoint

`registerMcpEndpoint(fastify, { path, name, tools })` SHALL serve MCP JSON-RPC over `POST <path>` without server-side session state. `GET` and `DELETE` on `<path>` SHALL return `405` with `Allow: POST` and SHALL NOT return the SSR HTML shell.

#### Scenario: Authenticated initialize and tool list

- **WHEN** a client sends an authenticated `POST <path>` with an `initialize` or `tools/list` payload and `Accept: application/json, text/event-stream`
- **THEN** the server responds with `200` and the MCP JSON-RPC result listing the app's tools

#### Scenario: GET on the endpoint

- **WHEN** a client sends `GET <path>`
- **THEN** the server responds with `405` and `Allow: POST`

### Requirement: Bearer-only authentication with discovery challenge

The MCP endpoint SHALL require `Authorization: Bearer` with an active personal access token or OAuth access token. Missing, invalid, expired, or revoked tokens SHALL get `401` with `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource"`. Cookie sessions SHALL be ignored.

#### Scenario: Missing token triggers discovery

- **WHEN** a client sends `POST <path>` without a bearer token
- **THEN** the server responds with `401` and the `WWW-Authenticate` challenge

#### Scenario: Cookie session alone is rejected

- **WHEN** a browser sends `POST <path>` with only a valid session cookie
- **THEN** the server responds with `401`

#### Scenario: PAT and OAuth token both work

- **WHEN** a client sends `POST <path>` with an active personal access token or an active OAuth access token
- **THEN** the server resolves the user and token scopes and processes the request

### Requirement: Per-tool scope and tenant-role checks

Each tool SHALL declare a required `scope` (`read` or `write`) and MAY declare a minimum `tenantRole` (`viewer` or `editor`). Before the handler runs, the platform SHALL reject a call whose token lacks the scope, and, for tenant tools, a call whose user lacks active membership with the minimum role in the input `tenantId`. A non-member and a missing tenant SHALL get the same error.

#### Scenario: Read-only token calls a write tool

- **WHEN** a token with only `read` scope calls a tool declaring `scope: 'write'`
- **THEN** the tool returns an insufficient-scope error and the handler does not run

#### Scenario: Viewer calls an editor tool

- **WHEN** a `write` token for a user with `viewer` role calls a tool declaring `tenantRole: 'editor'`
- **THEN** the tool returns a permission error and the handler does not run

#### Scenario: Non-member tenant

- **WHEN** a user calls a tenant tool with a `tenantId` they do not belong to
- **THEN** the tool returns an authorization error that does not reveal whether the tenant exists
