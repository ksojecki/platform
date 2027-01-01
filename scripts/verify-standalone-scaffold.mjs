#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyServerStarts } from './standalone-server-health.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLATFORM_PACKAGES = [
  '@ksojecki/platform-shared',
  '@ksojecki/platform-server-platform',
  '@ksojecki/platform-web-platform',
  '@ksojecki/platform-pages',
  '@ksojecki/platform-cli',
];

function run(command, args, cwd, env = process.env) {
  execFileSync(command, args, { cwd, env, stdio: 'inherit' });
}

function runAsync(command, args, cwd) {
  return new Promise((resolve, reject) => {
    spawn(command, args, { cwd, stdio: 'inherit' })
      .on('error', reject)
      .on('exit', (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`${command} ${args.join(' ')} exited with ${String(code)}`));
        }
      });
  });
}

// Peers that every generated app must provide exactly once, so the app runs one copy of each.
const PEER_PACKAGES = [
  '@ksojecki/purpose-ui',
  '@tanstack/react-query',
  '@testing-library/react',
  'fastify',
  'i18next',
  'react',
  'react-dom',
  'react-i18next',
  'react-router',
  'vitest',
];

function collectManifestPaths(value, paths = []) {
  if (typeof value === 'string' && value.startsWith('./')) {
    paths.push(value);
  } else if (value && typeof value === 'object') {
    for (const nested of Object.values(value)) {
      collectManifestPaths(nested, paths);
    }
  }
  return paths;
}

function assertPackedManifestClean(tarballPath) {
  const tarballName = path.basename(tarballPath);
  const manifestText = execFileSync('tar', ['-xOzf', tarballPath, 'package/package.json'], {
    encoding: 'utf8',
  });
  if (manifestText.includes('platform-source')) {
    throw new Error(`Packed manifest ${tarballName} still mentions platform-source`);
  }
  const manifest = JSON.parse(manifestText);
  assertNoWorkspaceSpecs(tarballName, manifest);
  assertReferencedPathsPacked(tarballPath, manifest);
}

function assertNoWorkspaceSpecs(tarballName, manifest) {
  for (const section of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    const entries = Object.entries(manifest[section] ?? {});
    for (const [dep, spec] of entries) {
      if (
        typeof spec === 'string' &&
        (spec.startsWith('workspace:') || spec.startsWith('catalog:'))
      ) {
        throw new Error(`Packed manifest ${tarballName} leaked ${section}.${dep} = ${spec}`);
      }
    }
  }
}

function assertReferencedPathsPacked(tarballPath, manifest) {
  const tarballName = path.basename(tarballPath);
  const entries = new Set(
    execFileSync('tar', ['-tzf', tarballPath], { encoding: 'utf8' }).split('\n').filter(Boolean),
  );
  const referencedPaths = [manifest.exports, manifest.bin, manifest.main, manifest.types].flatMap(
    (value) => collectManifestPaths(value),
  );
  for (const referencedPath of referencedPaths) {
    const entry = `package/${referencedPath.slice('./'.length)}`;
    if (!entries.has(entry)) {
      throw new Error(`Packed ${tarballName} is missing ${referencedPath} (${entry})`);
    }
  }
}

// pnpm can install one version twice with different peer sets, so compare install paths.
function assertSingleInstallOfPeers(appDir) {
  const projects = JSON.parse(
    execFileSync('pnpm', ['ls', '-r', '--depth', 'Infinity', '--json'], {
      cwd: appDir,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    }),
  );
  const duplicated = projects.flatMap((project) => {
    const pathsByPackage = new Map(PEER_PACKAGES.map((name) => [name, new Set()]));
    function visit(dependencies = {}) {
      for (const [name, node] of Object.entries(dependencies)) {
        pathsByPackage.get(name)?.add(node.path);
        visit(node.dependencies);
      }
    }
    visit(project.dependencies);
    visit(project.devDependencies);

    return [...pathsByPackage]
      .filter(([, paths]) => paths.size > 1)
      .map(([name, paths]) => `${project.name} ${name}: ${[...paths].join(', ')}`);
  });
  if (duplicated.length > 0) {
    throw new Error(
      `Standalone app has more than one install of a peer:\n${duplicated.join('\n')}`,
    );
  }
  console.log('[verify-standalone] Each peer library resolves to one install per project.');
}

function buildAndPackPlatformPackages(tarballDir) {
  console.log('[verify-standalone] Building platform packages...');
  run(
    'pnpm',
    ['exec', 'turbo', 'run', 'build', ...PLATFORM_PACKAGES.map((pkg) => `--filter=${pkg}`)],
    REPO_ROOT,
  );
  console.log(`[verify-standalone] Packing platform packages into ${tarballDir}...`);
  for (const pkg of PLATFORM_PACKAGES) {
    run('pnpm', ['--filter', pkg, 'pack', '--pack-destination', tarballDir], REPO_ROOT);
  }
  const tarballs = readdirSync(tarballDir).filter((file) => file.endsWith('.tgz'));
  for (const tarball of tarballs) {
    assertPackedManifestClean(path.join(tarballDir, tarball));
  }
  console.log(`[verify-standalone] Verified ${String(tarballs.length)} clean packed manifests.`);
}

async function scaffoldAndVerifyStandaloneApp(appDir, tarballDir) {
  console.log(`[verify-standalone] Scaffolding standalone app in ${appDir}...`);
  run(
    process.execPath,
    [
      path.join(REPO_ROOT, 'packages/cli/dist/bin/generate-project.js'),
      'demo-app',
      '--standalone',
      '--dir',
      appDir,
      '--scope',
      '@acme',
      '--tarball-dir',
      tarballDir,
    ],
    REPO_ROOT,
  );
  console.log('[verify-standalone] Installing standalone app dependencies...');
  run('pnpm', ['install', '--no-frozen-lockfile'], appDir);
  assertSingleInstallOfPeers(appDir);
  console.log('[verify-standalone] Running build, then typecheck and test in standalone app...');
  run('pnpm', ['run', 'build'], appDir);
  await typecheckAndTest(appDir);
  await verifyServerStarts(appDir);
}

async function typecheckAndTest(appDir) {
  const results = await Promise.allSettled([
    runAsync('pnpm', ['run', 'typecheck'], appDir),
    // The generated configs allow empty suites; here each project must run at least one test.
    runAsync('pnpm', ['run', 'test', '--', '--passWithNoTests=false'], appDir),
  ]);
  const failure = results.find((result) => result.status === 'rejected');
  if (failure) {
    throw failure.reason;
  }
}

async function main() {
  const keepTemp = process.argv.includes('--keep');
  const workDir = mkdtempSync(path.join(tmpdir(), 'platform-standalone-verify-'));
  const tarballDir = path.join(workDir, 'tarballs');
  const appDir = path.join(workDir, 'demo-app');
  mkdirSync(tarballDir, { recursive: true });

  try {
    buildAndPackPlatformPackages(tarballDir);
    await scaffoldAndVerifyStandaloneApp(appDir, tarballDir);
    console.log('[verify-standalone] Standalone scaffold verification passed!');
  } finally {
    if (keepTemp) {
      console.log(`[verify-standalone] Kept temporary workspace at ${workDir}`);
    } else {
      rmSync(workDir, { recursive: true, force: true });
    }
  }
}

await main();
