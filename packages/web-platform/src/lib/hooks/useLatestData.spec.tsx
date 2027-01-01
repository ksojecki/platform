import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useLatestData } from './useLatestData';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function TestHarness({ fetch, deps }: { fetch: () => Promise<string>; deps: string[] }) {
  const { data, error, loading, reload } = useLatestData(fetch, deps);
  return (
    <div>
      <p data-testid="data">{data ?? 'none'}</p>
      <p data-testid="error">{String(error)}</p>
      <p data-testid="loading">{String(loading)}</p>
      <button onClick={reload} type="button">
        reload
      </button>
    </div>
  );
}

describe('useLatestData', () => {
  it('loads on mount and exposes the resolved value', async () => {
    const first = deferred<string>();
    const fetch = vi.fn<() => Promise<string>>(() => first.promise);

    render(<TestHarness deps={[]} fetch={fetch} />);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('loading').textContent).toBe('true');
    expect(screen.getByTestId('data').textContent).toBe('none');
    expect(screen.getByTestId('error').textContent).toBe('false');

    await act(async () => {
      first.resolve('first');
    });

    expect(screen.getByTestId('loading').textContent).toBe('false');
    expect(screen.getByTestId('data').textContent).toBe('first');
    expect(screen.getByTestId('error').textContent).toBe('false');
  });

  it('keeps previously loaded data while reloading on deps change', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const fetch = vi
      .fn<(key: string) => Promise<string>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    let key = 'a';

    const view = render(<TestHarness deps={[key]} fetch={() => fetch(key)} />);
    await act(async () => {
      first.resolve('first');
    });
    expect(screen.getByTestId('data').textContent).toBe('first');

    key = 'b';
    view.rerender(<TestHarness deps={[key]} fetch={() => fetch(key)} />);
    expect(screen.getByTestId('loading').textContent).toBe('true');
    expect(screen.getByTestId('data').textContent).toBe('first');

    await act(async () => {
      second.resolve('second');
    });
    expect(screen.getByTestId('data').textContent).toBe('second');
    expect(screen.getByTestId('loading').textContent).toBe('false');
  });

  it('keeps only the latest response when an older request resolves last', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const fetch = vi
      .fn<(key: string) => Promise<string>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    let key = 'a';

    const view = render(<TestHarness deps={[key]} fetch={() => fetch(key)} />);
    key = 'b';
    view.rerender(<TestHarness deps={[key]} fetch={() => fetch(key)} />);

    await act(async () => {
      second.resolve('new');
    });
    expect(screen.getByTestId('data').textContent).toBe('new');
    expect(screen.getByTestId('loading').textContent).toBe('false');

    await act(async () => {
      first.resolve('old');
    });
    expect(screen.getByTestId('data').textContent).toBe('new');
    expect(screen.getByTestId('loading').textContent).toBe('false');
  });

  it('flags error when the latest attempt fails and resets it on the next attempt', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const fetch = vi
      .fn<() => Promise<string>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    render(<TestHarness deps={[]} fetch={() => fetch()} />);

    await act(async () => {
      first.reject(new Error('boom'));
    });
    expect(screen.getByTestId('error').textContent).toBe('true');
    expect(screen.getByTestId('loading').textContent).toBe('false');
    expect(screen.getByTestId('data').textContent).toBe('none');

    fireEvent.click(screen.getByRole('button', { name: 'reload' }));
    expect(screen.getByTestId('error').textContent).toBe('false');
    expect(screen.getByTestId('loading').textContent).toBe('true');

    await act(async () => {
      second.resolve('second');
    });
    expect(screen.getByTestId('error').textContent).toBe('false');
    expect(screen.getByTestId('data').textContent).toBe('second');
  });

  it('keeps previously loaded data when a later attempt fails', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const fetch = vi
      .fn<() => Promise<string>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    render(<TestHarness deps={[]} fetch={() => fetch()} />);
    await act(async () => {
      first.resolve('first');
    });

    fireEvent.click(screen.getByRole('button', { name: 'reload' }));
    await act(async () => {
      second.reject(new Error('boom'));
    });

    expect(screen.getByTestId('data').textContent).toBe('first');
    expect(screen.getByTestId('error').textContent).toBe('true');
    expect(screen.getByTestId('loading').textContent).toBe('false');
  });

  it('reload re-runs the fetch with the same deps', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const fetch = vi
      .fn<() => Promise<string>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    render(<TestHarness deps={[]} fetch={() => fetch()} />);
    await act(async () => {
      first.resolve('first');
    });

    fireEvent.click(screen.getByRole('button', { name: 'reload' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));

    await act(async () => {
      second.resolve('second');
    });
    expect(screen.getByTestId('data').textContent).toBe('second');
  });

  it('does not refetch when only the fetch function identity changes', async () => {
    const fetch = vi.fn<() => Promise<string>>(() => Promise.resolve('first'));
    const view = render(<TestHarness deps={[]} fetch={() => fetch()} />);
    await act(async () => {});
    expect(fetch).toHaveBeenCalledTimes(1);

    view.rerender(<TestHarness deps={[]} fetch={() => fetch()} />);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
