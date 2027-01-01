import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { get } from 'node:https';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

async function findFreePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

function isGroupAlive(processId) {
  try {
    process.kill(-processId, 0);
    return true;
  } catch {
    return false;
  }
}

// Polls until `isDone` is true; false when the timeout passes first.
async function waitUntil(isDone, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  async function poll() {
    if (await isDone()) {
      return true;
    }
    if (Date.now() >= deadline) {
      return false;
    }
    await sleep(250);

    return poll();
  }

  return poll();
}

// The server runs in its own process group (pnpm, shell, node), so only that group is signalled.
async function stopProcessGroup(child) {
  if (!isGroupAlive(child.pid)) {
    return;
  }
  process.kill(-child.pid, 'SIGTERM');
  if (!(await waitUntil(() => !isGroupAlive(child.pid), 10_000))) {
    process.kill(-child.pid, 'SIGKILL');
    throw new Error('Generated server did not stop within 10 s of SIGTERM.');
  }
}

async function isHealthy(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });

    return response.status === 200;
  } catch {
    return false;
  }
}

// `fetch` cannot trust a single self-signed certificate, so dev mode is probed with `node:https`.
function isHealthyOverHttps(url, ca) {
  return new Promise((resolve) => {
    get(url, { ca, signal: AbortSignal.timeout(2_000) }, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    }).on('error', () => resolve(false));
  });
}

async function waitForHealth(url, child, probe = isHealthy) {
  let healthy = false;
  await waitUntil(async () => {
    healthy = child.exitCode === null && (await probe(url));

    return healthy || child.exitCode !== null;
  }, 60_000);
  if (!healthy) {
    throw new Error(`Generated server did not answer 200 on ${url}`);
  }
}

// Drops NODE_ENV so the generated start script must set it; an inherited value would hide a regression.
function createServerEnv(port, databaseUrl) {
  const { NODE_ENV: _inheritedNodeEnv, ...inheritedEnv } = process.env;
  return {
    ...inheritedEnv,
    HOST: '127.0.0.1',
    PORT: String(port),
    DATABASE_BACKEND: 'postgres',
    DATABASE_URL: databaseUrl,
    SESSION_COOKIE_SECRET: randomBytes(32).toString('hex'),
    OAUTH_REDIRECT_BASE_URL: 'https://demo-app.example.com',
  };
}

// Runs the server script, waits until `/health-check` answers 200 and stops the server.
async function checkScriptHealth({ appDir, env, script, url, probe }) {
  const child = spawn('pnpm', ['--filter', '@acme/demo-app-server', 'run', script], {
    cwd: appDir,
    env,
    stdio: 'inherit',
    detached: true,
  });
  const abort = () => {
    process.kill(-child.pid, 'SIGTERM');
    process.exit(1);
  };
  process.once('SIGINT', abort).once('SIGTERM', abort);
  try {
    await waitForHealth(url, child, probe);
    console.log(`[verify-standalone] Generated server is healthy (${script}).`);
  } finally {
    await stopProcessGroup(child);
    process.removeListener('SIGINT', abort).removeListener('SIGTERM', abort);
  }
}

async function checkServerHealth(appDir, databaseUrl) {
  const port = await findFreePort();
  const env = createServerEnv(port, databaseUrl);
  execFileSync('pnpm', ['--filter', '@acme/demo-app-server', 'run', 'db:migrate'], {
    cwd: appDir,
    env,
    stdio: 'inherit',
  });
  await checkScriptHealth({
    appDir,
    env,
    script: 'start',
    url: `http://127.0.0.1:${String(port)}/health-check`,
  });
}

function createDevCertificate(appDir) {
  const certDir = path.join(appDir, '.cert');
  const certPath = path.join(certDir, 'localhost-cert.pem');
  mkdirSync(certDir, { recursive: true });
  const options = '-x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost'.split(' ');
  execFileSync(
    'openssl',
    [
      'req',
      ...options,
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-keyout',
      path.join(certDir, 'localhost-key.pem'),
      '-out',
      certPath,
    ],
    { stdio: 'ignore' },
  );

  return readFileSync(certPath);
}

// `start-project` runs from `server/`, which has its own turbo.json as a Turbo package
// configuration does; it must still find the repository root.
async function checkDevServerHealth(appDir, databaseUrl) {
  const port = await findFreePort();
  const certificate = createDevCertificate(appDir);
  writeFileSync(path.join(appDir, 'server/turbo.json'), '{ "extends": ["//"] }\n');
  await checkScriptHealth({
    appDir,
    env: createServerEnv(port, databaseUrl),
    script: 'dev',
    url: `https://127.0.0.1:${String(port)}/health-check`,
    probe: (url) => isHealthyOverHttps(url, certificate),
  });
}

export async function verifyServerStarts(appDir) {
  const baseUrl = process.env.SERVER_PLATFORM_POSTGRES_TEST_URL;
  if (!baseUrl) {
    if (process.env.CI) {
      throw new Error('Set SERVER_PLATFORM_POSTGRES_TEST_URL to run the server health check.');
    }
    console.warn(
      '[verify-standalone] SKIPPED the server health check: SERVER_PLATFORM_POSTGRES_TEST_URL is not set.',
    );
    return;
  }
  await withTemporaryDatabase(baseUrl, async (databaseUrl) => {
    await checkServerHealth(appDir, databaseUrl);
    await checkDevServerHealth(appDir, databaseUrl);
  });
}

async function withTemporaryDatabase(baseUrl, onDatabase) {
  const { Client } = createRequire(new URL('../packages/cli/package.json', import.meta.url))('pg');
  const databaseName = `platform_scaffold_${randomUUID().replaceAll('-', '')}`;
  const databaseUrl = new URL(baseUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const client = new Client({ connectionString: baseUrl });
  await client.connect();
  try {
    await client.query(`CREATE DATABASE "${databaseName}"`);
    await onDatabase(databaseUrl.toString());
  } finally {
    await client.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await client.end();
  }
}
