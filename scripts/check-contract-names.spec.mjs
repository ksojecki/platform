import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { checkWorkspace, findRenames } from './check-contract-names.mjs';

const packageNames = new Set(['@ksojecki/demo-shared', '@ksojecki/platform-shared']);
const fixtures = [];

function createWorkspace(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'contract-names-'));
  fixtures.push(root);
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return root;
}

afterEach(() => {
  for (const directory of fixtures.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('findRenames', () => {
  it('accepts workspace names imported under their own names', () => {
    const source = "import { type DemoAccount, parseAccount } from '@ksojecki/demo-shared';\n";
    assert.deepEqual(findRenames(source, packageNames), []);
  });

  it('flags a workspace name renamed on import, including subpath imports', () => {
    const source = `import type { DemoAccount as Account } from '@ksojecki/demo-shared';
import { SESSION_COOKIE_NAME as cookieName } from '@ksojecki/platform-shared/auth';
`;
    assert.deepEqual(findRenames(source, packageNames), [
      'DemoAccount from @ksojecki/demo-shared is renamed to Account',
      'SESSION_COOKIE_NAME from @ksojecki/platform-shared/auth is renamed to cookieName',
    ]);
  });

  it('flags a re-export that renames a workspace name', () => {
    const source = "export { DemoAccount as Account } from '@ksojecki/demo-shared';\n";
    assert.deepEqual(findRenames(source, packageNames), [
      'DemoAccount from @ksojecki/demo-shared is renamed to Account',
    ]);
  });

  it('flags type and const aliases of a workspace import', () => {
    const source = `import { type DemoAccount, SESSION_COOKIE_NAME } from '@ksojecki/demo-shared';
export type Account = DemoAccount;
const cookieName = SESSION_COOKIE_NAME;
`;
    assert.deepEqual(findRenames(source, packageNames), [
      'type Account only renames DemoAccount',
      'const cookieName only renames SESSION_COOKIE_NAME',
    ]);
  });

  it('allows an alias that narrows or wraps a workspace type', () => {
    const source = `import type { DemoAccount } from '@ksojecki/demo-shared';
export type AccountDraft = Partial<DemoAccount>;
type AccountId = DemoAccount['id'];
`;
    assert.deepEqual(findRenames(source, packageNames), []);
  });

  it('allows a rename when the file declares the original name itself', () => {
    const source = `import { startClient as startClientApp } from '@ksojecki/platform-shared';
export function startClient() {
  return startClientApp();
}
`;
    assert.deepEqual(findRenames(source, packageNames), []);
  });

  it('ignores renames of relative and third-party imports', () => {
    const source = `import { a as b } from './local';
import { useState as useLocalState } from 'react';
type Local = b;
`;
    assert.deepEqual(findRenames(source, packageNames), []);
  });
});

describe('checkWorkspace', () => {
  it('reports renames with workspace-relative paths and skips build output', () => {
    const root = createWorkspace({
      'packages/demo/shared/package.json': JSON.stringify({ name: '@ksojecki/demo-shared' }),
      'packages/demo/web/package.json': JSON.stringify({ name: '@ksojecki/demo-web' }),
      'packages/demo/web/src/clean.ts':
        "import type { DemoAccount } from '@ksojecki/demo-shared';\n",
      'packages/demo/web/src/renamed.ts':
        "import type { DemoAccount as Account } from '@ksojecki/demo-shared';\n",
      'packages/demo/web/dist/renamed.ts':
        "import type { DemoAccount as Account } from '@ksojecki/demo-shared';\n",
    });
    assert.deepEqual(checkWorkspace(root), [
      'packages/demo/web/src/renamed.ts: DemoAccount from @ksojecki/demo-shared is renamed to Account',
    ]);
  });
});
