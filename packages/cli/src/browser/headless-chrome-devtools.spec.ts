import type { Client } from '@modelcontextprotocol/client';
import type * as PuppeteerBrowsers from '@puppeteer/browsers';
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('@puppeteer/browsers', async (importOriginal) => {
  const browsers = await importOriginal<typeof PuppeteerBrowsers>();
  return {
    ...browsers,
    getInstalledBrowsers: async () => [
      {
        browser: browsers.Browser.CHROME,
        platform: browsers.detectBrowserPlatform(),
        buildId: '1',
        executablePath: process.execPath,
      },
    ],
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

test('starts the installed Chrome DevTools MCP server and lists screenshot tools', async () => {
  const { startHeadlessChromeDevtools } = await vi.importActual<{
    startHeadlessChromeDevtools: () => Promise<{ client: Client; close: () => Promise<void> }>;
  }>('./headless-chrome-devtools.mjs');

  vi.stubEnv('CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS', '1');
  const session = await startHeadlessChromeDevtools();
  try {
    const { tools } = await session.client.listTools();
    expect(tools.map((tool) => tool.name)).toContain('take_screenshot');
  } finally {
    await session.close();
  }
});

test('adds the default viewport only when the caller did not pass one', async () => {
  const { headlessChromeDevtoolsCommand } = await vi.importActual<{
    headlessChromeDevtoolsCommand: (extraArgs: string[]) => Promise<{ args: string[] }>;
  }>('./headless-chrome-devtools.mjs');

  const defaults = await headlessChromeDevtoolsCommand([]);
  expect(defaults.args).toContain('1280x800');

  const passed = await Promise.all([
    headlessChromeDevtoolsCommand(['--viewport=1920x1080']),
    headlessChromeDevtoolsCommand(['--viewport', '1920x1080']),
  ]);
  for (const { args } of passed) {
    expect(args).not.toContain('1280x800');
    expect(
      args.filter((arg) => arg === '--viewport' || arg.startsWith('--viewport=')),
    ).toHaveLength(1);
  }
});
