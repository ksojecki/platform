# ADR 0002: A reusable project template, one application per user base

- Status: proposed
- Date: 2026-06-21

## Context

Applications need the same backend orchestration, shared contracts, auth, account, session and OAuth code. Creating one by copying another means untangling its features from the reusable parts by hand.

Two requirements apply:

- each application has a separate user base
- each application has a separate database

So the platform must not become one runtime that serves many applications with a shared authenticated user base.

## Decision

New applications start from a project template, not from a shared authenticated entry point.

- shared platform capabilities live in the platform packages
- each application has its own server and web app
- each application owns its database, users, sessions, OAuth records and data
- application features live in the application
- reuse happens through shared libraries and a generator

## Consequences

Positive:

- New applications reuse auth, session, OAuth, account and UI foundations without sharing user data.
- The boundary between generic and application code is clear.
- Adding an application is a scaffolded step instead of copy-paste.

Negative:

- There is more than one application bootstrap to maintain.
- Application-specific contracts and routes must be kept out of the shared packages.

## Rejected alternatives

### Shared multi-application portal

It would push towards one user base and one account surface, which conflicts with separate users and databases.

### Copy an existing application for each new one

It duplicates auth, OAuth, account and session logic, and fixes become harder to propagate.

See [project template](../project-template.md) for what the generator creates today.
