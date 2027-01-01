import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findVagueNames, vagueSegment } from './check-module-names.mjs';

describe('vagueSegment', () => {
  it('flags files whose name is or ends in a vague word, in any case', () => {
    assert.equal(vagueSegment('packages/demo/web/src/utils.ts'), 'utils.ts');
    assert.equal(
      vagueSegment('packages/demo/server/src/ledger-import-utils.ts'),
      'ledger-import-utils.ts',
    );
    assert.equal(vagueSegment('packages/demo/web/src/importHelpers.tsx'), 'importHelpers.tsx');
    assert.equal(
      vagueSegment('packages/shared/src/seedData-misc.spec.ts'),
      'seedData-misc.spec.ts',
    );
    assert.equal(vagueSegment('packages/shared/src/Common.ts'), 'Common.ts');
  });

  it('flags folders with a vague name', () => {
    assert.equal(vagueSegment('packages/shared/src/helpers/format.ts'), 'helpers');
    assert.equal(vagueSegment('packages/demo/web/src/common/Button.tsx'), 'common');
  });

  it('allows test support files and names that only contain a vague word', () => {
    for (const file of [
      'packages/demo/web/src/routes.test-utils.tsx',
      'packages/demo/web/src/categoriesPage.spec.helpers.tsx',
      'packages/demo/server/src/routes/test-helpers.ts',
      'packages/demo/server/src/ledger-postgres-test-helpers.test-utils.ts',
      'packages/shared/src/utilsRegistry.ts',
      'packages/pages/src/server/postgres-test-helper.test-utils.ts',
    ]) {
      assert.equal(vagueSegment(file), undefined, file);
    }
  });
});

describe('findVagueNames', () => {
  it('checks only workspace source roots', () => {
    assert.deepEqual(findVagueNames(['docs/helpers.md', 'packages/demo/src/misc.ts']), [
      { file: 'packages/demo/src/misc.ts', segment: 'misc.ts' },
    ]);
  });
});
