import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

interface SetupDevCertsOptions {
  env?: NodeJS.ProcessEnv;
  exists?: (path: string) => boolean;
  mkdir?: (path: string, options: { recursive: true }) => void;
  resolveMkcertCli?: () => string;
  spawn?: (
    command: string,
    args: string[],
    options: { stdio?: 'inherit'; encoding?: 'utf8' },
  ) => { status: number | null; stdout?: string | null; stderr?: string | null };
  keyPath?: string;
  certPath?: string;
  log?: (message: string) => void;
  warn?: (message: string) => void;
}

type SpawnLike = NonNullable<SetupDevCertsOptions['spawn']>;
type SpawnRunner = SpawnLike | typeof spawnSync;

interface SetupDevCertsConfig {
  env: NodeJS.ProcessEnv;
  exists: (path: string) => boolean;
  mkdir: (path: string, options: { recursive: true }) => void;
  run: SpawnRunner;
  keyPath: string;
  certPath: string;
  log: (message: string) => void;
  warn: (message: string) => void;
  resolveMkcertCli?: () => string;
}

export function setupDevCerts(options: SetupDevCertsOptions = {}) {
  const config = resolveSetupConfig(options);

  if (shouldSkipProductionSetup(config.env)) {
    return;
  }
  if (config.exists(config.keyPath) && config.exists(config.certPath)) {
    return;
  }

  config.mkdir(dirname(config.keyPath), { recursive: true });
  config.mkdir(dirname(config.certPath), { recursive: true });

  generateCertificates(config);

  if (!config.exists(config.keyPath) || !config.exists(config.certPath)) {
    throw new Error('Certificate generation did not create expected files.');
  }
}

function resolveSetupConfig(options: SetupDevCertsOptions): SetupDevCertsConfig {
  const env = options.env ?? process.env;

  return {
    env,
    exists: options.exists ?? existsSync,
    mkdir: options.mkdir ?? mkdirSync,
    run: options.spawn ?? spawnSync,
    keyPath: resolveCertPath(env.HTTPS_KEY_PATH, options.keyPath, '.cert/localhost-key.pem'),
    certPath: resolveCertPath(env.HTTPS_CERT_PATH, options.certPath, '.cert/localhost-cert.pem'),
    log: options.log ?? console.error,
    warn: options.warn ?? console.warn,
    resolveMkcertCli: options.resolveMkcertCli,
  };
}

function resolveCertPath(
  envValue: string | undefined,
  optionValue: string | undefined,
  fallback: string,
): string {
  return envValue ?? optionValue ?? fallback;
}

function shouldSkipProductionSetup(env: NodeJS.ProcessEnv): boolean {
  return (
    env.NODE_ENV === 'production' ||
    env.npm_config_production === 'true' ||
    (env.npm_config_omit ?? '')
      .split(',')
      .map((value) => value.trim())
      .includes('dev')
  );
}

function generateCertificates(config: SetupDevCertsConfig): void {
  try {
    generateWithMkcert(config);
  } catch (error) {
    config.warn('[cert] mkcert-cli failed; falling back to an OpenSSL self-signed certificate.');
    config.warn(error instanceof Error ? error.message : String(error));
    generateWithOpenSsl(config, error);
  }
}

function generateWithMkcert(config: SetupDevCertsConfig): void {
  let cliPath: string;
  try {
    cliPath = (config.resolveMkcertCli ?? (() => require.resolve('mkcert-cli/cli.js')))();
  } catch {
    throw new Error('Missing package "mkcert-cli". Run pnpm install to install dependencies.');
  }

  const args = [
    '-o',
    dirname(config.certPath),
    '-k',
    basename(config.keyPath),
    '-c',
    basename(config.certPath),
    '--host',
    'localhost',
    '--host',
    '127.0.0.1',
    '--host',
    '::1',
  ];
  const result = config.run(process.execPath, [cliPath, ...args], { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`mkcert-cli command failed: mkcert-cli ${args.join(' ')}`);
  }
}

function generateWithOpenSsl(config: SetupDevCertsConfig, cause: unknown): void {
  const result = config.run(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-sha256',
      '-days',
      '365',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1',
      '-keyout',
      config.keyPath,
      '-out',
      config.certPath,
    ],
    { encoding: 'utf8' },
  );
  if (result.status === 0) {
    return;
  }
  if ('stdout' in result && result.stdout) {
    config.log(String(result.stdout));
  }
  if ('stderr' in result && result.stderr) {
    config.log(String(result.stderr));
  }
  throw new Error('openssl command failed while generating certificates.', { cause });
}
