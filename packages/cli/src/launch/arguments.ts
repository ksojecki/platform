import { defineCommand } from 'citty';
import {
  assertKnownArgs,
  parsePort,
  validateHttpsUrl,
  validateProjectName,
} from '../cli/arguments.ts';

export interface LaunchOptions {
  projectId: string;
  defaultApiPort?: number;
  defaultChromeDebugPort?: number;
  defaultFrontendBaseUrl?: string;
  noBrowser: boolean;
}

export const launchArgs = {
  projectId: {
    type: 'positional',
    description: 'Project identifier',
    required: true,
  },
  'default-api-port': {
    type: 'string',
    description: 'Default API port',
    valueHint: 'port',
  },
  'default-chrome-debug-port': {
    type: 'string',
    description: 'Default Chrome DevTools port',
    valueHint: 'port',
  },
  'default-frontend-base-url': {
    type: 'string',
    description: 'Default HTTPS frontend URL',
    valueHint: 'url',
  },
  browser: {
    type: 'boolean',
    description: 'Open Chrome after the server is ready',
    negativeDescription: 'Keep the server in the terminal',
    default: true,
  },
} as const;

export const launchProjectCommand = defineCommand({
  meta: {
    name: 'launch-project',
    description: 'Launch a platform project in development.',
  },
  args: launchArgs,
});

export function validateLaunchOptions(
  args: Record<string, unknown>,
  rawArgs: string[],
): LaunchOptions {
  assertKnownArgs(
    args,
    [
      'projectId',
      'defaultApiPort',
      'defaultChromeDebugPort',
      'defaultFrontendBaseUrl',
      'browser',
      'noBrowser',
    ],
    1,
    rawArgs,
  );
  const projectId = validateProjectName(args.projectId, 'project name');
  if (typeof args.browser !== 'boolean') {
    throw new Error('--browser must be a boolean flag.');
  }
  return {
    projectId,
    defaultApiPort: parsePort(args.defaultApiPort, '--default-api-port'),
    defaultChromeDebugPort: parsePort(args.defaultChromeDebugPort, '--default-chrome-debug-port'),
    defaultFrontendBaseUrl: validateHttpsUrl(args.defaultFrontendBaseUrl),
    noBrowser: !args.browser,
  };
}
