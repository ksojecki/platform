import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLATFORM_VERSION, PURPOSE_UI_VERSION } from './shared.ts';

describe('generator versions', () => {
  it('matches the purpose-ui version of the workspace catalog', () => {
    const workspace = readFileSync(
      fileURLToPath(new URL('../../../../pnpm-workspace.yaml', import.meta.url)),
      'utf8',
    );

    expect(/'@ksojecki\/purpose-ui': (\S+)/.exec(workspace)?.[1]).toBe(PURPOSE_UI_VERSION);
  });

  it('defaults the platform version to the CLI package version', () => {
    const manifest = JSON.parse(
      readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'),
    ) as { version: string };

    expect(DEFAULT_PLATFORM_VERSION).toBe(manifest.version);
  });
});
