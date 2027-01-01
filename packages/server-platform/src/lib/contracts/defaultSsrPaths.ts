import path from 'node:path';
import { resolveProjectLayout } from '@ksojecki/platform-shared';
import type { ServerPlatformSsrOptions } from '../routes/ssr';

export function defaultSsrPaths(
  projectId: string,
  cwd: string = process.cwd(),
): ServerPlatformSsrOptions {
  const { webRoot } = resolveProjectLayout(projectId, cwd);
  return {
    webRoot,
    production: {
      clientRoot: path.join(webRoot, 'dist', 'client'),
      serverEntryPath: path.join(webRoot, 'dist', 'server', 'entry-server.mjs'),
    },
  };
}
