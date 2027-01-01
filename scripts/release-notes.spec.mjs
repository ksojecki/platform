import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { combineReleaseNotes } from './release-notes.mjs';

describe('combineReleaseNotes', () => {
  it('merges the sections of one version without repeating identical entries', () => {
    const shared =
      '# shared\n\n## 0.2.0\n\n### Minor Changes\n\n- abc: One\n\n## 0.1.0\n\n### Minor Changes\n\n- old\n';
    const cli =
      '# cli\n\n## 0.2.0\n\n### Minor Changes\n\n- abc: One\n- def: Two\n  more\n\n### Patch Changes\n\n- fix\n';

    assert.equal(
      combineReleaseNotes([shared, cli], '0.2.0'),
      '### Minor Changes\n\n- abc: One\n- def: Two\n  more\n\n### Patch Changes\n\n- fix\n',
    );
  });
});
