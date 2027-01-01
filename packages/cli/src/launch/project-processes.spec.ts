import { assert, test } from 'vitest';
import { assertReady } from './project-processes.ts';

test('assertReady accepts a ready state', () => {
  assert.doesNotThrow(() => assertReady({ type: 'ready' }));
});

test('assertReady preserves child exit errors', () => {
  assert.throws(
    () => assertReady({ type: 'child-exit', label: 'API server', code: 1 }),
    /API server exited unexpectedly \(1\)/,
  );
});

test('assertReady rethrows child process errors', () => {
  const error = new Error('spawn failed');
  assert.throws(() => assertReady({ type: 'child-exit', label: 'API server', error }), error);
});
