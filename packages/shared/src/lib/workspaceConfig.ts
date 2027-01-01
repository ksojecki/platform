import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import dotenv from 'dotenv';
import { resolveProjectLayout } from './projectLayout.js';

export type ProjectId = string;

export interface ProjectWorkspaceConfig {
  apiPort: number;
  chromeDebugPort: number;
  frontendBaseUrl: string;
  webPort: number;
}

type EnvMap = Record<string, string>;

const DEFAULT_PROJECT_CONFIG: ProjectWorkspaceConfig = {
  apiPort: 3000,
  chromeDebugPort: 9222,
  frontendBaseUrl: 'https://localhost:3000',
  webPort: 4200,
};

const loadedProjects = new Set<string>();

export function loadProjectEnv(projectId: string, cwd: string = process.cwd()): void {
  const root = resolve(cwd);
  const cacheKey = `${root}\0${projectId}`;
  if (loadedProjects.has(cacheKey)) {
    return;
  }

  const { projectRoot } = resolveProjectLayout(projectId, root);
  const originalEnvKeys = new Set(Object.keys(process.env));

  for (const [key, value] of Object.entries(readMergedEnv(root, projectRoot))) {
    if (!originalEnvKeys.has(key)) {
      process.env[key] = value;
    }
  }

  loadedProjects.add(cacheKey);
}

function readMergedEnv(workspaceRoot: string, projectRoot: string): EnvMap {
  const envFilePaths = [resolve(workspaceRoot, '.env'), resolve(workspaceRoot, '.env.local')];
  if (projectRoot !== workspaceRoot) {
    envFilePaths.push(resolve(projectRoot, '.env'), resolve(projectRoot, '.env.local'));
  }

  const mergedEnv: EnvMap = {};

  for (const envFilePath of envFilePaths) {
    if (!existsSync(envFilePath)) {
      continue;
    }

    Object.assign(mergedEnv, dotenv.parse(readFileSync(envFilePath)));
  }

  return mergedEnv;
}

export function applyProjectRuntimeDefaults(
  projectId: string,
  fallbacks: Partial<ProjectWorkspaceConfig> = {},
): void {
  const config = getProjectWorkspaceConfig(projectId, fallbacks);
  process.env.PORT ??= String(config.apiPort);
  process.env.OAUTH_REDIRECT_BASE_URL ??= config.frontendBaseUrl;
}

export function getProjectApiPort(projectId: string, fallback?: number): number {
  return readIntegerFromEnv(
    process.env.PORT,
    getProjectWorkspaceConfig(projectId, { apiPort: fallback }).apiPort,
  );
}

export function getProjectChromeDebugPort(projectId: string, fallback?: number): number {
  return readIntegerFromEnv(
    process.env.CHROME_DEBUG_PORT,
    getProjectWorkspaceConfig(projectId, { chromeDebugPort: fallback }).chromeDebugPort,
  );
}

export function getProjectFrontendBaseUrl(projectId: string, fallback?: string): string {
  return (
    process.env.OAUTH_REDIRECT_BASE_URL ??
    getProjectWorkspaceConfig(projectId, { frontendBaseUrl: fallback }).frontendBaseUrl
  );
}

export function getProjectWebPort(projectId: string, fallback?: number): number {
  return readIntegerFromEnv(
    process.env.WEB_PORT,
    getProjectWorkspaceConfig(projectId, { webPort: fallback }).webPort,
  );
}

function getProjectWorkspaceConfig(
  _projectId: string,
  fallbacks: Partial<ProjectWorkspaceConfig> = {},
): ProjectWorkspaceConfig {
  return {
    apiPort: fallbacks.apiPort ?? DEFAULT_PROJECT_CONFIG.apiPort,
    chromeDebugPort: fallbacks.chromeDebugPort ?? DEFAULT_PROJECT_CONFIG.chromeDebugPort,
    frontendBaseUrl: fallbacks.frontendBaseUrl ?? DEFAULT_PROJECT_CONFIG.frontendBaseUrl,
    webPort: fallbacks.webPort ?? DEFAULT_PROJECT_CONFIG.webPort,
  };
}

function readIntegerFromEnv(value: string | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }

  const parsedValue = Number.parseInt(value, 10);

  if (Number.isNaN(parsedValue)) {
    return fallback;
  }

  return parsedValue;
}
