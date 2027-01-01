import { joinPathFragments, type GeneratorTree } from './tree.ts';
import {
  resolvePlatformDependency,
  type NormalizedOptions,
  writeFile,
  writeJson,
} from './shared.ts';

export function writeApiApp(tree: GeneratorTree, options: NormalizedOptions): void {
  const apiRoot = options.standalone ? 'server' : joinPathFragments(options.projectRoot, 'server');
  writeApiPackageJson(tree, apiRoot, options);
  writeApiTsConfigs(tree, apiRoot, options);
  writeFile(tree, joinPathFragments(apiRoot, 'vite.config.mts'), createApiViteConfig(options));
  writeFile(tree, joinPathFragments(apiRoot, 'vitest.config.mts'), createApiVitestConfig(options));
  writeFile(tree, joinPathFragments(apiRoot, 'src/main.ts'), createApiMain(options));
  writeFile(tree, joinPathFragments(apiRoot, 'src/database-cli.ts'), createDatabaseCli(options));
  writeFile(
    tree,
    joinPathFragments(apiRoot, 'src/projectConfig.ts'),
    createApiProjectConfig(options),
  );
  writeFile(
    tree,
    joinPathFragments(apiRoot, 'src/projectConfig.spec.ts'),
    createApiProjectConfigSpec(options),
  );
}

function writeApiPackageJson(
  tree: GeneratorTree,
  apiRoot: string,
  options: NormalizedOptions,
): void {
  const viteBuildCommand = 'vite build --config vite.config.mts';
  const typecheckCommand =
    'tsc --noEmit -p tsconfig.app.json && tsc --noEmit -p tsconfig.spec.json';
  const workspaceRootCd = options.standalone ? '..' : '../../..';

  writeJson(tree, joinPathFragments(apiRoot, 'package.json'), {
    name: options.apiPackageName,
    version: '0.0.1',
    private: true,
    scripts: {
      build: `${viteBuildCommand} --mode production`,
      'build:development': `${viteBuildCommand} --mode development`,
      typecheck: typecheckCommand,
      test: 'vitest run --config vitest.config.mts',
      'test:integration': 'VITEST_SUITE=integration vitest run --config vitest.config.mts',
      start: `cd ${workspaceRootCd} && NODE_ENV=production node ${apiRoot}/dist/main.js`,
      'db:status': `cd ${workspaceRootCd} && node ${apiRoot}/dist/database.js status`,
      'db:migrate': `cd ${workspaceRootCd} && node ${apiRoot}/dist/database.js migrate`,
      'db:initialize': `cd ${workspaceRootCd} && node ${apiRoot}/dist/database.js initialize`,
      dev: `start-project ${options.name}`,
      serve: `start-project ${options.name}`,
    },
    dependencies: {
      '@ksojecki/platform-shared': resolvePlatformDependency('@ksojecki/platform-shared', options),
      '@ksojecki/platform-server-platform': resolvePlatformDependency(
        '@ksojecki/platform-server-platform',
        options,
      ),
      '@ksojecki/platform-cli': resolvePlatformDependency('@ksojecki/platform-cli', options),
      dotenv: '^18.0.5',
      fastify: '^5.12.5',
      'fastify-plugin': '^6.0.0',
      pg: '8.23.1',
      vite: '8.4.4',
    },
    devDependencies: {
      '@types/node': '26.6.11',
      ...(options.standalone ? { typescript: '^7.0.2' } : {}),
      vitest: '5.1.2',
    },
  });
}

function writeApiTsConfigs(tree: GeneratorTree, apiRoot: string, options: NormalizedOptions): void {
  writeJson(tree, joinPathFragments(apiRoot, 'tsconfig.app.json'), {
    extends: options.tsconfigBasePath,
    compilerOptions: {
      outDir: 'dist',
      types: ['node'],
      rootDir: 'src',
    },
    include: ['src/**/*.ts'],
    exclude: ['src/**/*.spec.ts', 'src/**/*.test.ts'],
  });

  writeJson(tree, joinPathFragments(apiRoot, 'tsconfig.json'), {
    extends: './tsconfig.spec.json',
    compilerOptions: {
      rootDir: '.',
    },
    include: ['src/**/*.ts', 'vite.config.mts', 'vitest.config.mts'],
  });

  writeJson(tree, joinPathFragments(apiRoot, 'tsconfig.spec.json'), {
    extends: options.tsconfigBasePath,
    compilerOptions: {
      types: ['node', 'vitest/globals'],
      rootDir: 'src',
      module: 'esnext',
      moduleResolution: 'bundler',
    },
    include: ['src/**/*.ts'],
  });
}

function createApiViteConfig(options: NormalizedOptions): string {
  return `/// <reference types="vitest" />
import { defineConfig } from 'vite';
import { apiViteConfig } from '@ksojecki/platform-cli/vite';

export default defineConfig(({ mode }) =>
  apiViteConfig(import.meta.dirname, '${options.projectRoot}', '${options.name}', mode),
);
`;
}

function createApiVitestConfig(options: NormalizedOptions): string {
  if (options.standalone) {
    return `import { defineConfig } from 'vitest/config';
import { vitestNodeConfig } from '@ksojecki/platform-cli/vite';

export default defineConfig(vitestNodeConfig(import.meta.url));
`;
  }

  return `import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

const workspaceRelativeRoot = '../../../';
const sharedSourcePath = fileURLToPath(
  new URL(\`\${workspaceRelativeRoot}libs/shared/src/index.ts\`, import.meta.url),
);
const serverPlatformSourcePath = fileURLToPath(
  new URL(
    \`\${workspaceRelativeRoot}libs/server-platform/src/index.ts\`,
    import.meta.url,
  ),
);

export default defineConfig({
  resolve: {
    alias: {
      '@ksojecki/platform-shared': sharedSourcePath,
      '@ksojecki/platform-server-platform': serverPlatformSourcePath,
    },
    conditions: ['@ksojecki/platform-source'],
  },
  test: {
    globals: true,
    environment: 'node',
    include: process.env.VITEST_SUITE === 'integration'
      ? ['**/*.integration.spec.ts']
      : ['src/**/*.{spec,test}.ts'],
    exclude: process.env.VITEST_SUITE === 'integration'
      ? configDefaults.exclude
      : [...configDefaults.exclude, '**/*.integration.spec.ts'],
    passWithNoTests: true,
  },
});
`;
}

function createApiMain(options: NormalizedOptions): string {
  return `import { startProjectServer } from '@ksojecki/platform-server-platform';
import { ${options.projectConfigConstName} } from './projectConfig';

startProjectServer({
  projectId: '${options.name}',
  project: ${options.projectConfigConstName},
});
`;
}

function createApiProjectConfig(options: NormalizedOptions): string {
  if (options.standalone) {
    return `import {
  defaultSsrPaths,
  type ServerPlatformProjectConfig,
} from '@ksojecki/platform-server-platform';
import { loadProjectEnv } from '@ksojecki/platform-shared';

loadProjectEnv('${options.name}');

export const ${options.projectConfigConstName}: ServerPlatformProjectConfig = {
  projectId: '${options.name}',
  database: {
    backend: 'postgres',
    seedInitialUser: false,
  },
  ssr: defaultSsrPaths('${options.name}'),
};
`;
  }

  return `import path from 'node:path';
import type { ServerPlatformProjectConfig } from '@ksojecki/platform-server-platform';
import { loadProjectEnv } from '@ksojecki/platform-shared';

loadProjectEnv('${options.name}');

export const ${options.projectConfigConstName}: ServerPlatformProjectConfig = {
  projectId: '${options.name}',
  database: {
    backend: 'postgres',
    seedInitialUser: false,
  },
  ssr: {
    webRoot: path.resolve(process.cwd(), 'apps/${options.name}/web'),
    production: {
      clientRoot: path.resolve(
        process.cwd(),
        'apps/${options.name}/web/dist/client',
      ),
      serverEntryPath: path.resolve(
        process.cwd(),
        'apps/${options.name}/web/dist/server/entry-server.mjs',
      ),
    },
  },
};
`;
}

function createApiProjectConfigSpec(options: NormalizedOptions): string {
  return `import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ${options.projectConfigConstName} } from './projectConfig';

describe('${options.projectConfigConstName}', () => {
  it('uses PostgreSQL without seeding and serves the built web app', () => {
    const { database, projectId, ssr } = ${options.projectConfigConstName};

    expect(projectId).toBe('${options.name}');
    expect(database).toEqual({ backend: 'postgres', seedInitialUser: false });
    expect(ssr?.production?.serverEntryPath).toContain(
      path.join('web', 'dist', 'server', 'entry-server.mjs'),
    );
  });
});
`;
}

function createDatabaseCli(options: NormalizedOptions): string {
  return `import {
  applyPostgresMigrations,
  getPostgresMigrationStatus,
  platformPostgresMigrations,
  provisionPostgresAdministrator,
} from '@ksojecki/platform-server-platform';
import { loadProjectEnv } from '@ksojecki/platform-shared';

loadProjectEnv('${options.name}');

export async function runDatabaseCommand(args = process.argv.slice(2), env = process.env) {
  const command = args[0];
  if (!['status', 'migrate', 'initialize'].includes(command ?? '') || args.length > 1) {
    throw new Error('Usage: db:status|db:migrate|db:initialize');
  }
  if (env.DATABASE_BACKEND !== 'postgres') {
    throw new Error('Set DATABASE_BACKEND=postgres.');
  }
  const url = env.DATABASE_URL;
  if (!url || !['postgres:', 'postgresql:'].includes(new URL(url).protocol)) {
    throw new Error('Set DATABASE_URL to a PostgreSQL connection URL.');
  }
  if (command === 'status') {
    return getPostgresMigrationStatus(url, platformPostgresMigrations);
  }
  if (command === 'migrate') {
    return applyPostgresMigrations(url, platformPostgresMigrations);
  }
  const email = env.AUTH_INITIAL_USER_EMAIL;
  const password = env.AUTH_INITIAL_USER_PASSWORD;
  if (!email || !password) {
    throw new Error('Set AUTH_INITIAL_USER_EMAIL and AUTH_INITIAL_USER_PASSWORD to initialize the administrator.');
  }
  await applyPostgresMigrations(url, platformPostgresMigrations);
  return provisionPostgresAdministrator(url, email, password);
}

function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  const safeMessages = [
    'Usage: db:status|db:migrate|db:initialize',
    'Set DATABASE_BACKEND=postgres.',
    'Set DATABASE_URL to a PostgreSQL connection URL.',
    'Set AUTH_INITIAL_USER_EMAIL and AUTH_INITIAL_USER_PASSWORD to initialize the administrator.',
  ];
  if (safeMessages.includes(message)) {
    return message;
  }
  if (/^PostgreSQL migration .+\\.$/.test(message)) {
    return message;
  }
  return 'PostgreSQL database command failed.';
}

if (process.argv[1]?.endsWith('/database.js')) {
  runDatabaseCommand().then(
    (result) => process.stdout.write(JSON.stringify(result, null, 2) + '\\n'),
    (error: unknown) => {
      process.stderr.write(safeError(error) + '\\n');
      process.exitCode = 1;
    },
  );
}
`;
}
