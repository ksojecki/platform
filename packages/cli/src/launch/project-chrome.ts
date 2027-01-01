import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  Browser,
  ChromeReleaseChannel,
  computeExecutablePath,
  computeSystemExecutablePath,
  detectBrowserPlatform,
  install,
  resolveBuildId,
} from '@puppeteer/browsers';

export async function resolveChromeExecutablePath() {
  if (
    process.env.CHROME_FOR_TESTING_BIN !== undefined &&
    process.env.CHROME_FOR_TESTING_BIN.length > 0
  ) {
    return process.env.CHROME_FOR_TESTING_BIN;
  }

  try {
    return computeSystemExecutablePath({
      browser: Browser.CHROME,
      channel: ChromeReleaseChannel.STABLE,
    });
  } catch {
    // Fall back to Chrome for Testing when no system Chrome is available.
  }

  return resolveChromeForTestingPath();
}

async function resolveChromeForTestingPath(): Promise<string> {
  const platform = detectBrowserPlatform();

  if (platform === undefined) {
    throw new Error('Unable to detect a supported platform for Chrome for Testing.');
  }

  const cacheDir = resolve(process.cwd(), process.env.PUPPETEER_CACHE_DIR ?? 'tmp/puppeteer');
  const buildId = await resolveBuildId(Browser.CHROME, platform, ChromeReleaseChannel.STABLE);
  const cachedExecutablePath = computeExecutablePath({
    browser: Browser.CHROME,
    buildId,
    cacheDir,
    platform,
  });

  if (existsSync(cachedExecutablePath)) {
    return cachedExecutablePath;
  }

  const installedBrowser = await install({
    browser: Browser.CHROME,
    buildId,
    cacheDir,
    platform,
  });

  return installedBrowser.executablePath;
}
