import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveProjectLayout } from './projectLayout';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'platform-layout-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('resolveProjectLayout', () => {
  it('resolves monorepo paths when apps/<projectId> exists', () => {
    const root = createTempDir();
    mkdirSync(join(root, 'apps', 'demo', 'server'), { recursive: true });
    mkdirSync(join(root, 'apps', 'demo', 'web'), { recursive: true });

    expect(resolveProjectLayout('demo', root)).toEqual({
      mode: 'monorepo',
      projectRoot: join(root, 'apps', 'demo'),
      serverRoot: join(root, 'apps', 'demo', 'server'),
      webRoot: join(root, 'apps', 'demo', 'web'),
    });
  });

  it('resolves standalone paths when server/ or web/ exists at the repo root', () => {
    const root = createTempDir();
    mkdirSync(join(root, 'server'), { recursive: true });
    mkdirSync(join(root, 'web'), { recursive: true });

    expect(resolveProjectLayout('demo', root)).toEqual({
      mode: 'standalone',
      projectRoot: root,
      serverRoot: join(root, 'server'),
      webRoot: join(root, 'web'),
    });
  });
});
