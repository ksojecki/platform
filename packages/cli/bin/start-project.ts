#!/usr/bin/env node
import {
  applyProjectRuntimeDefaults,
  loadProjectEnv,
  resolveProjectLayout,
} from '@ksojecki/platform-shared';
import { defineCommand, runMain } from 'citty';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertKnownArgs, validateProjectName } from '../src/cli/arguments.ts';
import { ensureProjectDatabase } from '../src/launch/prepare-project-database.ts';
import { findWorkspaceRoot } from './workspace.ts';

function applyRuntimeEnvironment(workspaceRoot: string, projectId: string): void {
  loadProjectEnv(projectId, workspaceRoot);
  process.env.NODE_ENV = 'development';
  applyProjectRuntimeDefaults(projectId);

  if (process.env.DATABASE_BACKEND === undefined) {
    process.env.DATABASE_BACKEND = 'postgres';
  }
  if (process.env.DATABASE_BACKEND !== 'postgres') {
    throw new Error('Development startup requires DATABASE_BACKEND=postgres.');
  }
}

async function applyDevelopmentMigrations(serverRoot: string): Promise<void> {
  await ensureProjectDatabase(process.env.DATABASE_URL);

  const databaseEntry = pathToFileURL(path.join(serverRoot, 'dist/database.js')).href;
  const databaseCli = (await import(databaseEntry)) as {
    runDatabaseCommand(args: readonly string[], env?: NodeJS.ProcessEnv): Promise<unknown>;
  };
  try {
    await databaseCli.runDatabaseCommand(['migrate'], process.env);
  } catch {
    throw new Error(
      'Development database migration failed. See the API database command for details.',
    );
  }
}

async function startProjectServer(serverRoot: string, projectId: string): Promise<void> {
  const serverEntry = pathToFileURL(path.join(serverRoot, 'dist/main.js')).href;
  const telemetry =
    process.env.OTEL_ENABLED === 'true'
      ? await import('@ksojecki/platform-server-platform/telemetry')
      : undefined;
  try {
    telemetry?.initializeServerTelemetry(projectId);
    await import(serverEntry);
  } catch (error) {
    await telemetry?.shutdownServerTelemetry();
    throw error;
  }
}

await runMain(
  defineCommand({
    meta: {
      name: 'start-project',
      description: 'Start a platform API from its compiled development bundle.',
    },
    args: {
      projectId: {
        type: 'positional',
        description: 'Project identifier',
        required: true,
      },
    },
    async run({ args, rawArgs }) {
      assertKnownArgs(args, ['projectId'], 1, rawArgs);
      const projectId = validateProjectName(args.projectId, 'project identifier');
      const workspaceRoot = findWorkspaceRoot();
      process.chdir(workspaceRoot);
      const { serverRoot } = resolveProjectLayout(projectId, workspaceRoot);
      applyRuntimeEnvironment(workspaceRoot, projectId);
      await applyDevelopmentMigrations(serverRoot);
      await startProjectServer(serverRoot, projectId);
    },
  }),
);
