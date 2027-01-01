#!/usr/bin/env node
import { runMain } from 'citty';
import { generateProjectCommand } from '../src/generator/generateProjectCommand.ts';
import { findWorkspaceRoot } from './workspace.ts';

await runMain(generateProjectCommand(findWorkspaceRoot));
