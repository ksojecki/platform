# Platform CLI Agent Guide

- Keep generator behavior in `src/generator/` and launcher behavior in `src/launch/`.
- Inside this repository the bins run as TypeScript sources with Node.js 26 type stripping; the published package runs the compiled `dist/`.
- `src/browser/headless-chrome-devtools.mjs` starts Chrome DevTools MCP with an isolated headless profile. It is published as the `headless-chrome-devtools` bin, and `capture.mjs` as `capture-page`.
- Keep project defaults in `packages/shared/src/lib/workspaceConfig.ts`; preserve browser, no-browser, Turbo watch, and shutdown behavior.
- Keep runtime dependencies declared in this package so pruned project workspaces install correctly.
