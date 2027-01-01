const HELP_FLAGS = new Set(['--help', '-h', '--version', '-v']);

export function assertKnownArgs(
  args: Record<string, unknown>,
  allowed: string[],
  positionalCount: number,
  rawArgs?: string[],
) {
  const positionals = args._;
  if (!Array.isArray(positionals) || positionals.length !== positionalCount) {
    throw new Error('Unexpected positional argument.');
  }

  const allowedNames = new Set(allowed);
  assertKnownRawArgs(rawArgs, buildAllowedFlags(allowed));
  assertKnownOptionKeys(args, allowedNames);
}

function buildAllowedFlags(allowed: string[]): Set<string> {
  const allowedFlags = new Set(
    allowed
      .filter((name) => name !== 'projectId' && name !== 'name')
      .map((name) => `--${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`),
  );
  if (allowed.includes('browser')) {
    allowedFlags.add('--browser');
    allowedFlags.add('--no-browser');
  }
  return allowedFlags;
}

function assertKnownRawArgs(rawArgs: string[] | undefined, allowedFlags: Set<string>): void {
  for (const token of rawArgs ?? []) {
    if (!token.startsWith('-')) {
      continue;
    }
    const flag = token.split('=', 1)[0];
    if (HELP_FLAGS.has(flag)) {
      continue;
    }
    if (!allowedFlags.has(flag)) {
      throw new Error(`Unknown argument: ${flag}`);
    }
  }
}

function assertKnownOptionKeys(args: Record<string, unknown>, allowedNames: Set<string>): void {
  for (const key of Object.keys(args)) {
    if (key === '_') {
      continue;
    }
    const canonicalName = key.replaceAll(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
    if (!allowedNames.has(canonicalName)) {
      throw new Error(`Unknown argument: --${key}`);
    }
  }
}

export function validateProjectName(value: unknown, label = 'project name'): string {
  if (typeof value !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) {
    throw new Error(`Invalid ${label}: ${String(value)}`);
  }
  return value;
}

export function parsePort(value: unknown, flag: string): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new Error(`${flag} must be an integer from 1 to 65535.`);
  }
  const port = Number(value);
  if (port < 1 || port > 65535) {
    throw new Error(`${flag} must be an integer from 1 to 65535.`);
  }
  return port;
}

export function validateHttpsUrl(value: unknown): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new Error('--default-frontend-base-url must be a valid HTTPS URL.');
  }
  let frontendUrl: URL;
  try {
    frontendUrl = new URL(value);
  } catch {
    throw new Error('--default-frontend-base-url must be a valid HTTPS URL.');
  }
  if (frontendUrl.protocol !== 'https:' || frontendUrl.hostname.length === 0) {
    throw new Error('--default-frontend-base-url must be a valid HTTPS URL.');
  }
  return value;
}
