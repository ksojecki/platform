import { Client } from 'pg';
import { assert, test } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const packageRoot = path.resolve(import.meta.dirname, '../..');
const generateCommand = path.join(packageRoot, 'bin/generate-project.ts');
const launchCommand = path.join(packageRoot, 'bin/launch-project.ts');
const startProjectCommand = path.join(packageRoot, 'bin/start-project.ts');
const setupCertsCommand = path.join(packageRoot, 'bin/setup-certs.ts');

test('generate-project help works without a workspace', () => {
  const result = spawnSync(process.execPath, [generateCommand, '--help'], {
    cwd: os.tmpdir(),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /USAGE generate-project \[OPTIONS\] <NAME>/);
});

test('generate-project reports missing and extra arguments clearly', () => {
  const missing = spawnSync(process.execPath, [generateCommand], {
    cwd: os.tmpdir(),
    encoding: 'utf8',
  });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Missing required positional argument: NAME/);

  const extra = spawnSync(process.execPath, [generateCommand, 'one', 'two'], {
    cwd: os.tmpdir(),
    encoding: 'utf8',
  });
  assert.equal(extra.status, 1);
  assert.match(extra.stderr, /Unexpected positional argument/);
});

test('generate-project rejects invalid names and reports missing workspace roots', () => {
  const invalidName = spawnSync(process.execPath, [generateCommand, '../outside'], {
    cwd: os.tmpdir(),
    encoding: 'utf8',
  });
  assert.equal(invalidName.status, 1);
  assert.match(invalidName.stderr, /Invalid project name/);

  const missingRoot = spawnSync(process.execPath, [generateCommand, 'valid-name'], {
    cwd: os.tmpdir(),
    encoding: 'utf8',
  });
  assert.equal(missingRoot.status, 1);
  assert.match(missingRoot.stderr, /Could not find the platform workspace root/);
});

test('launch-project help works without workspace discovery', () => {
  const result = spawnSync(process.execPath, [launchCommand, '--help'], {
    cwd: os.tmpdir(),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /USAGE launch-project \[OPTIONS\] <PROJECTID>/);
});

test('all platform CLI help commands work outside a workspace', () => {
  for (const [command, name] of [
    [generateCommand, 'generate-project'],
    [launchCommand, 'launch-project'],
    [setupCertsCommand, 'setup-certs'],
    [startProjectCommand, 'start-project'],
  ]) {
    const result = spawnSync(process.execPath, [command, '--help'], {
      cwd: os.tmpdir(),
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, `${name}: ${result.stderr}`);
    assert.match(result.stdout, new RegExp(`USAGE ${name}`));
  }
});

test('command help and argument errors do not require workspace discovery', () => {
  const cases = [
    [generateCommand, ['valid-name', '--unknown'], /Unknown argument: --unknown/],
    [launchCommand, ['missing-project'], /Could not find the platform workspace root/],
    [setupCertsCommand, ['--unknown'], /Unknown argument: --unknown/],
    [startProjectCommand, ['../outside'], /Invalid project identifier/],
    [startProjectCommand, ['valid-project', 'extra'], /Unexpected positional argument/],
  ] as const;
  for (const [command, args, message] of cases) {
    const result = spawnSync(process.execPath, [command, ...args], {
      cwd: os.tmpdir(),
      encoding: 'utf8',
    });
    assert.equal(result.status, 1, `${command}: ${result.stdout}`);
    assert.match(result.stderr, message);
  }
});

test('launch-project rejects names without API and web workspace manifests', () => {
  const workspaceRoot = path.resolve(packageRoot, '../..');
  const result = spawnSync(process.execPath, [launchCommand, 'missing-project'], {
    cwd: workspaceRoot,
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /has no server workspace/);
});

test.skipIf(!process.env.SERVER_PLATFORM_POSTGRES_TEST_URL)(
  'start-project creates a database, migrates before startup, and keeps shell overrides',
  async () => {
    const workspaceRoot = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'start-project-')));
    const projectName = 'fixture-project';
    const databaseName = `launcher_${crypto.randomUUID().replaceAll('-', '')}`;
    const databaseUrl = new URL(process.env.SERVER_PLATFORM_POSTGRES_TEST_URL!);
    databaseUrl.pathname = `/${databaseName}`;
    const adminUrl = new URL(process.env.SERVER_PLATFORM_POSTGRES_TEST_URL!);
    adminUrl.pathname = '/postgres';
    const apiRoot = path.join(workspaceRoot, 'apps', projectName, 'server');
    const outputRoot = path.join(workspaceRoot, 'apps', projectName, 'server/dist');
    mkdirSync(apiRoot, { recursive: true });
    mkdirSync(outputRoot, { recursive: true });
    writeFileSync(
      path.join(workspaceRoot, 'package.json'),
      JSON.stringify({ name: '@ksojecki/platform-source' }),
    );
    writeFileSync(path.join(workspaceRoot, 'pnpm-workspace.yaml'), '');
    writeFileSync(path.join(apiRoot, 'package.json'), JSON.stringify({}));
    writeFileSync(path.join(apiRoot, 'turbo.json'), JSON.stringify({ extends: ['//'] }));
    writeFileSync(
      path.join(workspaceRoot, 'apps', projectName, '.env'),
      'FIXTURE_ENV=from-project-env\nPORT=3000\n',
    );
    writeFileSync(
      path.join(workspaceRoot, 'apps', projectName, 'server/dist/main.js'),
      `if (process.env.START_PROJECT_MIGRATED !== 'yes') throw new Error('migration did not run'); console.log(JSON.stringify({ cwd: process.cwd(), nodeEnv: process.env.NODE_ENV, port: process.env.PORT, databaseUrl: process.env.DATABASE_URL, oauth: process.env.OAUTH_REDIRECT_BASE_URL, fixtureEnv: process.env.FIXTURE_ENV }));\n`,
    );
    writeFileSync(
      path.join(workspaceRoot, 'apps', projectName, 'server/dist/database.js'),
      `export async function runDatabaseCommand(args) { if (JSON.stringify(args) !== '["migrate"]') throw new Error('unexpected command'); process.env.START_PROJECT_MIGRATED = 'yes'; }\n`,
    );

    try {
      const result = spawnSync(process.execPath, [startProjectCommand, projectName], {
        cwd: apiRoot,
        env: {
          ...process.env,
          NODE_ENV: 'test',
          PORT: '4555',
          DATABASE_URL: databaseUrl.toString(),
          OAUTH_REDIRECT_BASE_URL: 'https://localhost:4555',
        },
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), {
        cwd: workspaceRoot,
        nodeEnv: 'development',
        port: '4555',
        databaseUrl: databaseUrl.toString(),
        oauth: 'https://localhost:4555',
        fixtureEnv: 'from-project-env',
      });

      writeFileSync(
        path.join(workspaceRoot, 'apps', projectName, 'server/dist/database.js'),
        `export async function runDatabaseCommand() { throw new Error('private-url-secret'); }\n`,
      );
      const migrationFailure = spawnSync(process.execPath, [startProjectCommand, projectName], {
        cwd: apiRoot,
        env: { ...process.env, DATABASE_URL: databaseUrl.toString() },
        encoding: 'utf8',
      });
      assert.equal(migrationFailure.status, 1);
      assert.match(migrationFailure.stderr, /Development database migration failed/);
      assert.equal(/private-url-secret|test-password/.test(migrationFailure.stderr), false);
      assert.equal(migrationFailure.stdout, '');
    } finally {
      const admin = new Client({ connectionString: adminUrl.toString() });
      try {
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
      } finally {
        await admin.end();
      }
      rmSync(workspaceRoot, { recursive: true, force: true });
    }
  },
);

test('generate-project creates workspaces under the discovered temporary root', () => {
  const temporaryRoot = mkdtempSync(path.join(os.tmpdir(), 'platform-cli-'));
  const projectName = 'cli-smoke';
  try {
    writeFileSync(
      path.join(temporaryRoot, 'package.json'),
      JSON.stringify({ name: '@ksojecki/platform-source', scripts: {} }),
    );
    writeFileSync(path.join(temporaryRoot, 'pnpm-workspace.yaml'), '');
    writeFileSync(path.join(temporaryRoot, 'turbo.json'), JSON.stringify({ tasks: {} }));
    const nestedDirectory = path.join(temporaryRoot, 'apps', 'nested');
    mkdirSync(nestedDirectory, { recursive: true });

    const result = spawnSync(process.execPath, [generateCommand, projectName], {
      cwd: nestedDirectory,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`Generated project: ${projectName}`));
    const generatedApi = JSON.parse(
      readFileSync(path.join(temporaryRoot, 'apps', projectName, 'server/package.json'), 'utf8'),
    );
    assert.equal(generatedApi.dependencies['@ksojecki/platform-cli'], 'catalog:');
    assert.equal(generatedApi.scripts.dev, 'start-project cli-smoke');
    assert.equal(generatedApi.scripts.serve, 'start-project cli-smoke');

    const duplicate = spawnSync(process.execPath, [generateCommand, projectName], {
      cwd: nestedDirectory,
      encoding: 'utf8',
    });
    assert.equal(duplicate.status, 1);
    assert.match(duplicate.stderr, /Project directory already exists/);
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
});
