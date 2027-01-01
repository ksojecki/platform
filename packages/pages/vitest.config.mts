import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { conditions: ['@ksojecki/platform-source'] },
  ssr: { resolve: { conditions: ['@ksojecki/platform-source'] } },
  test: {
    globals: true,
    fsModuleCachePath: fileURLToPath(new URL('./node_modules/.vitest-cache', import.meta.url)),
    // UI specs opt into jsdom per file with `// @vitest-environment jsdom`.
    environment: 'node',
    passWithNoTests: true,
    testTimeout: 15_000,
    pool: process.env.VITEST_SUITE === 'integration' ? 'threads' : undefined,
    reporters: [
      'default',
      ...(process.env.CI ? ['github-actions'] : []),
      ['junit', { outputFile: './test-output/vitest/junit.xml' }],
    ],
    include:
      process.env.VITEST_SUITE === 'integration'
        ? ['**/*.integration.spec.{ts,tsx}']
        : ['src/**/*.{spec,test}.{ts,tsx}'],
    exclude:
      process.env.VITEST_SUITE === 'integration'
        ? configDefaults.exclude
        : [...configDefaults.exclude, '**/*.integration.spec.{ts,tsx}'],
  },
});
