#!/usr/bin/env node
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isPublished,
  PACKAGE_DIRECTORIES,
  readReleaseVersion,
  runCommand,
} from './npm-packages.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// `pnpm pack` resolves workspace:/catalog: specs and applies publishConfig.
function pack({ root, directory, version, destination, run }) {
  const packageRoot = path.join(root, 'packages', directory);
  const manifest = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  if (manifest.version !== version) {
    throw new Error(`${manifest.name} is at ${manifest.version}, expected ${version}.`);
  }
  run('pnpm', ['pack', '--pack-destination', destination], { cwd: packageRoot });
  const fileName = `${manifest.name.slice(1).replace('/', '-')}-${version}.tgz`;

  return { name: manifest.name, tarball: path.join(destination, fileName) };
}

function publish({ tarball }, run) {
  const flags = ['--provenance', '--access', 'public', '--tag', 'latest'];
  run('npm', ['publish', tarball, ...flags, '--registry', 'https://registry.npmjs.org'], {
    stdio: 'inherit',
  });
}

/** Packs all packages and publishes, in order, those whose version is not on npm yet. */
export function publishPackages({ root, destination, dryRun = false, run = runCommand }) {
  const version = readReleaseVersion(root);
  const packed = PACKAGE_DIRECTORIES.map((directory) =>
    pack({ root, directory, version, destination, run }),
  );
  // Every lookup runs before the first publish, so an npm outage publishes nothing.
  const missing = packed.filter(({ name }) => !isPublished(name, version, run));
  for (const entry of missing) {
    console.log(`${dryRun ? 'Would publish' : 'Publishing'} ${entry.name}@${version}`);
    if (!dryRun) {
      publish(entry, run);
    }
  }
  if (missing.length === 0) {
    console.log(`All packages are already on npm at ${version}.`);
  }
}

function main() {
  const destination = mkdtempSync(path.join(tmpdir(), 'platform-publish-'));
  console.log(`Packing into ${destination}`);
  publishPackages({ root: REPO_ROOT, destination, dryRun: process.argv.includes('--dry-run') });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
