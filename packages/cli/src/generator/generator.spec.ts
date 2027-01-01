import { beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

type JsonObject = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  extends?: string[];
  name?: string;
  nx?: unknown;
  scripts?: Record<string, string>;
  tasks?: Record<string, unknown>;
};

const serverPlatformPackage = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../../../packages/server-platform/package.json', import.meta.url)),
    'utf8',
  ),
) as JsonObject;

describe('projectTemplateGenerator', () => {
  let tree: MemoryTree;

  beforeEach(() => {
    tree = new MemoryTree();
    tree.write(
      'package.json',
      JSON.stringify({ scripts: { 'dev:other-app': 'existing command' } }),
    );
    tree.write(
      'turbo.json',
      JSON.stringify({
        tasks: { transit: { dependsOn: ['^transit'] }, test: { dependsOn: ['^transit'] } },
      }),
    );
  });

  it('generates web and server tests that use the platform test setup', async () => {
    await projectTemplateGenerator(tree, { name: 'my-new-app' });

    expect(tree.read('apps/my-new-app/web/src/test-setup.ts')).toContain(
      "await import('@ksojecki/platform-web-platform/test-setup');",
    );
    expect(tree.read('apps/my-new-app/web/src/app/routes.spec.tsx')).toContain('<AppRoutes />');
    expect(tree.read('apps/my-new-app/server/src/projectConfig.spec.ts')).toContain(
      "from './projectConfig'",
    );
  });

  it('emits web files that pass the shared UI guard', async () => {
    await projectTemplateGenerator(tree, { name: 'my-new-app' });

    const root = mkdtempSync(join(tmpdir(), 'ui-guard-'));
    try {
      for (const [file, source] of tree.files) {
        if (file.startsWith('apps/my-new-app/web/') && file.endsWith('.tsx')) {
          mkdirSync(dirname(join(root, file)), { recursive: true });
          writeFileSync(join(root, file), source);
        }
      }
      mkdirSync(join(root, 'scripts'));
      writeFileSync(join(root, 'scripts/ui-allowlist.json'), '[]');
      const guard = fileURLToPath(
        new URL('../../../../scripts/check-ui-usage.mjs', import.meta.url),
      );

      expect(() => execFileSync('node', [guard, '--root', root], { stdio: 'pipe' })).not.toThrow();
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });

  it('generates Turbo-ready API and web workspaces with root aliases', async () => {
    await projectTemplateGenerator(tree, { name: 'my-new-app' });

    const apiRoot = 'apps/my-new-app/server';
    const webRoot = 'apps/my-new-app/web';
    const rootTurboBefore = tree.read('turbo.json');
    const apiPackage = readJson(tree, `${apiRoot}/package.json`);
    const webPackage = readJson(tree, `${webRoot}/package.json`);
    const rootPackage = readJson(tree, 'package.json');

    expect(tree.exists(`${apiRoot}/src/main.ts`)).toBe(true);
    expect(tree.exists(`${apiRoot}/src/projectConfig.ts`)).toBe(true);
    expect(tree.read(`${apiRoot}/src/projectConfig.ts`)).toContain("backend: 'postgres'");
    expect(tree.read(`${apiRoot}/src/projectConfig.ts`)).toContain('seedInitialUser: false');
    expect(tree.exists(`${apiRoot}/src/database-cli.ts`)).toBe(true);
    expect(tree.read('apps/my-new-app/.env.example')).toContain('DATABASE_BACKEND=postgres');
    expect(tree.read('apps/my-new-app/README.md')).toContain('AUTH_INITIAL_USER_PASSWORD');
    expect(tree.exists(`${webRoot}/src/app/routes.tsx`)).toBe(true);
    expect(apiPackage.name).toBe('@ksojecki/my-new-app-server');
    expect(apiPackage.scripts).toMatchObject({
      build: 'vite build --config vite.config.mts --mode production',
      'build:development': 'vite build --config vite.config.mts --mode development',
      dev: 'start-project my-new-app',
      start: 'cd ../../.. && NODE_ENV=production node apps/my-new-app/server/dist/main.js',
      serve: 'start-project my-new-app',
      typecheck: expect.stringContaining('tsc --noEmit'),
      test: 'vitest run --config vitest.config.mts',
    });
    expect(apiPackage.scripts).toHaveProperty('db:status');
    expect(apiPackage.scripts).toHaveProperty('db:migrate');
    expect(apiPackage.scripts).toHaveProperty('db:initialize');
    expect(apiPackage).not.toHaveProperty('nx');
    expect(apiPackage.dependencies).toMatchObject({
      '@ksojecki/platform-cli': 'catalog:',
      '@ksojecki/platform-shared': 'catalog:',
      '@ksojecki/platform-server-platform': 'catalog:',
      fastify: expect.any(String),
      pg: expect.any(String),
      vite: expect.any(String),
    });
    expect(apiPackage.devDependencies).toMatchObject({
      vitest: expect.any(String),
    });
    // Feature plugins import fastify, fastify-plugin and pg directly, and the bundled
    // platform-shared env loader imports dotenv. Everything else that server-platform
    // depends on reaches the app through server-platform.
    const appImports = new Set(['dotenv', 'fastify', 'fastify-plugin', 'pg']);
    const platformProvided = Object.keys(serverPlatformPackage.dependencies ?? {}).filter(
      (name) => !appImports.has(name) && !name.startsWith('@ksojecki/'),
    );
    expect(
      platformProvided.filter((name) => name in (apiPackage.dependencies ?? {})),
    ).toStrictEqual([]);
    expect(apiPackage.dependencies).not.toHaveProperty('better-sqlite3');
    expect(apiPackage.devDependencies).not.toHaveProperty('@types/better-sqlite3');
    expect(apiPackage.devDependencies).not.toHaveProperty('vite');

    expect(webPackage.name).toBe('@ksojecki/my-new-app-web');
    expect(webPackage.dependencies).toMatchObject({
      '@ksojecki/purpose-ui': 'catalog:',
      '@ksojecki/platform-web-platform': 'catalog:',
      react: '19.3.1',
      'react-dom': '19.3.1',
      'react-router': expect.any(String),
      '@tanstack/react-query': '5.108.11',
    });
    expect(webPackage.devDependencies).toMatchObject({
      '@types/react': '19.3.0',
      '@types/react-dom': '19.3.0',
      '@vitejs/plugin-react': expect.any(String),
      '@tailwindcss/vite': expect.any(String),
      vite: expect.any(String),
      vitest: expect.any(String),
    });
    expect(webPackage.scripts).toMatchObject({
      build: expect.stringContaining('dist/client'),
      'build-server': expect.stringContaining('dist/server'),
      typecheck: expect.stringContaining('tsc --noEmit'),
      test: 'vitest run --config vite.config.mts',
      dev: 'vite',
    });
    expect(webPackage).not.toHaveProperty('nx');
    expect(rootPackage.scripts?.['dev:other-app']).toBe('existing command');
    expect(rootPackage.scripts?.['dev:my-new-app']).toContain('launch-project my-new-app');
    expect(rootPackage.scripts?.['dev:my-new-app']).toContain('--default-api-port 3000');
    expect(rootPackage.scripts?.['serve:my-new-app']).toBe(
      'turbo watch dev --filter=@ksojecki/my-new-app-server',
    );
    expect(rootPackage.scripts?.['build:my-new-app']).toBe(
      'turbo run build build-server --filter=@ksojecki/my-new-app-server --filter=@ksojecki/my-new-app-web',
    );
    expect(tree.exists(`${apiRoot}/tsconfig.json`)).toBe(true);
    expect(tree.exists(`${webRoot}/tsconfig.json`)).toBe(true);
    for (const configPath of [`${apiRoot}/tsconfig.json`, `${webRoot}/tsconfig.json`]) {
      expect(JSON.parse(tree.read(configPath) ?? '{}')).not.toHaveProperty('references');
    }
    expect(JSON.parse(tree.read(`${webRoot}/tsconfig.json`) ?? '{}').include).toContain(
      'vite.config.mts',
    );
    expect(JSON.parse(tree.read(`${apiRoot}/tsconfig.json`) ?? '{}')).toMatchObject({
      compilerOptions: { rootDir: '.' },
      include: ['src/**/*.ts', 'vite.config.mts', 'vitest.config.mts'],
    });
    for (const configPath of [
      `${apiRoot}/tsconfig.app.json`,
      `${apiRoot}/tsconfig.spec.json`,
      `${webRoot}/tsconfig.app.json`,
      `${webRoot}/tsconfig.spec.json`,
    ]) {
      expect(JSON.parse(tree.read(configPath) ?? '{}')).not.toHaveProperty('references');
    }
    const apiTurbo = readJson(tree, `${apiRoot}/turbo.json`);
    const webTurbo = readJson(tree, `${webRoot}/turbo.json`);
    expect(apiTurbo.extends).toEqual(['//']);
    expect(apiTurbo.tasks?.build).toMatchObject({
      outputs: ['dist/**'],
      env: ['NODE_ENV', 'VITE_*'],
      inputs: expect.arrayContaining(['.env', '.env.*']),
    });
    expect(apiTurbo.tasks?.['build:development']).toMatchObject({
      outputs: ['dist/**'],
    });
    expect(apiTurbo.tasks?.dev).toEqual({
      dependsOn: ['build:development'],
      interruptible: true,
      passThroughEnv: ['*'],
    });
    expect(webTurbo.extends).toEqual(['//']);
    expect(webTurbo.tasks?.build).toMatchObject({
      outputs: ['dist/client/**'],
      env: ['NODE_ENV', 'VITE_*'],
    });
    expect(webTurbo.tasks?.['build-server']).toMatchObject({
      outputs: ['dist/server/**'],
    });
    expect(
      JSON.parse(tree.read(`${apiRoot}/tsconfig.app.json`) ?? '{}').compilerOptions,
    ).toMatchObject({
      outDir: 'dist',
    });
    expect(
      JSON.parse(tree.read(`${webRoot}/tsconfig.app.json`) ?? '{}').compilerOptions,
    ).toMatchObject({
      outDir: 'dist',
    });
    expect(tree.read(`${apiRoot}/vite.config.mts`)).toContain(
      "apiViteConfig(import.meta.dirname, 'apps/my-new-app', 'my-new-app', mode)",
    );
    expect(tree.read(`${webRoot}/vite.config.mts`)).toContain(
      'webViteConfig({\n    appRoot: import.meta.dirname,',
    );
    expect(tree.read(`${webRoot}/src/entry-client.tsx`)).toContain(
      "from '@ksojecki/platform-web-platform'",
    );
    expect(tree.read(`${webRoot}/src/entry-server.tsx`)).toContain(
      "from '@ksojecki/platform-web-platform/server'",
    );
    expect(tree.read(`${webRoot}/src/styles.css`)).toContain('themes: false;');
    expect(tree.read(`${webRoot}/src/styles.css`)).toContain(
      "@import '@ksojecki/purpose-ui/theme.css';",
    );
    expect(tree.read(`${webRoot}/src/styles.css`)).toContain(
      "@source '../node_modules/@ksojecki/purpose-ui/dist';",
    );
    expect(tree.read(`${webRoot}/src/styles.css`)).toContain(
      "@source '../node_modules/@ksojecki/platform-web-platform/dist';",
    );
    expect(tree.read(`${apiRoot}/vitest.config.mts`)).toContain('vitestNodeConfig');
    expect(tree.read(`${webRoot}/src/app/HomePage.tsx`)).toContain(
      "from '@ksojecki/purpose-ui/layout'",
    );
    expect(tree.read(`${webRoot}/src/app/HomePage.tsx`)).not.toContain("from 'react-router'");
    expect(tree.read(`${webRoot}/src/app/i18n/i18n.ts`)).toContain(
      'initPlatformI18n(i18n, { resources });',
    );
    expect(tree.read(`${apiRoot}/src/projectConfig.ts`)).toContain(
      'apps/my-new-app/web/dist/server/entry-server.mjs',
    );
    expect(webPackage.scripts).not.toHaveProperty('build-client');
    expect(tree.read('turbo.json')).toBe(rootTurboBefore);
  });

  it('generates standalone login and registration routes', async () => {
    await projectTemplateGenerator(tree, { name: 'my-new-app' });

    const appRoot = 'apps/my-new-app/web/src/app';
    const routes = tree.read(`${appRoot}/routes.tsx`);
    expect(tree.read(`${appRoot}/projectConfig.ts`)).toContain("login: '/login'");
    expect(routes).toContain('path={routes.login}');
    expect(routes).toContain('<LoginPage');
    expect(routes).toContain('<RequireAuth loginTo={routes.login}>');
    expect(routes).toContain('<RegisterPage');
    expect(tree.read(`${appRoot}/layout/AppLayout.tsx`)).toContain(
      'loginTo={frontendProjectConfig.routes.login}',
    );
  });

  it('refuses to overwrite an existing project', async () => {
    tree.write('apps/existing-app/README.md', 'existing');

    await expect(projectTemplateGenerator(tree, { name: 'existing-app' })).rejects.toThrow(
      'Project directory already exists: apps/existing-app',
    );
    expect(tree.read('apps/existing-app/README.md')).toBe('existing');
    expect(tree.exists('apps/existing-app/server/package.json')).toBe(false);
  });

  it('rejects names that could escape the projects directory', async () => {
    await expect(projectTemplateGenerator(tree, { name: '../outside' })).rejects.toThrow(
      'Invalid project name',
    );
    expect(tree.exists('outside/server/package.json')).toBe(false);
  });

  it('requires a valid Turbo task config before writing generated files', async () => {
    tree.files.delete('turbo.json');

    await expect(projectTemplateGenerator(tree, { name: 'missing-turbo' })).rejects.toThrow(
      'Cannot generate a project without turbo.json',
    );
    expect(tree.exists('apps/missing-turbo')).toBe(false);
  });
});

function readJson(tree: GeneratorTree, filePath: string): JsonObject {
  const contents = tree.read(filePath);
  if (contents === undefined) {
    throw new Error(`Expected generated file: ${filePath}`);
  }
  return JSON.parse(contents) as JsonObject;
}
