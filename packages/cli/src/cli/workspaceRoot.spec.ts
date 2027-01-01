import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findWorkspaceRoot } from '../../bin/workspace.ts';

describe('findWorkspaceRoot', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(path.join(os.tmpdir(), 'platform-workspace-root-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function writePackage(...segments: string[]): string {
    const packageRoot = path.join(directory, ...segments);
    mkdirSync(packageRoot, { recursive: true });
    writeFileSync(path.join(packageRoot, 'package.json'), '{}');
    writeFileSync(path.join(packageRoot, 'turbo.json'), '{}');

    return packageRoot;
  }

  it('skips a nested package with its own turbo.json', () => {
    writeFileSync(path.join(directory, 'pnpm-workspace.yaml'), '');

    expect(findWorkspaceRoot(writePackage('apps', 'demo', 'server'))).toBe(directory);
  });

  it('finds a standalone root from the root itself', () => {
    writeFileSync(path.join(directory, 'pnpm-workspace.yaml'), '');

    expect(findWorkspaceRoot(directory)).toBe(directory);
  });

  it('throws when no directory has pnpm-workspace.yaml', () => {
    expect(() => findWorkspaceRoot(writePackage('server'))).toThrow(
      'Could not find the platform workspace root',
    );
  });
});
