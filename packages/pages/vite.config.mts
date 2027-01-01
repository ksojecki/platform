import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    lib: {
      entry: {
        'shared/index': 'src/shared/index.ts',
        'server/index': 'src/server/index.ts',
        'ui/index': 'src/ui/index.ts',
      },
      formats: ['es'],
    },
    rolldownOptions: { external: (id) => !/^[./\0]/.test(id) },
  },
});
