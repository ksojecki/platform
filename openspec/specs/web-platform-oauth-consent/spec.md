# web-platform-oauth-consent Specification

## Purpose

Defines the shared `/oauth/authorize` consent page that apps mount to complete the platform OAuth 2.1 authorization code flow.

## Requirements

### Requirement: Shared consent page

`@ksojecki/platform-web-platform` SHALL export a consent route element that apps mount at `/oauth/authorize` inside `RequireAuth`. It SHALL load the request context from `GET /api/oauth/authorize/context`, show the client name, redirect host and requested scopes using `@ksojecki/purpose-ui` in a plain layout, and post the user's decision to `POST /api/oauth/authorize/decision`. Copy SHALL exist in English and Polish.

#### Scenario: Signed-out user returns to consent

- **WHEN** a signed-out user opens `/oauth/authorize?...`
- **THEN** they sign in and return to `/oauth/authorize` with the original query

#### Scenario: Approve redirects with a code

- **WHEN** the user approves
- **THEN** the browser goes to the registered `redirect_uri` with `code` and `state`

#### Scenario: Invalid client shows an error

- **WHEN** the context request reports an unknown client or redirect URI
- **THEN** the page shows an error and does not redirect
