import {
  resolvePlatformDependency,
  type NormalizedOptions,
  writeFile,
  writeJson,
} from './shared.ts';
import type { GeneratorTree } from './tree.ts';

const PLATFORM_PACKAGES = [
  '@ksojecki/platform-shared',
  '@ksojecki/platform-server-platform',
  '@ksojecki/platform-web-platform',
  '@ksojecki/platform-cli',
] as const;

export function writeStandaloneRootFiles(tree: GeneratorTree, options: NormalizedOptions): void {
  writeStandalonePackageJson(tree, options);
  writeStandalonePnpmWorkspace(tree, options);
  writeStandaloneTurboJson(tree);
  writeStandaloneTsConfigBase(tree);
  writeFile(
    tree,
    '.gitignore',
    `node_modules
dist
test-output
.turbo
.env
.env.local
tmp
*.tsbuildinfo
`,
  );
  writeFile(tree, 'Dockerfile', createStandaloneDockerfile(options));
}

function writeStandalonePackageJson(tree: GeneratorTree, options: NormalizedOptions): void {
  writeJson(tree, 'package.json', {
    name: `${options.name}-workspace`,
    version: '0.0.1',
    private: true,
    packageManager: 'pnpm@12.16.1',
    engines: {
      node: '>=26.0.0',
    },
    scripts: {
      dev: `launch-project ${options.name} --default-api-port ${String(options.apiPort)} --default-frontend-base-url ${options.frontendBaseUrl} --default-chrome-debug-port ${String(options.chromeDebugPort)}`,
      serve: `turbo watch dev --filter=${options.apiPackageName}`,
      build: 'turbo run build build-server',
      typecheck: 'turbo run typecheck',
      test: 'turbo run test',
    },
    devDependencies: {
      '@ksojecki/platform-cli': resolvePlatformDependency('@ksojecki/platform-cli', options),
      tslib: '2.9.1',
      turbo: '2.11.14',
      typescript: '^7.0.2',
    },
  });
}

function writeStandalonePnpmWorkspace(tree: GeneratorTree, options: NormalizedOptions): void {
  const overrideLines = options.tarballDir
    ? [
        'overrides:',
        ...PLATFORM_PACKAGES.map(
          (pkg) => `  '${pkg}': '${resolvePlatformDependency(pkg, options)}'`,
        ),
      ]
    : [];

  writeFile(
    tree,
    'pnpm-workspace.yaml',
    [
      'packages:',
      "  - 'server'",
      "  - 'web'",
      'allowBuilds:',
      '  esbuild: true',
      '  protobufjs: false',
      '  sharp: true',
      ...overrideLines,
      '',
    ].join('\n'),
  );
}

function writeStandaloneTurboJson(tree: GeneratorTree): void {
  writeJson(tree, 'turbo.json', {
    $schema: 'https://turborepo.dev/schema.json',
    tasks: {
      transit: { dependsOn: ['^transit'] },
      build: { dependsOn: ['^build'], outputs: ['dist/**'] },
      'build:development': { dependsOn: ['^build'], outputs: ['dist/**'] },
      'build-server': { dependsOn: ['build', '^build'], outputs: ['dist/server/**'] },
      typecheck: { dependsOn: ['^build'] },
      test: { dependsOn: ['^transit'] },
      dev: { cache: false, persistent: true },
    },
  });
}

function writeStandaloneTsConfigBase(tree: GeneratorTree): void {
  writeJson(tree, 'tsconfig.base.json', {
    compilerOptions: {
      declaration: true,
      declarationMap: true,
      emitDeclarationOnly: true,
      outDir: './dist',
      importHelpers: true,
      isolatedModules: true,
      lib: ['es2022', 'es2023.array'],
      module: 'nodenext',
      moduleResolution: 'nodenext',
      noEmitOnError: true,
      noFallthroughCasesInSwitch: true,
      noImplicitOverride: true,
      noImplicitReturns: true,
      noUnusedLocals: true,
      skipLibCheck: true,
      strict: true,
      target: 'es2022',
    },
  });
}

function createStandaloneDockerfile(options: NormalizedOptions): string {
  return `FROM node:26-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.16.1
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm run build
RUN pnpm --filter=${options.apiPackageName} deploy --prod --legacy /prod/server \\
 && pnpm --filter=${options.webPackageName} deploy --prod --legacy /prod/web

FROM node:26-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /prod/server/package.json ./server/package.json
COPY --from=build /prod/server/node_modules ./server/node_modules
COPY --from=build /prod/web/package.json ./web/package.json
COPY --from=build /prod/web/node_modules ./web/node_modules
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/web/dist ./web/dist
EXPOSE 3000
CMD ["node", "server/dist/main.js"]
`;
}
