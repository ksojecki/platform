import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import {
  getProjectApiPort,
  getProjectChromeDebugPort,
  getProjectFrontendBaseUrl,
  loadProjectEnv,
  resolveProjectLayout,
} from '@ksojecki/platform-shared';
import { launch } from 'puppeteer-core';
import type { LaunchOptions } from './arguments.ts';
import { resolveChromeExecutablePath } from './project-chrome.ts';
import {
  assertReady,
  childExitState,
  stopProcessTree,
  startChild,
  waitForServer,
  type ChildExitState,
  type ProcessHandle,
  type ReadyState,
} from './project-processes.ts';

const SERVER_START_TIMEOUT_MS = 120000;
const require = createRequire(import.meta.url);
type SignalState = { type: 'signal' | 'browser-closed' };
type ChromeState = { type: 'chrome'; executablePath: string } | SignalState | ChildExitState;
type BrowserState =
  | { type: 'browser'; browser: Awaited<ReturnType<typeof launch>> }
  | SignalState
  | ChildExitState;
type ExitState = SignalState | ChildExitState;

interface LaunchRuntime {
  children: Set<ProcessHandle>;
  browser: Awaited<ReturnType<typeof launch>> | undefined;
  shuttingDown: boolean;
  shutdownPromise: Promise<void> | undefined;
  receivedSignal: NodeJS.Signals | undefined;
  signalPromise: Promise<SignalState>;
  resolveSignal: (value: SignalState) => void;
  serverWaitController: AbortController;
  shutdown(signal?: NodeJS.Signals): Promise<void>;
  onSignal(signal: NodeJS.Signals): void;
}

interface LaunchContext {
  platformWorkspaceRoot: string;
  projectId: string;
  serverPackageName: string;
  options: LaunchOptions;
  runtime: LaunchRuntime;
  runtimeEnv: NodeJS.ProcessEnv;
  frontendBaseUrl: string;
  chromeDebugPort: number;
  chromeUserDataDir: string;
}

function createLaunchRuntime(): LaunchRuntime {
  let resolveSignal!: (value: SignalState) => void;
  const signalPromise = new Promise<SignalState>((resolvePromise) => {
    resolveSignal = resolvePromise;
  });
  const runtime: LaunchRuntime = {
    children: new Set<ProcessHandle>(),
    browser: undefined,
    shuttingDown: false,
    shutdownPromise: undefined,
    receivedSignal: undefined,
    signalPromise,
    resolveSignal,
    serverWaitController: new AbortController(),
    shutdown(signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
      if (runtime.shutdownPromise !== undefined) {
        return runtime.shutdownPromise;
      }
      runtime.shuttingDown = true;
      runtime.shutdownPromise = (async () => {
        await Promise.all([...runtime.children].map((handle) => stopProcessTree(handle, signal)));
        if (runtime.browser?.connected) {
          await runtime.browser.close();
        }
      })();
      return runtime.shutdownPromise;
    },
    onSignal(signal: NodeJS.Signals): void {
      runtime.receivedSignal = signal;
      runtime.resolveSignal({ type: 'signal' });
      void runtime.shutdown(signal);
    },
  };
  return runtime;
}

function resolveProjectWorkspaces(
  platformWorkspaceRoot: string,
  projectId: string,
): { serverPackageName: string; webPackageName: string } {
  const layout = resolveProjectLayout(projectId, platformWorkspaceRoot);
  const roots = { server: layout.serverRoot, web: layout.webRoot } as const;
  const names: Record<'server' | 'web', string> = { server: '', web: '' };

  for (const application of ['server', 'web'] as const) {
    const manifestPath = resolve(roots[application], 'package.json');
    if (!existsSync(manifestPath)) {
      throw new Error(`Project "${projectId}" has no ${application} workspace.`);
    }
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { name?: string };
    if (typeof manifest.name !== 'string' || manifest.name.trim() === '') {
      throw new Error(`Project "${projectId}" ${application} workspace is missing a package name.`);
    }
    names[application] = manifest.name;
  }

  return { serverPackageName: names.server, webPackageName: names.web };
}

export async function launchProject(platformWorkspaceRoot: string, options: LaunchOptions) {
  const projectId = options.projectId;
  process.chdir(platformWorkspaceRoot);
  loadProjectEnv(projectId, platformWorkspaceRoot);
  const { serverPackageName } = resolveProjectWorkspaces(platformWorkspaceRoot, projectId);

  const runtime = createLaunchRuntime();
  const context: LaunchContext = {
    platformWorkspaceRoot,
    projectId,
    serverPackageName,
    options,
    runtime,
    runtimeEnv: {
      ...process.env,
      NODE_ENV: 'development',
      OAUTH_REDIRECT_BASE_URL: getProjectFrontendBaseUrl(projectId, options.defaultFrontendBaseUrl),
      PORT: String(getProjectApiPort(projectId, options.defaultApiPort)),
    },
    frontendBaseUrl: getProjectFrontendBaseUrl(projectId, options.defaultFrontendBaseUrl),
    chromeDebugPort: getProjectChromeDebugPort(projectId, options.defaultChromeDebugPort),
    chromeUserDataDir: resolve(
      process.cwd(),
      process.env.CHROME_USER_DATA_DIR ?? `tmp/chrome/${projectId}`,
    ),
  };

  await runLaunchSession(context);
  if (runtime.receivedSignal !== undefined) {
    process.exitCode = 0;
  }
}

async function runLaunchSession(context: LaunchContext): Promise<void> {
  process.on('SIGINT', context.runtime.onSignal);
  process.on('SIGTERM', context.runtime.onSignal);
  try {
    await runDevelopmentSession(context);
  } catch (error) {
    if (context.runtime.receivedSignal === undefined) {
      throw error;
    }
  } finally {
    context.runtime.serverWaitController.abort();
    process.off('SIGINT', context.runtime.onSignal);
    process.off('SIGTERM', context.runtime.onSignal);
    await context.runtime.shutdown();
  }
}

async function runDevelopmentSession(context: LaunchContext): Promise<void> {
  const turboCli = require.resolve('turbo/bin/turbo');
  const turboProcess = startChild(
    process.execPath,
    [turboCli, 'watch', 'dev', `--filter=${context.serverPackageName}`],
    {
      cwd: context.platformWorkspaceRoot,
      env: context.runtimeEnv,
      stdio: 'inherit',
      detached: process.platform !== 'win32',
    },
    context.runtime.children,
  );
  if (!(await waitForServerReady(turboProcess, context))) {
    return;
  }
  if (context.options.noBrowser) {
    console.log(`[serve] ${context.projectId} ready at ${context.frontendBaseUrl}`);
  } else if (!(await runBrowserMode(turboProcess, context))) {
    return;
  }
  const exitState = await Promise.race<ExitState>([
    childExitState(turboProcess, 'Turbo development process'),
    context.runtime.signalPromise,
  ]);
  if (exitState.type === 'child-exit') {
    assertReady(exitState);
  }
}

async function waitForServerReady(
  turboProcess: ProcessHandle,
  context: LaunchContext,
): Promise<boolean> {
  const readyState = await Promise.race<ReadyState>([
    waitForServer(
      context.frontendBaseUrl,
      context.runtime.serverWaitController.signal,
      SERVER_START_TIMEOUT_MS,
    ).then(() => ({ type: 'ready' })),
    childExitState(turboProcess, 'Turbo development process'),
    context.runtime.signalPromise,
  ]);
  context.runtime.serverWaitController.abort();
  if (readyState.type === 'signal') {
    return false;
  }
  assertReady(readyState);
  return true;
}

async function runBrowserMode(
  turboProcess: ProcessHandle,
  context: LaunchContext,
): Promise<boolean> {
  mkdirSync(context.chromeUserDataDir, { recursive: true });
  const browser = await launchBrowserSession(turboProcess, context);
  if (browser === undefined) {
    return false;
  }
  const pages = await browser.pages();
  const page = pages[0] ?? (await browser.newPage());
  await page.goto(context.frontendBaseUrl, { waitUntil: 'domcontentloaded' });
  await page.bringToFront();
  console.log(
    `[launch] ${context.projectId} ready at ${context.frontendBaseUrl} with Chrome DevTools on 127.0.0.1:${String(context.chromeDebugPort)}`,
  );
  return true;
}

async function launchBrowserSession(
  turboProcess: ProcessHandle,
  context: LaunchContext,
): Promise<Awaited<ReturnType<typeof launch>> | undefined> {
  const chromeState = await Promise.race<ChromeState>([
    resolveChromeExecutablePath().then((executablePath) => ({ type: 'chrome', executablePath })),
    childExitState(turboProcess, 'Turbo development process'),
    context.runtime.signalPromise,
  ]);
  if (chromeState.type !== 'chrome') {
    if (chromeState.type === 'child-exit') {
      assertReady(chromeState);
    }
    return undefined;
  }
  const launchState = await Promise.race<BrowserState>([
    createBrowserLaunchPromise(chromeState.executablePath, context),
    childExitState(turboProcess, 'Turbo development process'),
    context.runtime.signalPromise,
  ]);
  if (launchState.type !== 'browser') {
    if (launchState.type === 'child-exit') {
      assertReady(launchState);
    }
    return undefined;
  }
  return launchState.browser;
}

function createBrowserLaunchPromise(
  executablePath: string,
  context: LaunchContext,
): Promise<BrowserState> {
  const browserLaunchOptions: Parameters<typeof launch>[0] & {
    ignoreHTTPSErrors: boolean;
  } = {
    browser: 'chrome',
    debuggingPort: context.chromeDebugPort,
    executablePath,
    headless: false,
    ignoreHTTPSErrors: true,
    args: [
      '--allow-insecure-localhost',
      '--no-default-browser-check',
      '--no-first-run',
      '--use-mock-keychain',
    ],
    userDataDir: context.chromeUserDataDir,
  };
  return launch(browserLaunchOptions).then(async (launchedBrowser) => {
    if (context.runtime.shuttingDown) {
      await launchedBrowser.close();
      return { type: 'browser-closed' };
    }
    context.runtime.browser = launchedBrowser;
    launchedBrowser.once('disconnected', () => {
      if (!context.runtime.shuttingDown) {
        void context.runtime.shutdown();
        context.runtime.resolveSignal({ type: 'browser-closed' });
      }
    });
    return { type: 'browser', browser: launchedBrowser };
  });
}
