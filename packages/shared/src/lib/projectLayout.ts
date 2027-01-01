import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export type ProjectLayoutMode = 'monorepo' | 'standalone';

export interface ResolvedProjectLayout {
  mode: ProjectLayoutMode;
  projectRoot: string;
  serverRoot: string;
  webRoot: string;
}

export function resolveProjectLayout(
  projectId: string,
  cwd: string = process.cwd(),
): ResolvedProjectLayout {
  const root = resolve(cwd);
  const monorepoRoot = resolve(root, 'apps', projectId);

  if (
    existsSync(resolve(monorepoRoot, 'server')) ||
    existsSync(resolve(monorepoRoot, 'web')) ||
    existsSync(monorepoRoot)
  ) {
    return {
      mode: 'monorepo',
      projectRoot: monorepoRoot,
      serverRoot: resolve(monorepoRoot, 'server'),
      webRoot: resolve(monorepoRoot, 'web'),
    };
  }

  if (existsSync(resolve(root, 'server')) || existsSync(resolve(root, 'web'))) {
    return {
      mode: 'standalone',
      projectRoot: root,
      serverRoot: resolve(root, 'server'),
      webRoot: resolve(root, 'web'),
    };
  }

  return {
    mode: 'monorepo',
    projectRoot: monorepoRoot,
    serverRoot: resolve(monorepoRoot, 'server'),
    webRoot: resolve(monorepoRoot, 'web'),
  };
}
