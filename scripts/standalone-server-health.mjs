import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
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

async function waitForHealth(url, child) {
  let healthy = false;
  await waitUntil(async () => {
    healthy = child.exitCode === null && (await isHealthy(url));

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

async function checkServerHealth(appDir, databaseUrl) {
  const port = await findFreePort();
  const env = createServerEnv(port, databaseUrl);
  const server = ['--filter', '@acme/demo-app-server', 'run'];
  execFileSync('pnpm', [...server, 'db:migrate'], { cwd: appDir, env, stdio: 'inherit' });
  const child = spawn('pnpm', [...server, 'start'], {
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
    await waitForHealth(`http://127.0.0.1:${String(port)}/health-check`, child);
    console.log('[verify-standalone] Generated server is healthy.');
  } finally {
    await stopProcessGroup(child);
    process.removeListener('SIGINT', abort).removeListener('SIGTERM', abort);
  }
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
  await withTemporaryDatabase(baseUrl, (databaseUrl) => checkServerHealth(appDir, databaseUrl));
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
