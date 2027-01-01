#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPublished, PACKAGE_NAMES, readReleaseVersion, runCommand } from './npm-packages.mjs';

const VERSION_FILE = 'packages/shared/package.json';
// Paths that do not change what gets published.
const NOT_BUILD_INPUTS = ['.github', '.changeset', 'openspec'];

function versionAt(run, commit) {
  try {
    return JSON.parse(run('git', ['show', `${commit}:${VERSION_FILE}`])).version;
  } catch {
    // The commit or the file does not exist there.
    return undefined;
  }
}

// The first-parent commit that set the version: later edits to the manifest must not hide it.
function findVersionCommit(run, version) {
  const commits = run('git', ['rev-list', '--first-parent', 'HEAD', '--', VERSION_FILE]);

  return commits
    .split('\n')
    .filter(Boolean)
    .find((commit) => versionAt(run, `${commit}^`) !== version);
}

// Matched by merge_commit_sha: commits/{sha}/pulls returns nothing for the bot-opened PR.
function findVersionPullRequest(run, { repository, owner }, commit) {
  const query = `state=closed&head=${owner}:changeset-release/main&per_page=100`;
  const pulls = JSON.parse(run('gh', ['api', `repos/${repository}/pulls?${query}`]));

  return pulls.find((pull) => pull.merge_commit_sha === commit)?.number;
}

// publish-npm builds the pushed commit and provenance names it, so a later push may finish a
// missed release only while it would build the same source.
function assertSameBuildInputs(run, { version, versioned, sha }) {
  const excludes = NOT_BUILD_INPUTS.map((entry) => `:(exclude)${entry}`);
  const changed = run('git', ['diff', '--name-only', versioned, sha, '--', '.', ...excludes]);
  if (changed.trim() !== '') {
    throw new Error(
      `${version} is not fully on npm, and build inputs changed since ${versioned}:\n${changed}` +
        'Publish it by hand from that commit.',
    );
  }
}

/** Decides whether the pushed commit has a version to release. */
export function decideRelease({ version, sha, repository, owner, run = runCommand }) {
  const versioned = findVersionCommit(run, version);
  const pull = versioned && findVersionPullRequest(run, { repository, owner }, versioned);
  if (!pull) {
    console.log(`Version ${version} was not set by a Version packages PR; nothing to release.`);

    return { release: false, version };
  }
  if (version.includes('-')) {
    throw new Error(`${version} is a prerelease; only stable versions are released.`);
  }
  console.log(`Version ${version} comes from Version packages PR #${pull} (${versioned}).`);
  const onNpm = PACKAGE_NAMES.map((name) => isPublished(name, version, run)).every(Boolean);
  if (!onNpm) {
    assertSameBuildInputs(run, { version, versioned, sha });
  }

  return { release: true, version, sha: versioned, 'on-npm': onNpm };
}

function main() {
  const { GITHUB_SHA, GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER, GITHUB_OUTPUT } = process.env;
  const outputs = decideRelease({
    version: readReleaseVersion(process.cwd()),
    sha: GITHUB_SHA,
    repository: GITHUB_REPOSITORY,
    owner: GITHUB_REPOSITORY_OWNER,
  });
  const lines = Object.entries(outputs).map(([key, value]) => `${key}=${String(value)}\n`);
  appendFileSync(GITHUB_OUTPUT, lines.join(''));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
