import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// The published packages, in publish order: each one comes after the packages it depends on.
export const PACKAGE_DIRECTORIES = ['shared', 'server-platform', 'web-platform', 'pages', 'cli'];
export const PACKAGE_NAMES = PACKAGE_DIRECTORIES.map(
  (directory) => `@ksojecki/platform-${directory}`,
);

const NPM_REGISTRY = 'https://registry.npmjs.org';

/** Runs a command and returns its stdout; throws with stderr attached when it fails. */
export function runCommand(command, args, options = {}) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  });
}

/** The version all packages share, read from the shared package. */
export function readReleaseVersion(root) {
  const manifest = readFileSync(path.join(root, 'packages/shared/package.json'), 'utf8');

  return JSON.parse(manifest).version;
}

/** False only when npm says the version does not exist; any other failure is thrown. */
export function isPublished(name, version, run = runCommand) {
  try {
    const found = run('npm', ['view', `${name}@${version}`, 'version', '--registry', NPM_REGISTRY]);

    return found.trim() !== '';
  } catch (error) {
    if (/\bE404\b/.test(String(error.stderr))) {
      return false;
    }

    throw error;
  }
}
