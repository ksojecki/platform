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
