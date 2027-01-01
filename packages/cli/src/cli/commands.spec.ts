import { assert, test } from 'vitest';
import { parseArgs } from 'citty';
import { launchArgs, validateLaunchOptions } from '../launch/arguments.ts';

test('launch-project parses Citty options and validates domain values', () => {
  const args = parseArgs(
    [
      'sample',
      '--default-api-port',
      '3456',
      '--default-frontend-base-url',
      'https://localhost:3456',
      '--default-chrome-debug-port',
      '9555',
      '--no-browser',
    ],
    launchArgs,
  );
  assert.deepEqual(validateLaunchOptions(args, ['sample', '--no-browser']), {
    projectId: 'sample',
    defaultApiPort: 3456,
    defaultChromeDebugPort: 9555,
    defaultFrontendBaseUrl: 'https://localhost:3456',
    noBrowser: true,
  });

  for (const [rawArgs, pattern] of [
    [['sample', '--unknown'], /Unknown argument: --unknown/],
    [['sample', '--project-id=other'], /Unknown argument: --project-id/],
    [['sample', 'extra'], /Unexpected positional argument/],
    [['../outside'], /Invalid project name/],
    [['sample', '--default-api-port', '70000'], /1 to 65535/],
    [['sample', '--default-chrome-debug-port', '9x22'], /integer from 1 to 65535/],
    [['sample', '--default-frontend-base-url', 'http://localhost'], /valid HTTPS URL/],
  ] as const) {
    assert.throws(
      () => validateLaunchOptions(parseArgs([...rawArgs], launchArgs), [...rawArgs]),
      pattern,
    );
  }
});
