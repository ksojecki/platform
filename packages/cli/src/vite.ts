/// <reference types="vitest" />
import { builtinModules } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { getProjectApiPort, getProjectWebPort, loadProjectEnv } from '@ksojecki/platform-shared';
import { loadEnv, type Plugin, type UserConfig } from 'vite';
import { configDefaults, type TestUserConfig, type ViteUserConfig } from 'vitest/config';
import { findWorkspaceRoot } from '../bin/workspace.ts';

const sourceConditions = ['@ksojecki/platform-source'];
const nodeBuiltins = new Set([
  ...builtinModules,
  ...builtinModules.map((moduleName) => `node:${moduleName}`),
]);

function isExternalImport(id: string) {
  if (id.startsWith('.') || id.startsWith('/') || id.startsWith('\0')) {
    return false;
  }

  if (id === '@ksojecki/platform-server-platform') {
    return true;
  }

  if (id.startsWith('@ksojecki/')) {
    return false;
  }

  return !nodeBuiltins.has(id);
}

export function apiViteConfig(
  appRoot: string,
  projectRoot: string,
  projectId: string,
  mode: string,
): UserConfig {
  const workspaceRoot = findWorkspaceRoot(appRoot);
  const cacheNamespace = projectRoot === '.' ? projectId : projectRoot;

  return {
    root: appRoot,
    plugins: [
      {
        name: 'platform-server-telemetry-bootstrap',
        renderChunk(code, chunk) {
          if (!chunk.isEntry || chunk.name !== 'main') {
            return null;
          }
          return `require('@ksojecki/platform-server-platform/telemetry').initializeServerTelemetry(${JSON.stringify(projectId)});\n${code}`;
        },
      },
    ],
    cacheDir: resolve(workspaceRoot, `node_modules/.vite/${cacheNamespace}/server`),
    resolve: {
      conditions: sourceConditions,
    },
    ssr: { resolve: { conditions: sourceConditions } },
    build: {
      ssr: true,
      outDir: 'dist',
      emptyOutDir: true,
      reportCompressedSize: false,
      sourcemap: mode !== 'production',
      commonjsOptions: { transformMixedEsModules: true },
      rolldownOptions: {
        external: isExternalImport,
        output: {
          entryFileNames: (chunk) => (chunk.name === 'main' ? 'main.js' : 'database.js'),
          format: 'cjs',
          exports: 'auto',
        },
        input: { main: 'src/main.ts', database: 'src/database-cli.ts' },
      },
    },
  };
}

/**
 * Vitest config for a Node package. Unit runs collect spec and test files under `src` and skip
 * integration specs; `VITEST_SUITE=integration` collects only the integration specs.
 * Workspace packages resolve to source through the `@ksojecki/platform-source` condition.
 */
export function vitestNodeConfig(configUrl: string): ViteUserConfig {
  const integration = process.env.VITEST_SUITE === 'integration';
  return {
    resolve: { conditions: sourceConditions },
    ssr: { resolve: { conditions: sourceConditions } },
    test: {
      globals: true,
      fsModuleCachePath: fileURLToPath(new URL('./node_modules/.vitest-cache', configUrl)),
      environment: 'node',
      pool: integration ? 'threads' : undefined,
      reporters: [
        'default',
        ...(process.env.CI ? ['github-actions'] : []),
        ['junit', { outputFile: './test-output/vitest/junit.xml' }],
      ],
      include: integration ? ['**/*.integration.spec.ts'] : ['src/**/*.{spec,test}.ts'],
      exclude: integration
        ? configDefaults.exclude
        : [...configDefaults.exclude, '**/*.integration.spec.ts'],
      passWithNoTests: true,
      testTimeout: 15_000,
    },
  };
}

// Injects the per-app Dynatrace RUM tag (one Dynatrace frontend per app) when its URL is configured.
export function dynatraceJsAgentPlugin(src: string | undefined): Plugin {
  return {
    name: 'dynatrace-jsagent',
    transformIndexHtml() {
      if (!src) {
        return [];
      }
      const url = new URL(src);
      if (url.protocol !== 'https:' || url.hostname !== 'js-cdn.dynatracelabs.com') {
        throw new Error('VITE_DYNATRACE_JSAGENT_URL must use the Dynatrace HTTPS CDN');
      }
      return [
        {
          tag: 'script',
          attrs: { type: 'text/javascript', src, crossorigin: 'anonymous' },
          injectTo: 'head',
        },
      ];
    },
  };
}

type ViteAliases = NonNullable<NonNullable<UserConfig['resolve']>['alias']>;
type PlatformViteConfig = UserConfig & { test?: TestUserConfig };

export async function webViteConfig(options: {
  appRoot: string;
  projectId: string;
  projectRoot: string;
  command: 'build' | 'serve';
  aliases?: ViteAliases;
  plugins?: UserConfig['plugins'];
  test?: TestUserConfig;
}): Promise<PlatformViteConfig> {
  const { appRoot, command, projectId, projectRoot } = options;
  const workspaceRoot = findWorkspaceRoot(appRoot);
  const cacheNamespace = projectRoot === '.' ? projectId : projectRoot;

  loadProjectEnv(projectId, workspaceRoot);

  const nodeEnv = command === 'build' ? 'production' : (process.env.NODE_ENV ?? 'development');
  const apiPort = getProjectApiPort(projectId);
  const webPort = getProjectWebPort(projectId);

  return {
    root: appRoot,
    cacheDir: resolve(workspaceRoot, `node_modules/.vite/${cacheNamespace}/web`),
    server: {
      port: webPort,
      host: 'localhost',
      proxy: {
        '/api': {
          target: `https://localhost:${String(apiPort)}`,
          changeOrigin: true,
          secure: false,
        },
      },
    },
    preview: { port: webPort, host: 'localhost' },
    define: { 'process.env.NODE_ENV': JSON.stringify(nodeEnv) },
    plugins: [
      dynatraceJsAgentPlugin(
        loadEnv(nodeEnv, resolve(workspaceRoot, projectRoot), 'VITE_').VITE_DYNATRACE_JSAGENT_URL ??
          process.env.VITE_DYNATRACE_JSAGENT_URL,
      ),
      ...(options.plugins ?? []),
    ],
    // One copy of React and the router, also when `pnpm ui:link` points purpose-ui at a checkout
    // that has its own node_modules.
    resolve: {
      alias: options.aliases,
      conditions: sourceConditions,
      dedupe: ['react', 'react-dom', 'react-router'],
    },
    ssr: { resolve: { conditions: sourceConditions } },
    build: {
      outDir: 'dist/client',
      emptyOutDir: true,
      reportCompressedSize: true,
      commonjsOptions: { transformMixedEsModules: true },
    },
    // A per-package cache keeps parallel vitest processes from racing on the shared root cache.
    test: { fsModuleCachePath: resolve(appRoot, 'node_modules/.vitest-cache'), ...options.test },
  };
}
