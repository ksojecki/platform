import { describe, expect, it } from 'vitest';
import { projectTemplateGenerator } from './generator.ts';
import type { GeneratorTree } from './tree.ts';

class StandaloneMemoryTree implements GeneratorTree {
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
      [...this.files.keys()].some((file) => file.startsWith(`${filePath}/`))
    );
  }
}

type PackageJson = {
  dependencies?: Record<string, string>;
  name?: string;
};

function readPackageJson(tree: GeneratorTree, filePath: string): PackageJson {
  const raw = tree.read(filePath);
  if (raw === undefined) {
    throw new Error(`Expected file: ${filePath}`);
  }
  return JSON.parse(raw) as PackageJson;
}

describe('projectTemplateGenerator (standalone mode)', () => {
  it('generates a complete standalone repository with local tarballs and custom scope', async () => {
    const tree = new StandaloneMemoryTree();
    await projectTemplateGenerator(tree, {
      name: 'demo-app',
      standalone: true,
      scope: '@acme',
      tarballDir: '/tmp/tarballs',
      platformVersion: '0.0.1',
    });

    const serverPkg = readPackageJson(tree, 'server/package.json');
    const webPkg = readPackageJson(tree, 'web/package.json');

    expect(tree.exists('pnpm-workspace.yaml')).toBe(true);
    expect(tree.exists('web/src/app/routes.spec.tsx')).toBe(true);
    expect(tree.exists('server/src/projectConfig.spec.ts')).toBe(true);
    expect(tree.read('server/package.json')).toContain(
      'cd .. && NODE_ENV=production node server/dist/main.js',
    );
    expect(tree.exists('turbo.json')).toBe(true);
    expect(tree.exists('tsconfig.base.json')).toBe(true);
    expect(tree.exists('.gitignore')).toBe(true);
    expect(tree.exists('.env.example')).toBe(true);
    expect(tree.exists('Dockerfile')).toBe(true);
    expect(tree.read('Dockerfile')).toContain('npm install --global pnpm@12.16.1');
    expect(tree.read('Dockerfile')).not.toContain('corepack');
    expect(tree.read('Dockerfile')).toContain(
      'COPY --from=build /prod/web/node_modules ./web/node_modules',
    );
    expect(serverPkg.name).toBe('@acme/demo-app-server');
    expect(webPkg.name).toBe('@acme/demo-app-web');
    expect(serverPkg.dependencies?.['@ksojecki/platform-shared']).toBe(
      'file:/tmp/tarballs/ksojecki-platform-shared-0.0.1.tgz',
    );
    expect(webPkg.dependencies?.['@ksojecki/purpose-ui']).not.toBe('catalog:');
    expect(webPkg.dependencies?.['react-i18next']).toBe('^18.0.3');
    expect(webPkg.dependencies?.['i18next']).toBe('^27.2.10');
    expect(webPkg.dependencies?.['@tanstack/react-query']).toBe('5.108.11');
    expect(tree.read('pnpm-workspace.yaml')).toContain(
      "'@ksojecki/platform-shared': 'file:/tmp/tarballs/ksojecki-platform-shared-0.0.1.tgz'",
    );
    expect(tree.read('server/tsconfig.app.json')).toContain('../tsconfig.base.json');
    expect(tree.read('server/vitest.config.mts')).toContain('vitestNodeConfig');
    expect(tree.read('server/src/projectConfig.ts')).toContain("defaultSsrPaths('demo-app')");
    expect(tree.read('web/src/styles.css')).toContain(
      "@source '../node_modules/@ksojecki/platform-web-platform/dist';",
    );
    expect(tree.read('web/src/styles.css')).not.toContain('libs/web-platform');
  });

  it('supports unscoped package names in standalone mode', async () => {
    const tree = new StandaloneMemoryTree();
    await projectTemplateGenerator(tree, {
      name: 'demo-app',
      standalone: true,
    });

    expect(readPackageJson(tree, 'server/package.json').name).toBe('demo-app-server');
    expect(readPackageJson(tree, 'web/package.json').name).toBe('demo-app-web');
  });

  it('refuses to overwrite existing root files in standalone mode', async () => {
    const tree = new StandaloneMemoryTree();
    tree.write('README.md', '# existing\n');

    await expect(
      projectTemplateGenerator(tree, {
        name: 'demo-app',
        standalone: true,
      }),
    ).rejects.toThrow('Standalone target already contains: README.md');
    expect(tree.read('README.md')).toBe('# existing\n');
  });
});
