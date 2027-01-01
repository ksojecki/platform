import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import https from 'node:https';

interface ProcessResult {
  code?: number | null;
  signal?: NodeJS.Signals | null;
  error?: Error;
}

export interface ProcessHandle {
  child: ChildProcess;
  exited: boolean;
  done: Promise<ProcessResult>;
}

export type ChildExitState = ProcessResult & { type: 'child-exit'; label: string };
export type ReadyState = { type: 'ready' } | { type: 'signal' | 'browser-closed' } | ChildExitState;

export function startChild(
  command: string,
  args: string[],
  options: SpawnOptions,
  children: Set<ProcessHandle>,
): ProcessHandle {
  const child = spawn(command, args, options);
  const processHandle: ProcessHandle = { child, exited: false, done: Promise.resolve({}) };
  processHandle.done = new Promise((resolveResult) => {
    child.once('error', (error) => {
      processHandle.exited = true;
      resolveResult({ error });
    });
    child.once('exit', (code, signal) => {
      processHandle.exited = true;
      resolveResult({ code, signal });
    });
  });
  children.add(processHandle);
  return processHandle;
}

export function childExitState(
  processHandle: ProcessHandle,
  label: string,
): Promise<ChildExitState> {
  return processHandle.done.then((result) => ({ type: 'child-exit', label, ...result }));
}

export async function stopProcessTree(
  processHandle: ProcessHandle,
  signal: NodeJS.Signals,
  gracefulTimeoutMs = 5000,
): Promise<void> {
  const pid = processHandle.child.pid;
  signalProcessTree(processHandle, pid, signal);

  const gracefulExit = await waitForGracefulExit(processHandle, pid, gracefulTimeoutMs);
  if (gracefulExit) {
    return;
  }

  signalProcessTree(processHandle, pid, 'SIGKILL');
  await processHandle.done;
  if (process.platform !== 'win32' && pid !== undefined) {
    await waitForProcessTreeExit(processHandle, pid, 1000);
  }
}

function signalProcessTree(
  processHandle: ProcessHandle,
  pid: number | undefined,
  signal: NodeJS.Signals,
): void {
  if (process.platform !== 'win32' && pid !== undefined) {
    try {
      process.kill(-pid, signal);
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) {
        throw error;
      }
    }
    return;
  }
  if (!processHandle.exited) {
    processHandle.child.kill(signal);
  }
}

function waitForGracefulExit(
  processHandle: ProcessHandle,
  pid: number | undefined,
  gracefulTimeoutMs: number,
): Promise<boolean> {
  if (process.platform === 'win32' || pid === undefined) {
    return waitForChildExit(processHandle, gracefulTimeoutMs);
  }
  return waitForProcessTreeExit(processHandle, pid, gracefulTimeoutMs);
}

async function waitForChildExit(processHandle: ProcessHandle, timeoutMs: number): Promise<boolean> {
  if (processHandle.exited) {
    return true;
  }
  let timeout: NodeJS.Timeout | undefined;
  const exited = await Promise.race([
    processHandle.done.then(() => true),
    new Promise<false>((resolvePromise) => {
      timeout = setTimeout(() => resolvePromise(false), timeoutMs);
    }),
  ]);
  clearTimeout(timeout);
  return exited;
}

function waitForProcessTreeExit(
  processHandle: ProcessHandle,
  pid: number,
  timeoutMs: number,
): Promise<boolean> {
  return new Promise<boolean>((resolvePromise) => {
    const deadline = Date.now() + timeoutMs;
    const check = () => {
      if (processHandle.exited && !processGroupExists(pid)) {
        resolvePromise(true);
        return;
      }
      if (Date.now() >= deadline) {
        resolvePromise(false);
        return;
      }
      setTimeout(check, 50);
    };
    check();
  });
}

function processGroupExists(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') {
      return false;
    }
    throw error;
  }
}

export function assertReady(state: ReadyState): void {
  if (state.type === 'child-exit') {
    if (state.error) {
      throw state.error;
    }
    throw new Error(`${state.label} exited unexpectedly (${state.signal ?? state.code}).`);
  }
}

export function waitForServer(
  frontendBaseUrl: string,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  return new Promise<void>((resolvePromise, rejectPromise) => {
    let timer: NodeJS.Timeout | undefined;
    let request: ReturnType<typeof https.get> | undefined;
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    };
    const complete = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolvePromise();
    };
    const fail = (error: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      rejectPromise(error);
    };
    const abort = () => {
      request?.destroy();
      fail(new Error('Stopped waiting for the project server.'));
    };
    signal.addEventListener('abort', abort, { once: true });

    const attemptConnection = () => {
      if (signal.aborted) {
        abort();
        return;
      }

      request = https.get(frontendBaseUrl, { rejectUnauthorized: false }, (response) => {
        response.resume();
        complete();
      });

      request.on('error', () => {
        if (settled || signal.aborted) {
          return;
        }
        if (Date.now() > deadline) {
          fail(
            new Error(
              `Timed out waiting for ${frontendBaseUrl} to start within ${String(timeoutMs)}ms.`,
            ),
          );
          return;
        }

        timer = setTimeout(attemptConnection, 1000);
      });
    };

    attemptConnection();
  });
}
