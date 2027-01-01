import { readFileSync } from 'node:fs';
import { stdin } from 'node:process';
import { applyPostgresMigrations, getPostgresMigrationStatus } from './migrations';
import type { PostgresMigration, PostgresMigrationOptions } from './migrations-state';
import {
  provisionPostgresAdministrator,
  validateAdministratorEmail,
  validateAdministratorPassword,
} from './postgresAdmin';

export interface DatabaseCommandErrorOptions {
  readonly fallbackMessage?: string;
  readonly safeMessages?: readonly string[];
  readonly preserveMigrationPrefix?: boolean;
}

export function parseDatabaseCommand<T extends string>(
  args: readonly string[],
  commands: readonly T[],
  usage: string,
  allowSchema = false,
): { command: T; schema: string } {
  const command = args[0];
  if (!commands.includes(command as T)) {
    throw new Error(usage);
  }
  let schema = 'public';
  let schemaSeen = false;
  for (let index = 1; index < args.length; index += 1) {
    if (!allowSchema || args[index] !== '--schema' || schemaSeen || !args[index + 1]) {
      throw new Error(usage);
    }
    schema = args[index + 1]!;
    schemaSeen = true;
    index += 1;
  }
  return { command: command as T, schema };
}

export function requireDatabaseEnvironment(
  env: NodeJS.ProcessEnv,
  urlErrorMessage?: string,
): string {
  if (env.DATABASE_BACKEND !== 'postgres') {
    throw new Error('Set DATABASE_BACKEND=postgres.');
  }
  const url = env.DATABASE_URL;
  if (!url) {
    throw new Error(
      urlErrorMessage ?? 'Set DATABASE_URL to an explicit PostgreSQL connection URL.',
    );
  }
  try {
    if (!['postgres:', 'postgresql:'].includes(new URL(url).protocol)) {
      throw new Error();
    }
  } catch {
    throw new Error(
      urlErrorMessage ?? 'DATABASE_URL must use the postgres:// or postgresql:// protocol.',
    );
  }
  return url;
}

const safeMigrationMessage =
  /^PostgreSQL migration (?:(?:status query|runner) failed(?: during (?:connect|schema|lock|history|migration [a-z0-9_-]+:\d+))?|[a-z0-9_-]+:\d+ failed|schema does not exist|lock acquisition timed out|history (?:contains unknown migration|does not match the supplied migration|contains a version gap))\.$/;

export function findSafeDatabaseErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current instanceof Error; depth += 1) {
    const code = (current as Error & { code?: unknown }).code;
    if (typeof code === 'string' && /^[A-Z0-9][A-Z0-9_]{1,31}$/.test(code)) {
      return code;
    }
    current = current.cause;
  }
  return undefined;
}

function isSafeMigrationMessage(message: string | undefined): message is string {
  return message !== undefined && safeMigrationMessage.test(message);
}

function formatSafeMigrationError(error: unknown, message: string): string {
  const code = findSafeDatabaseErrorCode(error);
  return code === undefined ? message : `${message} (code ${code})`;
}

function shouldReturnMessageUnchanged(
  message: string | undefined,
  options: DatabaseCommandErrorOptions,
): message is string {
  return (
    message !== undefined &&
    (options.safeMessages?.includes(message) ||
      (options.safeMessages === undefined && !options.preserveMigrationPrefix))
  );
}

export function formatDatabaseCommandError(
  error: unknown,
  options: DatabaseCommandErrorOptions = {},
): string {
  const message = error instanceof Error ? error.message : undefined;
  if (message && options.preserveMigrationPrefix && /^PostgreSQL migration .+\.$/.test(message)) {
    return message;
  }
  if (isSafeMigrationMessage(message)) {
    return formatSafeMigrationError(error, message);
  }
  if (shouldReturnMessageUnchanged(message, options)) {
    return message;
  }
  return options.fallbackMessage ?? 'Database command failed.';
}

export function bootstrapDatabaseCommand(
  run: (args: readonly string[]) => Promise<unknown>,
  formatError: (error: unknown) => string = formatDatabaseCommandError,
): void {
  if (process.argv[1]?.endsWith('/database.js')) {
    run(process.argv.slice(2)).then(
      (result) => process.stdout.write(`${JSON.stringify(result, null, 2)}\n`),
      (error: unknown) => {
        process.stderr.write(`${formatError(error)}\n`);
        process.exitCode = 1;
      },
    );
  }
}

const DEFAULT_DATABASE_COMMANDS = ['status', 'migrate', 'initialize'] as const;

export interface PostgresDatabaseCommandOwnerConfig {
  readonly emailVar: string;
  readonly emailFallbackVar?: string;
  readonly emailMessage?: string;
  readonly passwordVar: string;
  readonly passwordFallbackVar?: string;
  readonly missingMessage?: string;
  readonly passwordViaStdin?: boolean;
}

export interface PostgresDatabaseCommandConfig {
  readonly migrations: readonly PostgresMigration[];
  readonly usage: string;
  readonly commands?: readonly string[];
  readonly allowSchema?: boolean;
  readonly urlMessage?: string;
  readonly owner: PostgresDatabaseCommandOwnerConfig;
  readonly errorOptions?: DatabaseCommandErrorOptions;
  readonly afterInitialize?: (url: string, env: NodeJS.ProcessEnv) => Promise<void>;
}

function envValue(env: NodeJS.ProcessEnv, name: string, fallbackName?: string): string | undefined {
  return env[name] ?? (fallbackName ? env[fallbackName] : undefined);
}

function resolveAdministratorCredentials(
  env: NodeJS.ProcessEnv,
  owner: PostgresDatabaseCommandOwnerConfig,
): { email: string; password: string | undefined } {
  const email = envValue(env, owner.emailVar, owner.emailFallbackVar);
  const password = envValue(env, owner.passwordVar, owner.passwordFallbackVar);
  if (owner.emailMessage !== undefined) {
    return { email: validateAdministratorEmail(email, owner.emailMessage), password };
  }
  if (!email || !password) {
    throw new Error(
      owner.missingMessage ??
        `Set ${owner.emailVar} and ${owner.passwordVar} to initialize the administrator.`,
    );
  }
  return { email, password };
}

export async function readAdministratorPassword(
  env: NodeJS.ProcessEnv,
  envVar: string,
): Promise<string> {
  const fromEnv = env[envVar];
  if (fromEnv !== undefined) {
    validateAdministratorPassword(fromEnv);
    return fromEnv;
  }
  if (stdin.isTTY) {
    throw new Error(`Set ${envVar} or pipe the password to stdin.`);
  }
  const input = readFileSync(0);
  if (input.length > 4096) {
    throw new Error('Password input exceeds the 4096-byte limit.');
  }
  const password = input.toString('utf8').replace(/\r?\n$/, '');
  validateAdministratorPassword(password);
  return password;
}

async function initializeAdministrator(
  url: string,
  env: NodeJS.ProcessEnv,
  options: PostgresDatabaseCommandConfig,
  owner: { email: string; password: string | undefined },
  migrationOptions: PostgresMigrationOptions | undefined,
  provisionSchema: string | undefined,
): Promise<unknown> {
  await applyPostgresMigrations(url, options.migrations, migrationOptions);
  const result = await provisionPostgresAdministrator(
    url,
    owner.email,
    owner.password,
    provisionSchema,
  );
  if (options.afterInitialize) {
    await options.afterInitialize(url, env);
  }
  return result;
}

export async function runPostgresDatabaseCommand(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  options: PostgresDatabaseCommandConfig,
): Promise<unknown> {
  const { command, schema } = parseDatabaseCommand(
    args,
    options.commands ?? DEFAULT_DATABASE_COMMANDS,
    options.usage,
    options.allowSchema ?? false,
  );
  const url = requireDatabaseEnvironment(env, options.urlMessage);
  const migrationOptions: PostgresMigrationOptions | undefined = options.allowSchema
    ? { schema }
    : undefined;
  if (command === 'status') {
    return getPostgresMigrationStatus(url, options.migrations, migrationOptions);
  }
  if (command === 'migrate') {
    return applyPostgresMigrations(url, options.migrations, migrationOptions);
  }
  const owner = resolveAdministratorCredentials(env, options.owner);
  const provisionSchema = migrationOptions ? schema : undefined;
  if (command === 'initialize') {
    return initializeAdministrator(url, env, options, owner, migrationOptions, provisionSchema);
  }
  return provisionPostgresAdministrator(
    url,
    owner.email,
    await readAdministratorPassword(env, options.owner.passwordVar),
    provisionSchema,
  );
}

export function bootstrapPostgresDatabaseCommand(options: PostgresDatabaseCommandConfig): void {
  bootstrapDatabaseCommand(
    (args) => runPostgresDatabaseCommand(args, process.env, options),
    (error) => formatDatabaseCommandError(error, options.errorOptions),
  );
}
