import { createRequire } from 'node:module';
import path from 'node:path';
import { joinPathFragments, names, type GeneratorTree } from './tree.ts';

export const PURPOSE_UI_VERSION = '0.32.1';
// All platform packages share one version. Self-reference resolves from both src and dist.
export const DEFAULT_PLATFORM_VERSION: string = createRequire(import.meta.url)(
  '@ksojecki/platform-cli/package.json',
).version;

export interface ProjectTemplateSchema {
  name: string;
  standalone?: boolean;
  scope?: string;
  tarballDir?: string;
  platformVersion?: string;
}

export interface NormalizedOptions {
  apiPackageName: string;
  apiPort: number;
  chromeDebugPort: number;
  displayName: string;
  frontendBaseUrl: string;
  name: string;
  platformVersion: string;
  projectConfigConstName: string;
  projectPropertyName: string;
  projectRoot: string;
  scope: string | undefined;
  standalone: boolean;
  tarballDir: string | undefined;
  tsconfigBasePath: string;
  webPackageName: string;
  webPort: number;
}

const DEFAULT_RUNTIME_OPTIONS = {
  apiPort: 3000,
  chromeDebugPort: 9222,
  frontendBaseUrl: 'https://localhost:3000',
  webPort: 4200,
};

function normalizeScope(scope: string | undefined, standalone: boolean): string | undefined {
  if (scope === undefined) {
    return standalone ? undefined : '@ksojecki';
  }
  const trimmed = scope.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (!/^@?[a-z0-9][a-z0-9-]*$/.test(trimmed)) {
    throw new Error(`Invalid package scope: ${scope}`);
  }
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

function formatPackageName(scope: string | undefined, packageName: string): string {
  return scope ? `${scope}/${packageName}` : packageName;
}

export function resolvePlatformDependency(
  packageName: `@ksojecki/${string}`,
  options: NormalizedOptions,
): string {
  if (!options.standalone) {
    return 'catalog:';
  }
  if (options.tarballDir) {
    const slug = packageName.slice('@ksojecki/'.length);
    return `file:${path.resolve(options.tarballDir, `ksojecki-${slug}-${options.platformVersion}.tgz`)}`;
  }
  return options.platformVersion;
}

function parseProjectName(rawName: string): { fileName: string; propertyName: string } {
  if (typeof rawName !== 'string' || rawName.trim().length === 0) {
    throw new Error('Project name must not be empty.');
  }
  const trimmed = rawName.trim();
  if (!/^[a-zA-Z0-9]+(?:[- ][a-zA-Z0-9]+)*$/.test(trimmed)) {
    throw new Error(`Invalid project name: ${rawName}`);
  }
  const parsedName = names(trimmed);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(parsedName.fileName)) {
    throw new Error(`Invalid project name: ${rawName}`);
  }
  return parsedName;
}

export function normalizeOptions(schema: ProjectTemplateSchema): NormalizedOptions {
  const { fileName: projectName, propertyName } = parseProjectName(schema.name);
  const standalone = schema.standalone === true;
  const scope = normalizeScope(schema.scope, standalone);
  return {
    apiPackageName: formatPackageName(scope, `${projectName}-server`),
    apiPort: DEFAULT_RUNTIME_OPTIONS.apiPort,
    chromeDebugPort: DEFAULT_RUNTIME_OPTIONS.chromeDebugPort,
    displayName: toDisplayName(projectName),
    frontendBaseUrl: DEFAULT_RUNTIME_OPTIONS.frontendBaseUrl,
    name: projectName,
    platformVersion: schema.platformVersion?.trim() || DEFAULT_PLATFORM_VERSION,
    projectConfigConstName: `${propertyName}ProjectConfig`,
    projectPropertyName: propertyName,
    projectRoot: standalone ? '.' : joinPathFragments('apps', projectName),
    scope,
    standalone,
    tarballDir: schema.tarballDir ? path.resolve(schema.tarballDir) : undefined,
    tsconfigBasePath: standalone ? '../tsconfig.base.json' : '../../../tsconfig.base.json',
    webPackageName: formatPackageName(scope, `${projectName}-web`),
    webPort: DEFAULT_RUNTIME_OPTIONS.webPort,
  };
}

export function writeJson(tree: GeneratorTree, filePath: string, value: unknown): void {
  writeFile(tree, filePath, `${JSON.stringify(value, null, 2)}\n`);
}

export function writeFile(tree: GeneratorTree, filePath: string, content: string): void {
  tree.write(filePath, content);
}

function toDisplayName(projectName: string): string {
  return projectName
    .split('-')
    .filter((part) => part.length > 0)
    .map((part) => `${part[0]?.toUpperCase() ?? ''}${part.slice(1)}`)
    .join(' ');
}
