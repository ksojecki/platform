import { describe, expect, it } from 'vitest';
import { parseChangelog } from './changelogParser';

describe('parseChangelog', () => {
  it('splits on semver headings and keeps file order (newest first)', () => {
    const markdown = [
      '# demo-server',
      '',
      '## 0.6.0',
      '',
      '### Minor Changes',
      '',
      '- Show the running version.',
      '',
      '## 0.5.1',
      '',
      '### Patch Changes',
      '',
      '- Fix totals.',
      '',
    ].join('\n');

    expect(parseChangelog(markdown)).toEqual([
      { version: '0.6.0', body: '### Minor Changes\n\n- Show the running version.' },
      { version: '0.5.1', body: '### Patch Changes\n\n- Fix totals.' },
    ]);
  });

  it('drops entries without a body and accepts CRLF line endings', () => {
    const markdown = '## 1.0.0\r\n\r\n## 0.9.0\r\n\r\n- Shipped.\r\n';

    expect(parseChangelog(markdown)).toEqual([{ version: '0.9.0', body: '- Shipped.' }]);
  });

  it('ignores headings that are not semver versions', () => {
    const markdown = '## Unreleased\n\n- Not yet.\n\n## 0.1.0\n\n- First.\n';

    expect(parseChangelog(markdown)).toEqual([{ version: '0.1.0', body: '- First.' }]);
  });

  it('returns an empty list for an empty file', () => {
    expect(parseChangelog('')).toEqual([]);
  });
});
