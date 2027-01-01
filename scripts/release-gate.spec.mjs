import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { runCommand } from './npm-packages.mjs';
import { decideRelease } from './release-gate.mjs';

const git = (root, ...args) => runCommand('git', args, { cwd: root }).trim();

function commit(root, file, content) {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
  git(root, 'add', '-A');
  const identity = ['-c', 'user.name=test', '-c', 'user.email=test@test.invalid'];
  git(root, ...identity, 'commit', '-qm', file);

  return git(root, 'rev-parse', 'HEAD');
}

const npmFailure = (code) => () => {
  throw Object.assign(new Error('npm failed'), { stderr: `npm error code ${code}` });
};

// Real git in a temporary repository; gh and npm are faked.
function decide(root, { version, merged, npm = () => `${version}\n` }) {
  const pulls = merged ? [{ number: 7, merge_commit_sha: merged }] : [];
  const fakes = { gh: () => JSON.stringify(pulls), npm };
  const run = (command, args) =>
    fakes[command] ? fakes[command]() : runCommand(command, args, { cwd: root });

  return decideRelease({ version, sha: git(root, 'rev-parse', 'HEAD'), run });
}

describe('decideRelease', () => {
  let root;

  const setVersion = (version) =>
    commit(root, 'packages/shared/package.json', JSON.stringify({ version }));

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'release-gate-'));
    git(root, 'init', '-q');
    setVersion('0.1.0');
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('does not release a hand-edited version', () => {
    setVersion('0.2.0');

    assert.equal(decide(root, { version: '0.2.0' }).release, false);
  });

  it('releases a version set by a merged Version packages PR', () => {
    const merged = setVersion('0.2.0');
    commit(
      root,
      'packages/shared/package.json',
      JSON.stringify({ version: '0.2.0', private: false }),
    );
    const result = decide(root, { version: '0.2.0', merged });

    assert.equal(result.release, true);
    assert.equal(result.sha, merged);
  });

  it('refuses a prerelease', () => {
    const merged = setVersion('0.2.0-next.0');

    assert.throws(() => decide(root, { version: '0.2.0-next.0', merged }), /prerelease/);
  });

  it('reports a version that is fully on npm, even after source changes', () => {
    const merged = setVersion('0.2.0');
    commit(root, 'packages/shared/src/index.ts', 'export {};');

    assert.deepEqual(decide(root, { version: '0.2.0', merged }), {
      release: true,
      version: '0.2.0',
      sha: merged,
      'on-npm': true,
    });
  });

  it('finishes a missed release when only workflows and changesets changed', () => {
    const merged = setVersion('0.2.0');
    commit(root, '.github/workflows/release.yml', 'name: x');
    commit(root, '.changeset/fix.md', '---\n---');

    assert.equal(
      decide(root, { version: '0.2.0', merged, npm: npmFailure('E404') })['on-npm'],
      false,
    );
  });

  it('refuses a missed release after build inputs changed', () => {
    const merged = setVersion('0.2.0');
    commit(root, 'packages/shared/src/index.ts', 'export {};');

    assert.throws(
      () => decide(root, { version: '0.2.0', merged, npm: npmFailure('E404') }),
      /build inputs/,
    );
  });

  it('fails when the npm lookup fails for another reason than E404', () => {
    const merged = setVersion('0.2.0');
    assert.throws(
      () => decide(root, { version: '0.2.0', merged, npm: npmFailure('E500') }),
      /npm failed/,
    );
  });
});
