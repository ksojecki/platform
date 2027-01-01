# web-platform-account Specification

## Purpose

Defines the shared account page that platform apps show to signed-in users, including profile editing, the avatar, sign-in methods and preferences, and the navbar account control.

## Requirements

### Requirement: Account page layout

The account page SHALL show an identity header (avatar, display name, email and role), then the Profile, Sign-in methods and Preferences sections, then any sections the app adds. Sections SHALL be separated by spacing and dividers, not framed cards.

#### Scenario: Section order

- **WHEN** a signed-in user of a consuming application opens `/account`
- **THEN** the page shows the identity header followed by "Profile", "Sign-in methods" and "Preferences", in that order, and no section has a card frame

#### Scenario: Narrow screen

- **WHEN** the account page renders at 375px wide
- **THEN** each section's title and description stack above its controls, with no horizontal scrolling

### Requirement: Profile editing

The Profile section SHALL let the user edit first name, last name and display name and save them with one action. The display name SHALL be required. After saving, the header and navbar SHALL show the new display name without a reload.

#### Scenario: Save names

- **WHEN** the user changes the display name to "Ada L." and selects Save
- **THEN** a success message appears and the header and navbar show "Ada L."

#### Scenario: Empty display name

- **WHEN** the user clears the display name and selects Save
- **THEN** the field shows an error, and nothing is sent

### Requirement: Avatar controls

The Profile section SHALL show the current avatar, or initials when there is none, with actions to upload a photo and, when a photo exists, remove it. The upload SHALL accept JPEG, PNG or WebP files up to 5 MB.

#### Scenario: Upload a photo

- **WHEN** the user picks a 2 MB JPEG
- **THEN** the avatar updates in the Profile section, the header and the navbar

#### Scenario: File too large or wrong type

- **WHEN** the user picks a 7 MB PNG or a GIF
- **THEN** an error names the accepted types and size, and the avatar does not change

#### Scenario: Remove the photo

- **WHEN** the user selects Remove
- **THEN** the avatar falls back to initials everywhere, and the Remove action disappears

### Requirement: Sign-in methods section

The Sign-in methods section SHALL list the password and each offered or linked OAuth provider with its icon and state. Changing the password SHALL use a non-destructive style. Only disconnecting a provider SHALL use the destructive style.

#### Scenario: Action styles

- **WHEN** the section lists a connected password and a connected Pocket ID that can be disconnected
- **THEN** "Change password" uses a quiet style and only "Disconnect" uses the destructive style

### Requirement: Navbar account control

The navbar account control for a signed-in user SHALL show the avatar and the display name. On narrow screens it MAY show only the avatar, and it SHALL keep the display name as its accessible name.

#### Scenario: Narrow navbar

- **WHEN** the navbar renders at 375px wide for "Ada Lovelace"
- **THEN** the control shows the avatar, and a screen reader announces "Ada Lovelace"

### Requirement: Access tokens section

The account page SHALL include an "Access tokens" section after Preferences. It SHALL list the user's tokens (name, scopes, prefix, created, expires, last used, revoked) and let the user create a token by name, scopes (`read` and `write`, both selected by default) and expiry (default 7 days, up to 365) and revoke one. After creation it SHALL show the plaintext token once with a copy action and a warning that it cannot be shown again.

#### Scenario: Create and copy

- **WHEN** a user creates a token named "data import"
- **THEN** the section shows the plaintext token with a copy button, and after the user dismisses it the list shows the token by prefix only

#### Scenario: Revoke

- **WHEN** a user confirms revoking a token
- **THEN** the token shows as revoked without a page reload
