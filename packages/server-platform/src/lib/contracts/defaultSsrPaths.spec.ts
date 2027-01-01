import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultSsrPaths } from './defaultSsrPaths';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('defaultSsrPaths', () => {
  it('resolves the web root and production paths under apps/<id>/web', () => {
    expect(defaultSsrPaths('demo', '/workspace')).toEqual({
      webRoot: '/workspace/apps/demo/web',
      production: {
        clientRoot: '/workspace/apps/demo/web/dist/client',
        serverEntryPath: '/workspace/apps/demo/web/dist/server/entry-server.mjs',
      },
    });
  });

  it('resolves the web root and production paths at root web/ in standalone repositories', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'ssr-paths-standalone-'));
    tempDirs.push(root);
    mkdirSync(path.join(root, 'web'), { recursive: true });
    mkdirSync(path.join(root, 'server'), { recursive: true });

    expect(defaultSsrPaths('demo', root)).toEqual({
      webRoot: path.join(root, 'web'),
      production: {
        clientRoot: path.join(root, 'web', 'dist', 'client'),
        serverEntryPath: path.join(root, 'web', 'dist', 'server', 'entry-server.mjs'),
      },
    });
  });
});
