# web-platform-whats-new Specification

## Purpose

Defines the build label and the "What's new" page of the shared web shell.

## Requirements

### Requirement: Build label in the footer

The shared web shell SHALL show the app version and the first 7 characters of the commit SHA in its footer, read from `/api/version`. The label SHALL link to the "What's new" page for signed-in users.

#### Scenario: Build information available

- **WHEN** a page renders and `/api/version` returns a SHA
- **THEN** the footer shows `v<version> (<short sha>)`

#### Scenario: Build information unavailable

- **WHEN** the request to `/api/version` fails or returns no SHA
- **THEN** the footer shows the version alone, or nothing when the request failed, and the page still renders

### Requirement: What's new page

Each app SHALL provide a "What's new" page for signed-in users that lists the changelog entries from `/api/changelog`, newest first, with the entry matching the running version marked as current.

#### Scenario: Viewing the changelog

- **WHEN** a signed-in user opens the page
- **THEN** every released version appears with its notes

#### Scenario: Empty changelog

- **WHEN** the endpoint returns no entries
- **THEN** the page shows an empty state instead of a blank list
