import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { PACKAGE_DIRECTORIES, PACKAGE_NAMES } from './npm-packages.mjs';
import { publishPackages } from './publish-packages.mjs';

const fail = (code) => {
  throw Object.assign(new Error(code), { stderr: `npm error code ${code}` });
};

describe('publishPackages', () => {
  let root;

  before(() => {
    root = mkdtempSync(path.join(tmpdir(), 'publish-packages-'));
    for (const directory of PACKAGE_DIRECTORIES) {
      mkdirSync(path.join(root, 'packages', directory), { recursive: true });
      writeFileSync(
        path.join(root, 'packages', directory, 'package.json'),
        JSON.stringify({ name: `@ksojecki/platform-${directory}`, version: '0.2.0' }),
      );
    }
  });

  after(() => rmSync(root, { recursive: true, force: true }));

  // Returns the tarball names passed to `npm publish`.
  function publish(lookup, options = {}) {
    const published = [];
    const run = (command, [action, target]) => {
      if (command === 'npm' && action === 'view') {
        return lookup(target.slice(0, target.lastIndexOf('@')));
      }
      if (command === 'npm') {
        published.push(path.basename(target));
      }

      return '';
    };
    publishPackages({ root, destination: root, run, ...options });

    return published;
  }

  it('publishes nothing when every version is on npm', () => {
    assert.deepEqual(
      publish(() => '0.2.0\n'),
      [],
    );
  });

  it('publishes only the missing packages, in order', () => {
    const existing = new Set(PACKAGE_NAMES.slice(0, 2));

    assert.deepEqual(
      publish((name) => (existing.has(name) ? '0.2.0\n' : fail('E404'))),
      [
        'ksojecki-platform-web-platform-0.2.0.tgz',
        'ksojecki-platform-pages-0.2.0.tgz',
        'ksojecki-platform-cli-0.2.0.tgz',
      ],
    );
  });

  it('fails on a lookup error other than E404', () => {
    assert.throws(() => publish(() => fail('ENOTFOUND')), /ENOTFOUND/);
  });

  it('publishes nothing in a dry run', () => {
    assert.deepEqual(
      publish(() => fail('E404'), { dryRun: true }),
      [],
    );
  });
});
