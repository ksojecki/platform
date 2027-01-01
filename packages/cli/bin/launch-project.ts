#!/usr/bin/env node
import { runMain } from 'citty';
import { findWorkspaceRoot } from './workspace.ts';
import { launchProjectCommand, validateLaunchOptions } from '../src/launch/arguments.ts';
import { launchProject } from '../src/launch/launch-project.ts';

await runMain({
  ...launchProjectCommand,
  async run({ args, rawArgs }) {
    const options = validateLaunchOptions(args, rawArgs);
    const workspaceRoot = findWorkspaceRoot();
    await launchProject(workspaceRoot, options);
  },
});
