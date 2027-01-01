import { existsSync } from 'node:fs';
import path from 'node:path';

export function findWorkspaceRoot(startDirectory = process.cwd()) {
  let directory = path.resolve(startDirectory);

  while (true) {
    const hasPnpmWorkspace = existsSync(path.join(directory, 'pnpm-workspace.yaml'));
    const hasTurboWorkspace =
      existsSync(path.join(directory, 'package.json')) &&
      existsSync(path.join(directory, 'turbo.json'));
    if (hasPnpmWorkspace || hasTurboWorkspace) {
      return directory;
    }

    const parent = path.dirname(directory);
    if (parent === directory) {
      throw new Error('Could not find the platform workspace root from the current directory.');
    }
    directory = parent;
  }
}
