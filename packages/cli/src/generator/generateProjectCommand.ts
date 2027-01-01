import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { defineCommand } from 'citty';
import { assertKnownArgs, validateProjectName } from '../cli/arguments.ts';
import { projectTemplateGenerator } from './generator.ts';
import { FilesystemTree } from './tree.ts';

/** The `generate-project` command, supporting monorepo and standalone repositories. */
export function generateProjectCommand(findWorkspaceRoot: () => string) {
  return defineCommand({
    meta: {
      name: 'generate-project',
      description: 'Generate a platform project.',
    },
    args: {
      name: {
        type: 'positional',
        description: 'Project name',
        required: true,
      },
      standalone: {
        type: 'boolean',
        description: 'Generate a standalone repository outside the monorepo',
        default: false,
      },
      dir: {
        type: 'string',
        description: 'Target directory for standalone generation',
      },
      scope: {
        type: 'string',
        description: 'Optional npm package scope for generated server/web packages (e.g. @acme)',
      },
      tarballDir: {
        type: 'string',
        description: 'Directory containing locally packed platform .tgz tarballs',
      },
      platformVersion: {
        type: 'string',
        description: 'Platform package version to reference in standalone mode',
      },
    },
    async run({ args, rawArgs }) {
      assertKnownArgs(
        args,
        ['name', 'standalone', 'dir', 'scope', 'tarballDir', 'platformVersion'],
        1,
        rawArgs,
      );
      const name = validateProjectName(args.name);
      const standalone = args.standalone === true || args.dir !== undefined;
      const targetRoot = standalone ? path.resolve(args.dir ?? name) : findWorkspaceRoot();
      if (standalone) {
        mkdirSync(targetRoot, { recursive: true });
      }
      await projectTemplateGenerator(new FilesystemTree(targetRoot), {
        name,
        standalone,
        scope: args.scope,
        tarballDir: args.tarballDir,
        platformVersion: args.platformVersion,
      });
      console.log(`Generated project: ${name}`);
    },
  });
}
