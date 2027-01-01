import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript-api';
import { beforeEach, describe, expect, it } from 'vitest';
import { projectTemplateGenerator } from './generator.ts';
import type { GeneratorTree } from './tree.ts';

class MemoryTree implements GeneratorTree {
  readonly files = new Map<string, string>();
  read(filePath: string): string | undefined {
    return this.files.get(filePath);
  }
  write(filePath: string, content: string): void {
    this.files.set(filePath, content);
  }
  exists(filePath: string): boolean {
    return (
      this.files.has(filePath) ||
      [...this.files.keys()].some((path) => path.startsWith(`${filePath}/`))
    );
  }
}

describe('generated project build and typecheck', () => {
  let tree: MemoryTree;
  beforeEach(() => {
    tree = new MemoryTree();
    tree.write('package.json', JSON.stringify({ scripts: {} }));
    tree.write(
      'turbo.json',
      JSON.stringify({
        tasks: { transit: { dependsOn: ['^transit'] }, test: { dependsOn: ['^transit'] } },
      }),
    );
  });

  it('semantically typechecks generated API entrypoints against platform sources', async () => {
    await projectTemplateGenerator(tree, { name: 'generated-runtime-check' });
    const workspaceRoot = resolve(import.meta.dirname, '../../../../');
    const generatedRoot = resolve(workspaceRoot, 'apps/generated-runtime-check/server/src');
    const virtualSources = new Map([
      [join(generatedRoot, 'main.ts'), readGeneratedSource(tree, 'main.ts')],
      [join(generatedRoot, 'projectConfig.ts'), readGeneratedSource(tree, 'projectConfig.ts')],
      [join(generatedRoot, 'database-cli.ts'), readGeneratedSource(tree, 'database-cli.ts')],
    ]);
    const config = ts.readConfigFile(resolve(workspaceRoot, 'tsconfig.base.json'), ts.sys.readFile);
    if (config.error !== undefined) {
      throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
    }
    const parsedConfig = ts.parseJsonConfigFileContent(config.config, ts.sys, workspaceRoot);
    const compilerOptions: ts.CompilerOptions = {
      ...parsedConfig.options,
      customConditions: ['@ksojecki/platform-source'],
      paths: {
        '@ksojecki/platform-shared': [resolve(workspaceRoot, 'packages/shared/src/index.ts')],
        '@ksojecki/platform-server-platform': [
          resolve(workspaceRoot, 'packages/server-platform/src/index.ts'),
        ],
      },
      declarationMap: false,
      emitDeclarationOnly: false,
      noEmit: true,
      types: ['node'],
    };
    const host = ts.createCompilerHost(compilerOptions);
    const originalFileExists = host.fileExists.bind(host);
    const originalDirectoryExists = host.directoryExists?.bind(host) ?? (() => false);
    const originalReadFile = host.readFile.bind(host);
    const originalGetSourceFile = host.getSourceFile.bind(host);
    const virtualDirectories = getParentDirectories([...virtualSources.keys()]);
    const getVirtualSource = (filePath: string) => virtualSources.get(resolve(filePath));
    host.fileExists = (filePath) =>
      getVirtualSource(filePath) !== undefined || originalFileExists(filePath);
    host.directoryExists = (directoryPath) =>
      virtualDirectories.has(resolve(directoryPath)) || originalDirectoryExists(directoryPath);
    host.readFile = (filePath) => getVirtualSource(filePath) ?? originalReadFile(filePath);
    host.getSourceFile = (filePath, languageVersion, onError, shouldCreateNewSourceFile) => {
      const source = getVirtualSource(filePath);
      if (source !== undefined) {
        return ts.createSourceFile(filePath, source, languageVersion);
      }
      return originalGetSourceFile(filePath, languageVersion, onError, shouldCreateNewSourceFile);
    };

    const program = ts.createProgram([...virtualSources.keys()], compilerOptions, host);
    const diagnostics = ts.getPreEmitDiagnostics(program);
    expect(
      diagnostics.map((diagnostic) =>
        ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
      ),
    ).toEqual([]);
    const sourceFileNames = program.getSourceFiles().map((sourceFile) => sourceFile.fileName);
    expect(
      sourceFileNames.some((filePath) =>
        filePath.endsWith('/packages/shared/src/lib/workspaceConfig.ts'),
      ),
    ).toBe(true);
    expect(
      sourceFileNames.some((filePath) =>
        filePath.endsWith('/packages/server-platform/src/lib/startProjectServer.ts'),
      ),
    ).toBe(true);
  }, 60_000);

  it('builds both generated API entrypoints', async () => {
    const projectName = `generated-build-check-${Date.now()}-${process.pid}`;
    await projectTemplateGenerator(tree, { name: projectName });
    const workspaceRoot = resolve(import.meta.dirname, '../../../../');
    const projectRoot = resolve(workspaceRoot, 'apps', projectName);
    const apiRoot = resolve(projectRoot, 'server');

    try {
      for (const [filePath, contents] of tree.files) {
        const apiPrefix = `apps/${projectName}/server/`;
        if (!filePath.startsWith(apiPrefix)) {
          continue;
        }
        const destination = resolve(workspaceRoot, filePath);
        mkdirSync(dirname(destination), { recursive: true });
        writeFileSync(destination, contents);
      }
      const workspacePackages = resolve(apiRoot, 'node_modules/@ksojecki');
      mkdirSync(workspacePackages, { recursive: true });
      symlinkSync(
        resolve(workspaceRoot, 'packages/server-platform'),
        resolve(workspacePackages, 'platform-server-platform'),
        'dir',
      );
      symlinkSync(
        resolve(workspaceRoot, 'packages/shared'),
        resolve(workspacePackages, 'platform-shared'),
        'dir',
      );
      symlinkSync(
        resolve(workspaceRoot, 'packages/cli'),
        resolve(workspacePackages, 'platform-cli'),
        'dir',
      );

      const result = spawnSync(
        resolve(workspaceRoot, 'node_modules/.bin/vite'),
        ['build', '--config', 'vite.config.mts', '--mode', 'production'],
        { cwd: apiRoot, encoding: 'utf8' },
      );
      expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
      expect(existsSync(resolve(apiRoot, 'dist/main.js'))).toBe(true);
      expect(existsSync(resolve(apiRoot, 'dist/database.js'))).toBe(true);
    } finally {
      rmSync(projectRoot, { recursive: true, force: true });
      rmSync(resolve(workspaceRoot, 'node_modules/.vite/projects', projectName), {
        recursive: true,
        force: true,
      });
    }
  }, 60_000);
});

function readGeneratedSource(tree: MemoryTree, fileName: string): string {
  const source = tree.read(`apps/generated-runtime-check/server/src/${fileName}`);
  if (source === undefined) {
    throw new Error(`Expected generated API source: ${fileName}`);
  }
  return source;
}

function getParentDirectories(filePaths: string[]): Set<string> {
  const directories = new Set<string>();
  for (const filePath of filePaths) {
    let directory = resolve(filePath, '..');
    while (!directories.has(directory)) {
      directories.add(directory);
      const parent = resolve(directory, '..');
      if (parent === directory) {
        break;
      }
      directory = parent;
    }
  }
  return directories;
}
