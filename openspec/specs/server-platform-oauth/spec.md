# server-platform-oauth Specification

## Purpose

Define how the server and web platforms offer Pocket ID as an OAuth sign-in provider.

## Requirements

### Requirement: Pocket ID provider configuration

The server SHALL offer the `pocketid` provider only when `OAUTH_POCKETID_ISSUER`, `OAUTH_POCKETID_CLIENT_ID` and `OAUTH_POCKETID_CLIENT_SECRET` are all nonblank and `OAUTH_PROVIDERS` is either unset or includes `pocketid`. The server SHALL derive the provider endpoints from the issuer.

#### Scenario: All variables set

- **WHEN** the issuer is `https://id.example.com/`, the client id and secret are set, and `OAUTH_PROVIDERS` is unset
- **THEN** the provider uses `https://id.example.com/authorize`, `https://id.example.com/api/oidc/token` and `https://id.example.com/api/oidc/userinfo`
- **AND** the callback is `<OAUTH_REDIRECT_BASE_URL>/auth/oauth/callback/pocketid`

#### Scenario: Missing issuer

- **WHEN** the issuer is blank
- **THEN** the server does not offer Pocket ID

#### Scenario: Pocket ID is excluded

- **WHEN** all three settings are nonblank but `OAUTH_PROVIDERS` lists only known providers and omits `pocketid`
- **THEN** the server does not offer Pocket ID

### Requirement: Pocket ID sign-in flow

The server SHALL request `openid profile email` with a PKCE S256 challenge and SHALL map the OIDC userinfo claims to the user.

#### Scenario: Authorization URL

- **WHEN** a user starts Pocket ID sign-in
- **THEN** the authorization URL carries `scope=openid profile email`, `code_challenge` and `code_challenge_method=S256`

#### Scenario: Verified email

- **WHEN** userinfo returns `email_verified: true`
- **THEN** the user info is marked verified and may link to an existing account with that email

### Requirement: Pocket ID sign-in and account controls

The web platform SHALL show a "Pocket ID" OAuth button on login and registration when the server offers `pocketid`. Account authentication methods SHALL show Pocket ID when it is offered or already linked, and SHALL retain other linked providers even when they are no longer offered.

#### Scenario: Login and registration offer only Pocket ID for OAuth

- **WHEN** the server offers only `pocketid`
- **THEN** login and registration show "Pocket ID" as the only OAuth button

#### Scenario: An account has another provider linked

- **WHEN** the server offers only `pocketid` and the account already has Google linked
- **THEN** the account authentication methods show Pocket ID and still show Google as connected and disconnectable
