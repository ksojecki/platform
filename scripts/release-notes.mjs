#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGE_DIRECTORIES, readReleaseVersion } from './npm-packages.mjs';

function versionSection(changelog, version) {
  const [, ...rest] = `\n${changelog}`.split(`\n## ${version}\n`);

  return rest.join('').split('\n## ')[0];
}

/** Merges the version's section of each changelog, keeping identical entries once. */
export function combineReleaseNotes(changelogs, version) {
  const groups = new Map();
  for (const changelog of changelogs) {
    for (const group of versionSection(changelog, version).split(/^(?=### )/m)) {
      const [heading, ...entries] = group.trim().split(/\n+(?=- )/);
      if (entries.length > 0) {
        groups.set(heading, new Set([...(groups.get(heading) ?? []), ...entries]));
      }
    }
  }

  return [...groups]
    .map(([heading, entries]) => `${heading}\n\n${[...entries].join('\n')}\n`)
    .join('\n');
}

function main() {
  const root = process.cwd();
  const changelogs = PACKAGE_DIRECTORIES.map((directory) =>
    path.join(root, 'packages', directory, 'CHANGELOG.md'),
  )
    .filter((file) => existsSync(file))
    .map((file) => readFileSync(file, 'utf8'));
  process.stdout.write(combineReleaseNotes(changelogs, readReleaseVersion(root)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
