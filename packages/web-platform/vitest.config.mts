import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    conditions: ['@ksojecki/platform-source'],
  },
  test: {
    globals: true,
    fsModuleCachePath: fileURLToPath(new URL('./node_modules/.vitest-cache', import.meta.url)),
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.tsx'],
    reporters: [
      'default',
      ...(process.env.CI ? ['github-actions'] : []),
      ['junit', { outputFile: './test-output/vitest/junit.xml' }],
    ],
    include: ['src/**/*.{spec,test}.{ts,tsx}'],
  },
});
