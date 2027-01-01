import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyProjectRuntimeDefaults,
  getProjectApiPort,
  getProjectChromeDebugPort,
  getProjectFrontendBaseUrl,
  getProjectWebPort,
  loadProjectEnv,
} from './workspaceConfig';

const envKeys = [
  'CHROME_DEBUG_PORT',
  'OAUTH_REDIRECT_BASE_URL',
  'PORT',
  'TEST_PLATFORM_ENV',
  'WEB_PORT',
] as const;
const originalEnv = new Map(envKeys.map((key) => [key, process.env[key]]));
const tempDirs: string[] = [];

afterEach(() => {
  for (const [key, value] of originalEnv) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('project workspace config', () => {
  it('uses generic platform defaults for any project id', () => {
    clearOverrides();

    expect(getProjectApiPort('new-project')).toBe(3000);
    expect(getProjectWebPort('new-project')).toBe(4200);
    expect(getProjectChromeDebugPort('new-project')).toBe(9222);
    expect(getProjectFrontendBaseUrl('new-project')).toBe('https://localhost:3000');

    applyProjectRuntimeDefaults('new-project');
    expect(process.env.PORT).toBe('3000');
    expect(process.env.OAUTH_REDIRECT_BASE_URL).toBe('https://localhost:3000');
  });

  it('uses caller-supplied fallbacks when env overrides are absent', () => {
    clearOverrides();

    expect(getProjectApiPort('new-project', 3456)).toBe(3456);
    expect(getProjectWebPort('new-project', 4567)).toBe(4567);
    expect(getProjectChromeDebugPort('new-project', 9876)).toBe(9876);
    expect(getProjectFrontendBaseUrl('new-project', 'https://custom.test')).toBe(
      'https://custom.test',
    );
  });

  it('keeps environment overrides ahead of defaults and fallbacks', () => {
    process.env.CHROME_DEBUG_PORT = '9876';
    process.env.OAUTH_REDIRECT_BASE_URL = 'https://example.test';
    process.env.PORT = '3456';
    process.env.WEB_PORT = '4567';

    expect(getProjectApiPort('new-project', 3001)).toBe(3456);
    expect(getProjectWebPort('new-project', 4201)).toBe(4567);
    expect(getProjectChromeDebugPort('new-project', 9223)).toBe(9876);
    expect(getProjectFrontendBaseUrl('new-project', 'https://fallback.test')).toBe(
      'https://example.test',
    );
    applyProjectRuntimeDefaults('new-project');
    expect(process.env.PORT).toBe('3456');
    expect(process.env.OAUTH_REDIRECT_BASE_URL).toBe('https://example.test');
  });

  it('loads root .env and .env.local in standalone repositories', () => {
    clearOverrides();
    const dir = mkdtempSync(join(tmpdir(), 'platform-env-standalone-'));
    tempDirs.push(dir);
    mkdirSync(join(dir, 'server'), { recursive: true });
    writeFileSync(join(dir, '.env'), 'PORT=3555\nTEST_PLATFORM_ENV=base\n');
    writeFileSync(join(dir, '.env.local'), 'TEST_PLATFORM_ENV=local\n');

    loadProjectEnv('standalone-app', dir);

    expect(process.env.PORT).toBe('3555');
    expect(process.env.TEST_PLATFORM_ENV).toBe('local');
  });

  it('loads monorepo root and apps/<projectId> env files in precedence order', () => {
    clearOverrides();
    const dir = mkdtempSync(join(tmpdir(), 'platform-env-monorepo-'));
    tempDirs.push(dir);
    mkdirSync(join(dir, 'apps', 'demo', 'server'), { recursive: true });
    writeFileSync(join(dir, '.env'), 'PORT=3111\nTEST_PLATFORM_ENV=root\n');
    writeFileSync(join(dir, 'apps', 'demo', '.env.local'), 'TEST_PLATFORM_ENV=project-local\n');

    loadProjectEnv('demo', dir);

    expect(process.env.PORT).toBe('3111');
    expect(process.env.TEST_PLATFORM_ENV).toBe('project-local');
  });
});

function clearOverrides(): void {
  for (const key of envKeys) {
    delete process.env[key];
  }
}
