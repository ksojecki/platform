import { existsSync } from 'node:fs';
import path from 'node:path';

export function findWorkspaceRoot(startDirectory = process.cwd()) {
  let directory = path.resolve(startDirectory);

  while (true) {
    // Only this marks the root: Turbo package configurations put turbo.json in nested packages.
    if (existsSync(path.join(directory, 'pnpm-workspace.yaml'))) {
      return directory;
    }

    const parent = path.dirname(directory);
    if (parent === directory) {
      throw new Error('Could not find the platform workspace root from the current directory.');
    }
    directory = parent;
  }
}
