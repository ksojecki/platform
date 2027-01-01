---
'@ksojecki/platform-cli': patch
'@ksojecki/platform-pages': patch
---

`start-project` and the Vite config helpers now find the repository root from a package that has its own `turbo.json`; only `pnpm-workspace.yaml` marks the root.

`@ksojecki/platform-pages` no longer installs the server and web platform packages itself: every peer dependency is optional, so install the ones for the side you use.

The CLI package now ships the `capture-page` and `headless-chrome-devtools` commands.

Peer dependencies on platform packages now accept later patch releases.
