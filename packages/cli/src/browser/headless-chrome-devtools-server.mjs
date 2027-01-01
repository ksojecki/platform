#!/usr/bin/env node
// Serve Chrome DevTools MCP over stdio with an isolated headless Chrome.
import { spawn } from 'node:child_process';
import { headlessChromeDevtoolsCommand } from './headless-chrome-devtools.mjs';

const extraArgs = process.argv.slice(2);

if (extraArgs.includes('--help')) {
  console.log(
    'Usage: headless-chrome-devtools [chrome-devtools-mcp options]\n\n' +
      'Serves Chrome DevTools MCP over stdio with an isolated headless Chrome for Testing.',
  );
} else {
  const { command, args, cwd, env } = await headlessChromeDevtoolsCommand(extraArgs);
  const server = spawn(command, args, { cwd, env, stdio: 'inherit' });

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => server.kill(signal));
  }

  server.on('exit', (code) => {
    process.exit(code ?? 1);
  });
}
