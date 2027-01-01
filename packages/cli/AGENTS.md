# Platform CLI Agent Guide

- Keep generator behavior in `src/generator/` and launcher behavior in `src/launch/`.
- The CLI uses Node.js 26 type stripping and does not require a build before invocation.
- Keep project defaults in `packages/shared/src/lib/workspaceConfig.ts`; preserve browser, no-browser, Turbo watch, and shutdown behavior.
- Keep runtime dependencies declared in this package so pruned project workspaces install correctly.
