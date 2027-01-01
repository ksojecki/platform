import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Browser,
  ChromeReleaseChannel,
  detectBrowserPlatform,
  getInstalledBrowsers,
  install,
  resolveBuildId,
} from '@puppeteer/browsers';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
const require = createRequire(import.meta.url);

function compareBuildIds(left, right) {
  const leftParts = left.split('.').map(Number);
  const rightParts = right.split('.').map(Number);
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return 0;
}

export async function resolveCachedChromeForTesting(
  cacheDir = process.env.PUPPETEER_CACHE_DIR ?? 'tmp/puppeteer',
) {
  const platform = detectBrowserPlatform();
  if (platform === undefined) {
    throw new Error('Unable to detect a supported platform for Chrome for Testing.');
  }

  const absoluteCacheDir = resolve(workspaceRoot, cacheDir);
  const installedBrowsers = await getInstalledBrowsers({ cacheDir: absoluteCacheDir });
  const candidates = installedBrowsers
    .filter((browser) => browser.browser === Browser.CHROME && browser.platform === platform)
    .toSorted((left, right) => compareBuildIds(right.buildId, left.buildId));

  const cachedBrowser = candidates.find((browser) => existsSync(browser.executablePath));
  if (cachedBrowser !== undefined) {
    return cachedBrowser.executablePath;
  }

  const buildId = await resolveBuildId(Browser.CHROME, platform, ChromeReleaseChannel.STABLE);
  const installedBrowser = await install({
    browser: Browser.CHROME,
    buildId,
    cacheDir: absoluteCacheDir,
    platform,
  });
  return installedBrowser.executablePath;
}

function inheritedSafeEnvironment() {
  const env = {};
  for (const key of [
    'HOME',
    'PATH',
    'TMPDIR',
    'TMP',
    'TEMP',
    'LANG',
    'LC_ALL',
    'SYSTEMROOT',
    'CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS',
  ]) {
    const value = process.env[key];
    if (value !== undefined) {
      env[key] = value;
    }
  }
  env.CHROME_DEVTOOLS_MCP_NO_CONFIG_DISCOVERY = '1';
  env.CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS = '1';
  return env;
}

export async function startHeadlessChromeDevtools() {
  const packagePath = require.resolve('chrome-devtools-mcp/package.json');
  const { bin } = require(packagePath);
  const serverPath = require.resolve(resolve(dirname(packagePath), bin['chrome-devtools-mcp']));
  const executablePath = await resolveCachedChromeForTesting();
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      serverPath,
      '--headless',
      '--isolated',
      '--workspace',
      workspaceRoot,
      '--no-usage-statistics',
      '--no-performance-crux',
      '--acceptInsecureCerts',
      '--viewport',
      '1280x800',
      '--executablePath',
      executablePath,
    ],
    cwd: workspaceRoot,
    env: inheritedSafeEnvironment(),
  });
  const client = new Client({ name: 'platform-headless-browser-check', version: '1.0.0' });

  try {
    await client.connect(transport);
  } catch (error) {
    try {
      await client.close();
    } catch {
      // Preserve the connection error after asking the transport to stop.
    }
    throw error;
  }

  return {
    client,
    close: () => client.close(),
  };
}

/**
 * Used by the headless-browser-check skill, which knip does not read.
 * @public
 */
export async function listHeadlessChromeDevtoolsTools(
  client,
  names = ['navigate_page', 'take_screenshot', 'list_console_messages', 'list_network_requests'],
) {
  const { tools } = await client.listTools();
  const selected = new Set(names);
  return tools
    .filter((tool) => selected.has(tool.name))
    .map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
}
