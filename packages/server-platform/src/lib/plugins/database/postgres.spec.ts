import { beforeEach, describe, expect, it, vi } from 'vitest';

const poolMock = vi.hoisted(() => ({
  connect: vi.fn<() => Promise<unknown>>(),
  end: vi.fn<() => Promise<void>>(async () => undefined),
  on: vi.fn<(...args: unknown[]) => void>(),
  options: undefined as { max: number } | undefined,
}));

vi.mock('pg', () => ({
  Pool: class {
    readonly options: { max: number };

    constructor(options: { max: number }) {
      this.options = options;
      poolMock.options = options;
    }

    connect = poolMock.connect;
    on = poolMock.on;
    end = poolMock.end;
  },
}));

import { PostgresDatabase, safeInteger } from './postgres';

describe('PostgresDatabase helpers', () => {
  beforeEach(() => {
    poolMock.connect.mockReset();
  });

  it('accepts millisecond BIGINT strings only when safely representable', () => {
    expect(safeInteger('1760000000000', 'expires_at')).toBe(1_760_000_000_000);
    expect(safeInteger(Number.MAX_SAFE_INTEGER, 'expires_at')).toBe(Number.MAX_SAFE_INTEGER);
    for (const invalid of [
      null,
      true,
      '',
      '1.25',
      'not-a-number',
      '9007199254740992',
      9007199254740992n,
    ]) {
      expect(() => safeInteger(invalid, 'expires_at')).toThrow(
        'Invalid PostgreSQL expires_at value.',
      );
    }
  });

  it('bounds configured pool size and closes idempotently', async () => {
    poolMock.end.mockClear();
    expect(() => new PostgresDatabase('postgres://user:pass@127.0.0.1/db', 0)).toThrow(
      'PostgreSQL pool size must be between 1 and 5.',
    );
    const database = new PostgresDatabase('postgres://user:pass@127.0.0.1/db', 1);
    expect(poolMock.options?.max).toBe(1);
    await Promise.all([database.close(), database.close()]);
    expect(poolMock.end).toHaveBeenCalledTimes(1);
    await expect(database.query('SELECT 1')).rejects.toThrow('PostgreSQL database is closed.');
  });
});

describe('PostgresDatabase query failure reporting', () => {
  beforeEach(() => {
    poolMock.connect.mockReset();
  });

  it('reports a failed query once with its SQL text and the original error', async () => {
    const onQueryFailure = vi.fn<(context: { query: string; error: Error }) => void>();
    const database = new PostgresDatabase(
      'postgres://user:pass@127.0.0.1/db',
      1,
      undefined,
      onQueryFailure,
    );
    const failure = new Error('connection refused');
    poolMock.connect.mockRejectedValueOnce(failure);

    try {
      await expect(database.query('SELECT 1')).rejects.toBe(failure);
      expect(onQueryFailure).toHaveBeenCalledTimes(1);
      expect(onQueryFailure).toHaveBeenCalledWith({ query: 'SELECT 1', error: failure });
    } finally {
      await database.close();
    }
  });

  it('coerces non-Error rejections for reporting while rethrowing the original value', async () => {
    const onQueryFailure = vi.fn<(context: { query: string; error: Error }) => void>();
    const database = new PostgresDatabase(
      'postgres://user:pass@127.0.0.1/db',
      1,
      undefined,
      onQueryFailure,
    );
    poolMock.connect.mockRejectedValueOnce('connection refused');

    try {
      await expect(database.query('SELECT 1')).rejects.toBe('connection refused');
      expect(onQueryFailure).toHaveBeenCalledTimes(1);
      const context = onQueryFailure.mock.calls[0]?.[0];
      expect(context?.query).toBe('SELECT 1');
      expect(context?.error).toBeInstanceOf(Error);
      expect(context?.error.message).toBe('connection refused');
    } finally {
      await database.close();
    }
  });

  it('does not report successful queries', async () => {
    const onQueryFailure = vi.fn<(context: { query: string; error: Error }) => void>();
    const database = new PostgresDatabase(
      'postgres://user:pass@127.0.0.1/db',
      1,
      undefined,
      onQueryFailure,
    );
    const result = { rows: [{ value: 1 }], rowCount: 1 };
    poolMock.connect.mockResolvedValueOnce({
      query: vi
        .fn<(text: string, values?: unknown[]) => Promise<unknown>>()
        .mockResolvedValue(result),
      release: vi.fn<() => void>(),
    });

    try {
      await expect(database.query('SELECT 1')).resolves.toBe(result);
      expect(onQueryFailure).not.toHaveBeenCalled();
    } finally {
      await database.close();
    }
  });

  it('reports each failed query exactly once', async () => {
    const onQueryFailure = vi.fn<(context: { query: string; error: Error }) => void>();
    const database = new PostgresDatabase(
      'postgres://user:pass@127.0.0.1/db',
      1,
      undefined,
      onQueryFailure,
    );
    const first = new Error('first failure');
    const second = new Error('second failure');
    poolMock.connect.mockRejectedValueOnce(first).mockRejectedValueOnce(second);

    try {
      await expect(database.query('SELECT 1')).rejects.toBe(first);
      await expect(database.query('SELECT 2')).rejects.toBe(second);
      expect(onQueryFailure).toHaveBeenCalledTimes(2);
      expect(onQueryFailure.mock.calls[0]?.[0]).toEqual({ query: 'SELECT 1', error: first });
      expect(onQueryFailure.mock.calls[1]?.[0]).toEqual({ query: 'SELECT 2', error: second });
    } finally {
      await database.close();
    }
  });
});
