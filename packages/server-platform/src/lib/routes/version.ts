import { readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveProjectLayout } from '@ksojecki/platform-shared';
import type { FastifyInstance } from 'fastify';

export interface VersionRouteOptions {
  projectId: string;
  /** Overrides the app's server package.json path. */
  packageJsonPath?: string;
  /** Overrides the base directory used to resolve the default server package.json path. */
  cwd?: string;
}

function readPackageVersion(packageJsonPath: string): string {
  try {
    const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version?: unknown };
    return typeof packageJson.version === 'string' ? packageJson.version : 'unknown';
  } catch {
    return 'unknown';
  }
}

export default function versionRoutes(fastify: FastifyInstance, options: VersionRouteOptions) {
  const packageJsonPath =
    options.packageJsonPath ??
    path.join(resolveProjectLayout(options.projectId, options.cwd).serverRoot, 'package.json');
  const version = process.env.APP_VERSION || readPackageVersion(packageJsonPath);
  const sha = process.env.GIT_SHA || null;
  const builtAt = process.env.BUILD_TIME || null;

  fastify.get('/api/version', function () {
    return { app: options.projectId, version, sha, builtAt };
  });
}
