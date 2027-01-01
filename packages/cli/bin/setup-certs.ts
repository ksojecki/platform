#!/usr/bin/env node
import { defineCommand, runMain } from 'citty';
import { setupDevCerts } from '../src/certs/setup-dev-certs.ts';
import { assertKnownArgs } from '../src/cli/arguments.ts';
import { findWorkspaceRoot } from './workspace.ts';

await runMain(
  defineCommand({
    meta: {
      name: 'setup-certs',
      description: 'Set up local HTTPS development certificates.',
    },
    run({ args, rawArgs }) {
      assertKnownArgs(args, [], 0, rawArgs);
      process.chdir(findWorkspaceRoot());
      setupDevCerts();
    },
  }),
);
