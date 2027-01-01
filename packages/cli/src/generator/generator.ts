import { writeApiApp } from './api.ts';
import { normalizeOptions, type NormalizedOptions, type ProjectTemplateSchema } from './shared.ts';
import { writeStandaloneRootFiles } from './standalone-root.ts';
import { joinPathFragments, type GeneratorTree, updateJson } from './tree.ts';
import { writeWebApp } from './web.ts';

export async function projectTemplateGenerator(
  tree: GeneratorTree,
  schema: ProjectTemplateSchema,
): Promise<void> {
  const options = normalizeOptions(schema);
  prepareTargetWorkspace(tree, options);

  writeApiApp(tree, options);
  writeWebApp(tree, options);
  writeAppTurboConfigs(tree, options);
  writeProjectDocs(tree, options);

  if (!options.standalone) {
    updateRootPackageScripts(tree, options);
  }
}

function prepareTargetWorkspace(tree: GeneratorTree, options: NormalizedOptions): void {
  if (options.standalone) {
    assertEmptyStandaloneTarget(tree);
    writeStandaloneRootFiles(tree, options);
    return;
  }
  if (tree.exists(options.projectRoot)) {
    throw new Error(`Project directory already exists: ${options.projectRoot}`);
  }
  assertRequiredFiles(tree);
  assertTurboConfig(tree);
}

function writeProjectDocs(tree: GeneratorTree, options: NormalizedOptions): void {
  const envExamplePath = options.standalone
    ? '.env.example'
    : joinPathFragments(options.projectRoot, '.env.example');
  const readmePath = options.standalone
    ? 'README.md'
    : joinPathFragments(options.projectRoot, 'README.md');
  tree.write(
    envExamplePath,
    `DATABASE_BACKEND=postgres\nDATABASE_URL=postgres://user:password@localhost:5432/${options.name}\nAUTH_INITIAL_USER_EMAIL=admin@example.test\nAUTH_INITIAL_USER_PASSWORD=replace-with-a-long-password\n`,
  );
  tree.write(
    readmePath,
    `# ${options.name}\n\nThis application uses its own PostgreSQL database and users. Copy .env.example to .env.local and set DATABASE_URL for this project. Development startup creates a missing database when the connection role has CREATEDB, applies migrations, and starts the API. It never provisions users.\n\nFrom the workspace root, build the API and use its controlled database commands with \`pnpm --filter=${options.apiPackageName} build\`, then \`db:status\`, \`db:migrate\`, or \`db:initialize\` for schema inspection, migration, or administrator provisioning. Initialization provisions the administrator from AUTH_INITIAL_USER_EMAIL and AUTH_INITIAL_USER_PASSWORD.\n\nThe \`start\` script runs the API with NODE_ENV=production, which needs SESSION_COOKIE_SECRET (at least 32 bytes) and OAUTH_REDIRECT_BASE_URL (public HTTPS origin) in the environment. Set them in the shell or the deployment environment.\n`,
  );
}

const STANDALONE_TARGET_PATHS = [
  'package.json',
  'pnpm-workspace.yaml',
  'turbo.json',
  'tsconfig.base.json',
  '.gitignore',
  '.env.example',
  'README.md',
  'Dockerfile',
  'server',
  'web',
];

function assertEmptyStandaloneTarget(tree: GeneratorTree): void {
  for (const existingPath of STANDALONE_TARGET_PATHS) {
    if (tree.exists(existingPath)) {
      throw new Error(`Standalone target already contains: ${existingPath}`);
    }
  }
}

function updateRootPackageScripts(tree: GeneratorTree, options: NormalizedOptions): void {
  updateJson(
    tree,
    'package.json',
    (value: { scripts?: Record<string, string>; [key: string]: unknown }) => {
      const scripts = value.scripts ?? {};
      scripts[`dev:${options.name}`] =
        `launch-project ${options.name} --default-api-port ${String(options.apiPort)} --default-frontend-base-url ${options.frontendBaseUrl} --default-chrome-debug-port ${String(options.chromeDebugPort)}`;
      scripts[`serve:${options.name}`] = `turbo watch dev --filter=${options.apiPackageName}`;
      scripts[`build:${options.name}`] =
        `turbo run build build-server --filter=${options.apiPackageName} --filter=${options.webPackageName}`;
      delete scripts[`launch:${options.name}`];
      value.scripts = scripts;
      return value;
    },
  );
}

function assertRequiredFiles(tree: GeneratorTree): void {
  for (const requiredFile of ['package.json']) {
    if (tree.read(requiredFile) === undefined) {
      throw new Error(`Cannot generate a project without ${requiredFile}.`);
    }
  }
}

function assertTurboConfig(tree: GeneratorTree): void {
  const contents = tree.read('turbo.json');
  if (contents === undefined) {
    throw new Error('Cannot generate a project without turbo.json.');
  }

  const value: unknown = JSON.parse(contents);
  if (!isRecord(value) || !isRecord(value.tasks)) {
    throw new Error('turbo.json must contain a tasks object.');
  }
}

function writeAppTurboConfigs(tree: GeneratorTree, options: NormalizedOptions): void {
  const root = '$TURBO_ROOT$';
  const appInputs = options.standalone
    ? ['$TURBO_DEFAULT$', `${root}/.env`, `${root}/.env.local`, '.env', '.env.*']
    : [
        '$TURBO_DEFAULT$',
        `${root}/.env`,
        `${root}/.env.local`,
        `${root}/${options.projectRoot}/.env`,
        `${root}/${options.projectRoot}/.env.local`,
        '.env',
        '.env.*',
      ];
  const appBuild = { inputs: appInputs, env: ['NODE_ENV', 'VITE_*'] };
  const extendsRoot = ['//'];
  const serverTurboPath = options.standalone
    ? 'server/turbo.json'
    : joinPathFragments(options.projectRoot, 'server/turbo.json');
  const webTurboPath = options.standalone
    ? 'web/turbo.json'
    : joinPathFragments(options.projectRoot, 'web/turbo.json');

  tree.write(
    serverTurboPath,
    `${JSON.stringify(
      {
        extends: extendsRoot,
        tasks: {
          build: { ...appBuild, outputs: ['dist/**'] },
          'build:development': { ...appBuild, outputs: ['dist/**'] },
          dev: {
            dependsOn: ['build:development'],
            interruptible: true,
            passThroughEnv: ['*'],
          },
        },
      },
      null,
      2,
    )}\n`,
  );
  tree.write(
    webTurboPath,
    `${JSON.stringify(
      {
        extends: extendsRoot,
        tasks: {
          build: { ...appBuild, outputs: ['dist/client/**'] },
          'build-server': { ...appBuild, outputs: ['dist/server/**'] },
        },
      },
      null,
      2,
    )}\n`,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
