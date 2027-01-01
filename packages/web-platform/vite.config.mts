import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    lib: {
      entry: {
        index: 'src/index.ts',
        server: 'src/server.tsx',
        'test-setup': 'src/test-setup.tsx',
      },
      formats: ['es'],
    },
    rolldownOptions: { external: (id) => !/^[./\0]/.test(id) },
  },
});
