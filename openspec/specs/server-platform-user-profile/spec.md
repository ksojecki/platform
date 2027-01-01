# server-platform-user-profile Specification

## Purpose

Defines how the server lets signed-in users read and change their profile names and avatar, how avatars are stored and served, and how a provider picture becomes the avatar.

## Requirements

### Requirement: Session user carries an avatar URL

Every `AuthUser` the server returns SHALL include `avatarUrl`: a same-origin URL that changes whenever the avatar changes, or `null` when the user has no avatar.

#### Scenario: User with an avatar

- **WHEN** a user with an avatar calls `GET /api/auth/session`
- **THEN** `user.avatarUrl` is `/api/users/<id>/avatar?v=<version>`

#### Scenario: User without an avatar

- **WHEN** a user without an avatar calls `GET /api/auth/session`
- **THEN** `user.avatarUrl` is `null`

### Requirement: Update profile names

`PATCH /api/profile` SHALL let the signed-in user set `name`, `surname` and `displayName`, and SHALL return the updated `AuthUser`. Values SHALL be trimmed. `displayName` SHALL be 1 to 60 characters, and `name` and `surname` SHALL be at most 60 characters each.

#### Scenario: Valid update

- **WHEN** the user sends `{ "name": " Ada ", "surname": "Lovelace", "displayName": "Ada L." }`
- **THEN** the response is 200 with `name` "Ada" and `displayName` "Ada L.", and the next session read returns the same values

#### Scenario: Blank display name

- **WHEN** the user sends `displayName: "   "`
- **THEN** the response is 400 and nothing changes

#### Scenario: Guest

- **WHEN** a request without a session calls `PATCH /api/profile`
- **THEN** the response is 401

### Requirement: Upload an avatar

`PUT /api/profile/avatar` SHALL accept a JPEG, PNG or WebP body of at most 5 MB. The server SHALL decode it, center-crop it to a square, resize it to 256 by 256 pixels, re-encode it as WebP without metadata, store it in PostgreSQL, and return the updated `AuthUser`.

#### Scenario: Valid photo

- **WHEN** the user uploads a 3000 by 2000 JPEG with GPS metadata
- **THEN** the stored avatar is a 256 by 256 WebP with no metadata, and `avatarUrl` changes

#### Scenario: Not an image

- **WHEN** the body is a PDF sent with `Content-Type: image/png`
- **THEN** the response is 415 and the previous avatar stays

#### Scenario: Too large

- **WHEN** the body is larger than 5 MB
- **THEN** the response is 413 and the previous avatar stays

### Requirement: Remove an avatar

`DELETE /api/profile/avatar` SHALL delete the signed-in user's avatar and return the `AuthUser` with `avatarUrl: null`. Deleting a missing avatar SHALL also succeed.

#### Scenario: Remove

- **WHEN** a user with an avatar calls `DELETE /api/profile/avatar`
- **THEN** the response is 200 with `avatarUrl: null`, and `GET /api/users/<id>/avatar` returns 404

### Requirement: Serve avatars

`GET /api/users/:id/avatar` SHALL return the stored WebP to any signed-in user, with `Content-Type: image/webp` and `X-Content-Type-Options: nosniff`. Browsers MAY store a private copy but SHALL revalidate it before reuse. The route SHALL return 404 when there is no avatar and 401 without a session.

#### Scenario: Cached read

- **WHEN** a signed-in user requests an avatar URL twice
- **THEN** the server checks the current session and returns 304 if the image has not changed, allowing the browser to reuse its private copy

#### Scenario: Guest

- **WHEN** a request without a session asks for an avatar
- **THEN** the response is 401

### Requirement: Import the OAuth provider picture

When an OAuth sign-in creates an account, or signs into an account that has never had an avatar, and the provider returns an `https` picture URL, the server SHALL download it once and store it as the avatar, using the upload processing. A failed or slow download SHALL NOT block sign-in. The server SHALL never replace an existing avatar with a provider picture, and SHALL NOT import one after the user removed their avatar.

#### Scenario: First Google sign-in

- **WHEN** a new user signs in with Google, which returns a picture URL
- **THEN** the account is created with that picture as its 256px avatar

#### Scenario: Existing avatar

- **WHEN** a user who uploaded a photo signs in with Google
- **THEN** the uploaded photo stays

#### Scenario: Removed avatar

- **WHEN** a user removes their avatar and later signs in with Google, which still returns a picture
- **THEN** the user still has no avatar

#### Scenario: Picture download fails

- **WHEN** the picture URL times out after 5 seconds or returns an error
- **THEN** sign-in completes and the user has no avatar
