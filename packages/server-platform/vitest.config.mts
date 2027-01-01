import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';
import type { InlineConfig } from 'vitest/node';

type Reporters = NonNullable<InlineConfig['reporters']>;

const CI_REPORTERS: Reporters = [
  'minimal',
  'github-actions',
  ['junit', { outputFile: './test-output/vitest/junit.xml' }],
];

const DEV_REPORTERS: Reporters = ['default'];

const exclude =
  process.env.VITEST_SUITE === 'integration'
    ? configDefaults.exclude
    : [...configDefaults.exclude, '**/*.integration.spec.ts'];

const include =
  process.env.VITEST_SUITE === 'integration'
    ? ['**/*.integration.spec.ts']
    : ['src/**/*.{spec,test}.ts'];

const reporters: Reporters = process.env.CI ? CI_REPORTERS : DEV_REPORTERS;

export default defineConfig({
  resolve: { conditions: ['@ksojecki/platform-source'] },
  ssr: { resolve: { conditions: ['@ksojecki/platform-source'] } },
  test: {
    globals: true,
    fsModuleCachePath: fileURLToPath(new URL('./node_modules/.vitest-cache', import.meta.url)),
    environment: 'node',
    pool: process.env.VITEST_SUITE === 'integration' ? 'threads' : undefined,
    testTimeout: 15_000,
    reporters,
    include,
    exclude: ['*/**/tmp', ...exclude],
  },
});
