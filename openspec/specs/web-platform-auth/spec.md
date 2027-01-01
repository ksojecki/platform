# web-platform-auth Specification

## Purpose

Defines how guests sign in and register in platform apps: the full-page login and registration screens, guest redirects and the return path after signing in.

## Requirements

### Requirement: Login is a full page

Each platform app SHALL serve sign-in at `/login` as a full page and SHALL NOT open sign-in in a modal or through a `?login=1` query.

#### Scenario: Guest opens the login page

- **WHEN** a guest opens `/login`
- **THEN** the page shows the app brand, a "Sign in" heading, the offered OAuth buttons, an "or" divider and the email and password form, in that order

#### Scenario: Old login query

- **WHEN** a guest opens `/?login=1`
- **THEN** no modal opens, and the guest follows the normal redirect for `/`

### Requirement: Guests return to the page they asked for

A guest who opens a protected route SHALL be redirected to `/login?next=<path and query>`, and after a successful password or OAuth sign-in SHALL land on that path. `next` SHALL be honoured only when it is a same-origin path that starts with a single `/`; otherwise the app's post-login route SHALL be used.

#### Scenario: Protected route

- **WHEN** a guest opens `/reports?month=2026-11` and signs in with a password
- **THEN** the browser lands on `/reports?month=2026-11`

#### Scenario: In-page sign-in prompt

- **WHEN** a guest on `/items/42` selects the sign-in action in the access prompt and signs in
- **THEN** the browser lands on `/items/42`

#### Scenario: OAuth keeps the return path

- **WHEN** a guest on `/login?next=/settings` signs in with Pocket ID
- **THEN** the OAuth callback lands on `/settings`

#### Scenario: OAuth keeps the query

- **WHEN** a guest on `/login?next=%2Freports%3Fmonth%3D2026-11` signs in with Pocket ID
- **THEN** the OAuth callback lands on `/reports?month=2026-11`

#### Scenario: Foreign next value

- **WHEN** a guest signs in from `/login?next=//evil.example` or `/login?next=https://evil.example`
- **THEN** the browser lands on the app's post-login route

#### Scenario: Signed-in user opens the login page

- **WHEN** a signed-in user opens `/login?next=/settings`
- **THEN** the app redirects to `/settings` without showing the form

### Requirement: Login and registration share one layout

`/login` and `/register` SHALL use one centered column, at most 24rem wide, with no card frame around it. OAuth buttons SHALL come before the email form, and every field SHALL have a visible label. The layout SHALL be the same on desktop and mobile.

#### Scenario: Mobile width

- **WHEN** either page renders at 375px wide
- **THEN** every OAuth button label fits on one line and nothing scrolls horizontally

#### Scenario: Field labels

- **WHEN** a screen reader reaches the email field
- **THEN** it announces the visible label "Email", not only a placeholder

#### Scenario: No OAuth providers

- **WHEN** the server offers no OAuth providers
- **THEN** the page shows only the email form, with no "or" divider

### Requirement: Pages link to each other

When registration is enabled, `/login` SHALL link to `/register` and `/register` SHALL link to `/login`, both keeping `next`. When registration is disabled, `/login` SHALL show no registration link.

#### Scenario: Registration disabled

- **WHEN** an application that disables registration renders `/login`
- **THEN** no "Create account" link appears

#### Scenario: Switch to registration

- **WHEN** a guest on `/login?next=/reports` follows "Create account"
- **THEN** the browser opens `/register?next=/reports`
