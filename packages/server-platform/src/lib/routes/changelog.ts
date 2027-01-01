import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveProjectLayout } from '@ksojecki/platform-shared';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { type ChangelogEntry, parseChangelog } from './changelogParser';

export interface ChangelogRouteOptions {
  projectId: string;
  /** Overrides the app's CHANGELOG.md path. */
  changelogPath?: string;
  /** Overrides the base directory used to resolve the default CHANGELOG.md path. */
  cwd?: string;
}

async function loadChangelog(
  changelogPath: string,
  log: FastifyBaseLogger,
): Promise<ChangelogEntry[]> {
  try {
    return parseChangelog(await readFile(changelogPath, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
    log.warn({ changelogPath }, 'CHANGELOG.md not found; returning empty changelog');
    return [];
  }
}

export default function changelogRoutes(fastify: FastifyInstance, options: ChangelogRouteOptions) {
  const defaultPath =
    options.changelogPath ??
    path.join(resolveProjectLayout(options.projectId, options.cwd).serverRoot, 'CHANGELOG.md');

  fastify.get(
    '/api/changelog',
    { preHandler: fastify.requireAuthenticatedSession },
    function (request) {
      return loadChangelog(process.env.CHANGELOG_PATH || defaultPath, request.log);
    },
  );
}
