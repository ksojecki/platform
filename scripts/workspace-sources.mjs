import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

// Walks the workspace source folders for the repository check scripts.

export const sourceRoots = ['packages', 'scripts'];
const skippedDirectories = new Set(['node_modules', 'dist', 'e2e-results', 'test-output']);

/** Returns every folder under `directory` that holds a package.json, without descending into packages. */
export function listPackageDirectories(directory) {
  if (!existsSync(directory)) {
    return [];
  }
  if (existsSync(path.join(directory, 'package.json'))) {
    return [directory];
  }
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !skippedDirectories.has(entry.name))
    .flatMap((entry) => listPackageDirectories(path.join(directory, entry.name)));
}

function listSourceFiles(directory, files = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory() && !skippedDirectories.has(entry.name)) {
      listSourceFiles(fullPath, files);
    } else if (/\.(?:ts|tsx|mts)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      files.push(fullPath);
    }
  }
  return files;
}

/** Returns workspace-relative paths of the TypeScript sources under the source roots, without declarations. */
export function listWorkspaceSources(workspaceRoot) {
  return sourceRoots
    .filter((root) => existsSync(path.join(workspaceRoot, root)))
    .flatMap((root) => listSourceFiles(path.join(workspaceRoot, root)))
    .map((file) => path.relative(workspaceRoot, file).split(path.sep).join('/'));
}
