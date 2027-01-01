import { joinPathFragments, type GeneratorTree } from './tree.ts';
import {
  PURPOSE_UI_VERSION,
  resolvePlatformDependency,
  type NormalizedOptions,
  writeFile,
  writeJson,
} from './shared.ts';
import {
  createAccountPage,
  createAppLayout,
  createHomePage,
  createRoutes,
  createRoutesSpec,
  createWebProjectConfig,
} from './web-app-files.ts';
import {
  createEntryClient,
  createEntryServer,
  createI18nSetup,
  createWebViteConfig,
} from './web-runtime.ts';
import { createStylesCss, createWebIndexHtml } from './web-shell.ts';

export function writeWebApp(tree: GeneratorTree, options: NormalizedOptions): void {
  const webRoot = options.standalone ? 'web' : joinPathFragments(options.projectRoot, 'web');
  writeWebPackageFiles(tree, webRoot, options);
  writeWebTsConfigs(tree, webRoot, options);
  writeWebSourceFiles(tree, webRoot, options);
  writeWebTestFiles(tree, webRoot, options);
}

function writeWebPackageFiles(
  tree: GeneratorTree,
  webRoot: string,
  options: NormalizedOptions,
): void {
  const clientOutDir = 'dist/client';
  writeJson(tree, joinPathFragments(webRoot, 'package.json'), {
    name: options.webPackageName,
    version: '0.0.1',
    private: true,
    scripts: {
      build: `vite build --outDir ${clientOutDir}`,
      'build-server': 'vite build --ssr src/entry-server.tsx --outDir dist/server',
      typecheck:
        'tsc --noEmit -p tsconfig.app.json && tsc --noEmit -p tsconfig.spec.json && tsc --noEmit -p tsconfig.node.json',
      test: 'vitest run --config vite.config.mts',
      'test:integration': 'VITEST_SUITE=integration vitest run --config vite.config.mts',
      dev: 'vite',
    },
    dependencies: {
      '@ksojecki/purpose-ui': options.standalone ? PURPOSE_UI_VERSION : 'catalog:',
      '@ksojecki/platform-web-platform': resolvePlatformDependency(
        '@ksojecki/platform-web-platform',
        options,
      ),
      react: '19.3.1',
      'react-dom': '19.3.1',
      '@tanstack/react-query': '5.108.11',
      i18next: '^27.2.10',
      'react-i18next': '^18.0.3',
      'react-router': '^8.5.5',
    },
    devDependencies: {
      '@ksojecki/platform-cli': resolvePlatformDependency('@ksojecki/platform-cli', options),
      '@types/node': '26.6.11',
      '@types/react': '19.3.0',
      '@types/react-dom': '19.3.0',
      '@tailwindcss/vite': '4.3.3',
      '@testing-library/jest-dom': '7.0.1',
      '@testing-library/react': '16.3.2',
      '@vitejs/plugin-react': '6.0.3',
      ...(options.standalone
        ? {
            daisyui: '5.8.3',
            jsdom: '31.0.1',
            typescript: '^7.0.2',
          }
        : {}),
      tailwindcss: '4.3.3',
      vite: '8.4.4',
      vitest: '5.1.2',
    },
  });

  writeFile(tree, joinPathFragments(webRoot, 'index.html'), createWebIndexHtml(options));
}

function writeWebTsConfigs(tree: GeneratorTree, webRoot: string, options: NormalizedOptions): void {
  writeJson(tree, joinPathFragments(webRoot, 'tsconfig.json'), {
    extends: './tsconfig.spec.json',
    include: ['src/**/*.js', 'src/**/*.jsx', 'src/**/*.ts', 'src/**/*.tsx', 'vite.config.mts'],
  });
  writeJson(tree, joinPathFragments(webRoot, 'tsconfig.app.json'), {
    extends: options.tsconfigBasePath,
    compilerOptions: {
      outDir: 'dist',
      jsx: 'react-jsx',
      lib: ['dom'],
      types: ['node', 'vite/client'],
      rootDir: 'src',
      module: 'esnext',
      moduleResolution: 'bundler',
    },
    exclude: [
      'src/**/*.spec.ts',
      'src/**/*.test.ts',
      'src/**/*.spec.tsx',
      'src/**/*.test.tsx',
      'src/**/*.spec.js',
      'src/**/*.test.js',
      'src/**/*.spec.jsx',
      'src/**/*.test.jsx',
    ],
    include: ['src/**/*.js', 'src/**/*.jsx', 'src/**/*.ts', 'src/**/*.tsx'],
  });

  writeJson(tree, joinPathFragments(webRoot, 'tsconfig.node.json'), {
    extends: options.tsconfigBasePath,
    compilerOptions: {
      module: 'esnext',
      moduleResolution: 'bundler',
      outDir: 'dist',
    },
    include: ['vite.config.mts'],
  });

  writeJson(tree, joinPathFragments(webRoot, 'tsconfig.spec.json'), {
    extends: options.tsconfigBasePath,
    compilerOptions: {
      jsx: 'react-jsx',
      lib: ['dom', 'es2022'],
      module: 'esnext',
      moduleResolution: 'bundler',
      types: ['node', 'vitest/globals', 'vite/client', '@testing-library/jest-dom'],
    },
    include: ['src/**/*.ts', 'src/**/*.tsx'],
  });
}

function writeWebSourceFiles(
  tree: GeneratorTree,
  webRoot: string,
  options: NormalizedOptions,
): void {
  writeFile(tree, joinPathFragments(webRoot, 'vite.config.mts'), createWebViteConfig(options));
  writeFile(
    tree,
    joinPathFragments(webRoot, 'src/main.tsx'),
    "import { startClient } from './entry-client';\nimport './styles.css';\n\nstartClient();\n",
  );
  writeFile(tree, joinPathFragments(webRoot, 'src/entry-client.tsx'), createEntryClient());
  writeFile(tree, joinPathFragments(webRoot, 'src/entry-server.tsx'), createEntryServer());
  writeFile(tree, joinPathFragments(webRoot, 'src/styles.css'), createStylesCss(options));
  writeFile(tree, joinPathFragments(webRoot, 'src/app/i18n/i18n.ts'), createI18nSetup(options));
  writeFile(tree, joinPathFragments(webRoot, 'src/app/projectConfig.ts'), createWebProjectConfig());
  writeFile(tree, joinPathFragments(webRoot, 'src/app/routes.tsx'), createRoutes());
  writeFile(tree, joinPathFragments(webRoot, 'src/app/HomePage.tsx'), createHomePage());
  writeFile(
    tree,
    joinPathFragments(webRoot, 'src/app/account/AccountPage.tsx'),
    createAccountPage(),
  );
  writeFile(tree, joinPathFragments(webRoot, 'src/app/layout/AppLayout.tsx'), createAppLayout());
}

function writeWebTestFiles(tree: GeneratorTree, webRoot: string, options: NormalizedOptions): void {
  writeFile(
    tree,
    joinPathFragments(webRoot, 'src/test-setup.ts'),
    `process.env.NODE_ENV = 'test';\n\nimport '@testing-library/jest-dom/vitest';\n\nawait import('@ksojecki/platform-web-platform/test-setup');\n`,
  );
  writeFile(tree, joinPathFragments(webRoot, 'src/app/routes.spec.tsx'), createRoutesSpec(options));
}
