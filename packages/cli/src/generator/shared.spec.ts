import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PURPOSE_UI_VERSION } from './shared.ts';

describe('PURPOSE_UI_VERSION', () => {
  it('matches the purpose-ui version of the workspace catalog', () => {
    const workspace = readFileSync(
      fileURLToPath(new URL('../../../../pnpm-workspace.yaml', import.meta.url)),
      'utf8',
    );

    expect(/'@ksojecki\/purpose-ui': (\S+)/.exec(workspace)?.[1]).toBe(PURPOSE_UI_VERSION);
  });
});
