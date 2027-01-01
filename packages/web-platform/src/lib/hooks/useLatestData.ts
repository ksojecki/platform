import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';

interface LatestDataState<T> {
  data: T | null;
  error: boolean;
  /** Load version of the latest attempt that has settled (succeeded or failed). */
  settledVersion: number | null;
}

export interface UseLatestDataResult<T> {
  data: T | null;
  error: boolean;
  loading: boolean;
  reload: () => void;
}

function haveDepsChanged(previous: DependencyList, next: DependencyList): boolean {
  return (
    previous.length !== next.length ||
    next.some((value, index) => !Object.is(value, previous[index]))
  );
}

/** Returns a version that increases when a dependency changes or `bump` is called. */
function useLoadVersion(deps: DependencyList): [number, () => void] {
  const [tracked, setTracked] = useState({ deps, version: 0 });
  if (haveDepsChanged(tracked.deps, deps)) {
    setTracked({ deps, version: tracked.version + 1 });
  }
  const bump = useCallback(() => {
    setTracked((current) => ({ ...current, version: current.version + 1 }));
  }, []);
  return [tracked.version, bump];
}

/**
 * Loads data on mount and whenever `deps` change, keeping only the latest response.
 *
 * - Previously loaded data stays visible while a reload is in flight (it is never reset).
 * - `error` becomes true only when the latest attempt fails and resets on the next attempt.
 * - `loading` is true while the latest attempt is in flight.
 * - `reload()` re-runs the fetch with the current deps.
 * - In-flight responses are invalidated when deps change or the component unmounts.
 * - `fetch` identity changes never re-trigger a load.
 */
export function useLatestData<T>(
  fetch: () => Promise<T>,
  deps: DependencyList,
): UseLatestDataResult<T> {
  const fetchRef = useRef(fetch);
  const requestIdRef = useRef(0);
  const [version, reload] = useLoadVersion(deps);
  const [state, setState] = useState<LatestDataState<T>>({
    data: null,
    error: false,
    settledVersion: null,
  });

  // Keep the latest fetch without re-triggering loads on identity changes.
  // Runs before the load effect below on every commit that re-runs it.
  useEffect(() => {
    fetchRef.current = fetch;
  });

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    fetchRef
      .current()
      .then((result) => {
        if (requestIdRef.current === requestId) {
          setState({ data: result, error: false, settledVersion: version });
        }
        return result;
      })
      .catch(() => {
        if (requestIdRef.current === requestId) {
          setState((current) => ({ ...current, error: true, settledVersion: version }));
        }
      });
    return () => {
      requestIdRef.current += 1;
    };
  }, [version]);

  const loading = state.settledVersion !== version;
  return { data: state.data, error: !loading && state.error, loading, reload };
}
