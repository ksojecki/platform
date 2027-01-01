import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCommand } from 'citty';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateProjectCommand } from './generateProjectCommand.ts';

const workspaces: string[] = [];

function createWorkspace(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'generate-project-'));
  workspaces.push(root);
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: {} }));
  writeFileSync(path.join(root, 'turbo.json'), JSON.stringify({ tasks: {} }));
  return root;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const root of workspaces.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('generate-project command', () => {
  it('generates the project in the workspace root without starting another process', async () => {
    const root = createWorkspace();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await runCommand(
      generateProjectCommand(() => root),
      { rawArgs: ['sample'] },
    );

    expect(existsSync(path.join(root, 'apps/sample/server/src/projectConfig.ts'))).toBe(true);
    expect(existsSync(path.join(root, 'apps/sample/web/src/app/projectConfig.ts'))).toBe(true);
    const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(Object.keys(manifest.scripts)).toContain('dev:sample');
  });

  it('rejects an invalid name and writes nothing', async () => {
    const root = createWorkspace();

    await expect(
      runCommand(
        generateProjectCommand(() => root),
        { rawArgs: ['../outside'] },
      ),
    ).rejects.toThrow(/Invalid project name/);
    expect(existsSync(path.join(root, 'apps'))).toBe(false);
  });

  it('generates a standalone repository at --dir without requiring a monorepo root', async () => {
    const targetDir = mkdtempSync(path.join(tmpdir(), 'generate-standalone-'));
    workspaces.push(targetDir);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await runCommand(
      generateProjectCommand(() => {
        throw new Error('findWorkspaceRoot should not be called in standalone mode');
      }),
      { rawArgs: ['demo', '--standalone', '--dir', targetDir, '--scope', '@acme'] },
    );

    expect(existsSync(path.join(targetDir, 'pnpm-workspace.yaml'))).toBe(true);
    expect(existsSync(path.join(targetDir, 'server/src/projectConfig.ts'))).toBe(true);
    expect(existsSync(path.join(targetDir, 'web/src/app/projectConfig.ts'))).toBe(true);
    const serverPkg = JSON.parse(
      readFileSync(path.join(targetDir, 'server/package.json'), 'utf8'),
    ) as { name: string };
    expect(serverPkg.name).toBe('@acme/demo-server');
  });
});
