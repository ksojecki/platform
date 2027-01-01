# pages-content-page Specification

## Purpose

Defines how the shared content page from `@ksojecki/platform-pages` shows page titles and load errors.

## Requirements

### Requirement: Page title from the page

The content page SHALL show the page's own title in its title element. It SHALL NOT show the page slug as a title. A page without a title SHALL render no title element.

#### Scenario: Page with a title

- **WHEN** a content page has a title
- **THEN** the title element shows that title

#### Scenario: Home page without a title

- **WHEN** the home page of a consuming application has no title
- **THEN** the page renders no title element and the text "home" does not appear as a title

#### Scenario: Slug is never a title

- **WHEN** any content page renders without a title
- **THEN** the slug is not rendered in the title element

### Requirement: Load error uses a purpose-ui alert

When a content page fails to load, the page SHALL show the error message in a purpose-ui `Alert` in the error tone, or in the platform `ErrorState`, and SHALL NOT render a raw paragraph styled with `text-error`.

#### Scenario: Load fails

- **WHEN** the content page fails to load
- **THEN** the error message is shown in an `Alert` with the error tone or an `ErrorState`

#### Scenario: No raw error styling

- **WHEN** the content page shows a load error
- **THEN** no element uses the `text-error` class directly
