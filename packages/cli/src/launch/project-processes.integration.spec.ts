import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assert, test } from 'vitest';
import { startChild, stopProcessTree, type ProcessHandle } from './project-processes.ts';

test.skipIf(process.platform === 'win32')(
  'stopProcessTree cleans up a detached process group after its parent exits',
  async (context) => {
    const temporaryDirectory = mkdtempSync(path.join(os.tmpdir(), 'process-group-'));
    const activityPath = path.join(temporaryDirectory, 'server-activity');
    const pidPath = path.join(temporaryDirectory, 'server-pid');
    const serverPath = path.join(temporaryDirectory, 'server.mjs');
    const parentPath = path.join(temporaryDirectory, 'parent.mjs');
    const children = new Set<ProcessHandle>();
    writeFileSync(
      serverPath,
      `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(activityPath)}, ''); setInterval(() => fs.appendFileSync(${JSON.stringify(activityPath)}, 'x'), 20);`,
    );
    writeFileSync(
      parentPath,
      `import fs from 'node:fs'; import { spawn } from 'node:child_process'; const child = spawn(process.execPath, [${JSON.stringify(serverPath)}], { stdio: 'ignore' }); fs.writeFileSync(${JSON.stringify(pidPath)}, String(child.pid)); child.unref();`,
    );
    const processHandle = startChild(
      process.execPath,
      [parentPath],
      { cwd: temporaryDirectory, stdio: 'ignore', detached: true },
      children,
    );
    let stopped = false;
    let childPid: number | undefined;
    try {
      await processHandle.done;
      await waitForFileContents(activityPath, 3);
      childPid = Number(readFileSync(pidPath, 'utf8'));
      assert.notEqual(childPid, processHandle.child.pid);
      try {
        await stopProcessTree(processHandle, 'SIGTERM', 2000);
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'EPERM') {
          process.kill(childPid, 'SIGKILL');
          stopped = true;
          context.skip('The sandbox does not permit signaling a detached process group.');
          return;
        }
        throw error;
      }
      stopped = true;
      const contentAfterStop = readFileSync(activityPath, 'utf8');
      await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, 100));
      assert.equal(readFileSync(activityPath, 'utf8'), contentAfterStop);
    } finally {
      if (!stopped) {
        if (childPid !== undefined) {
          killFixtureProcess(childPid);
        }
        await stopProcessTree(processHandle, 'SIGKILL', 1000).catch(() => undefined);
      }
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  },
  15000,
);

async function waitForFileContents(filePath: string, minimumLength: number): Promise<string> {
  return new Promise<string>((resolvePromise, rejectPromise) => {
    const deadline = Date.now() + 5000;
    const check = () => {
      if (existsSync(filePath) && readFileSync(filePath, 'utf8').length >= minimumLength) {
        resolvePromise(readFileSync(filePath, 'utf8'));
        return;
      }
      if (Date.now() >= deadline) {
        rejectPromise(new Error(`Timed out waiting for ${filePath}`));
        return;
      }
      setTimeout(check, 20);
    };
    check();
  });
}

function killFixtureProcess(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) {
      console.warn(`Could not clean up the process test fixture: ${String(error)}`);
    }
  }
}
