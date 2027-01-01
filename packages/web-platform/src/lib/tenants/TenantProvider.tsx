import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { TENANT_ERROR_CODES, type TenantSummary } from '@ksojecki/platform-shared/contracts';
import { useAuth } from '../auth/AuthProvider';
import { isHttpError } from '../http';
import { createTenantRequest, listTenants } from './tenantsApi';

export type TenantStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface TenantContextValue {
  tenants: TenantSummary[];
  activeTenant: TenantSummary | null;
  status: TenantStatus;
  error: string | null;
  revokedSpaceName: string | null;
  dismissRevokedNotice: () => void;
  selectTenant: (tenantId: string) => void;
  refreshTenants: (preferredTenantId?: string) => Promise<TenantSummary[]>;
  createTenant: (name: string) => Promise<TenantSummary>;
  handleTenantError: (error: unknown) => boolean;
}

interface TenantState {
  ownerUserId: string | null;
  tenants: TenantSummary[];
  activeTenantId: string | null;
  status: TenantStatus;
  error: string | null;
  revokedSpaceName: string | null;
}

const EMPTY_STATE: TenantState = {
  ownerUserId: null,
  tenants: [],
  activeTenantId: null,
  status: 'idle',
  error: null,
  revokedSpaceName: null,
};

const LOADING_STATE: TenantState = { ...EMPTY_STATE, status: 'loading' };
const STORAGE_PREFIX = 'platform.activeTenant.';
const TenantContext = createContext<TenantContextValue | null>(null);

function readStoredTenantId(userId: string): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
  } catch {
    return null;
  }
}

export function rememberActiveTenantId(userId: string, tenantId: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, tenantId);
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

function resolveActiveTenantId(
  tenants: TenantSummary[],
  candidates: Array<string | null | undefined>,
): string | null {
  for (const candidate of candidates) {
    if (candidate && tenants.some((tenant) => tenant.id === candidate)) {
      return candidate;
    }
  }
  const personal = tenants.find((tenant) => tenant.kind === 'personal');
  return personal?.id ?? tenants[0]?.id ?? null;
}

function applyFetchedTenants(
  prev: TenantState,
  userId: string,
  fetched: TenantSummary[],
  preferredTenantId: string | undefined,
): TenantState {
  const nextId = resolveActiveTenantId(fetched, [
    preferredTenantId,
    prev.ownerUserId === userId ? prev.activeTenantId : null,
    readStoredTenantId(userId),
  ]);
  if (nextId !== null) {
    rememberActiveTenantId(userId, nextId);
  }
  return {
    ...prev,
    ownerUserId: userId,
    tenants: fetched,
    activeTenantId: nextId,
    status: 'ready',
    error: null,
  };
}

function useTenantLoader(
  authStatus: string,
  userId: string | null,
  setState: Dispatch<SetStateAction<TenantState>>,
) {
  const requestSeq = useRef(0);

  const loadTenants = useCallback(
    async (preferredTenantId?: string): Promise<TenantSummary[]> => {
      if (authStatus !== 'authenticated' || userId === null) {
        return [];
      }
      const seq = ++requestSeq.current;
      try {
        const response = await listTenants();
        if (seq === requestSeq.current) {
          setState((prev) =>
            applyFetchedTenants(prev, userId, response.tenants, preferredTenantId),
          );
        }
        return response.tenants;
      } catch (err) {
        if (seq === requestSeq.current) {
          const message = err instanceof Error ? err.message : 'Could not load spaces.';
          setState((prev) => ({ ...prev, ownerUserId: userId, status: 'error', error: message }));
        }
        return [];
      }
    },
    [authStatus, userId, setState],
  );

  useEffect(() => {
    if (authStatus !== 'authenticated' || userId === null) {
      return undefined;
    }
    let active = true;
    void listTenants()
      .then((response) => {
        if (active) {
          setState((prev) => applyFetchedTenants(prev, userId, response.tenants, undefined));
        }
        return response;
      })
      .catch((err: unknown) => {
        if (active) {
          const message = err instanceof Error ? err.message : 'Could not load spaces.';
          setState((prev) => ({ ...prev, ownerUserId: userId, status: 'error', error: message }));
        }
      });
    return () => {
      active = false;
    };
  }, [authStatus, userId, setState]);

  return loadTenants;
}

function useTenantActions(
  authStatus: string,
  userId: string | null,
  state: TenantState,
  setState: Dispatch<SetStateAction<TenantState>>,
) {
  const stateRef = useRef(state);
  const loadTenants = useTenantLoader(authStatus, userId, setState);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const selectTenant = useCallback(
    (tenantId: string) => {
      if (!stateRef.current.tenants.some((tenant) => tenant.id === tenantId)) {
        return;
      }
      if (userId !== null) {
        rememberActiveTenantId(userId, tenantId);
      }
      setState((prev) => ({ ...prev, activeTenantId: tenantId, revokedSpaceName: null }));
    },
    [userId, setState],
  );

  const createTenant = useCallback(
    async (name: string): Promise<TenantSummary> => {
      const created = await createTenantRequest({ name });
      await loadTenants(created.id);
      return created;
    },
    [loadTenants],
  );

  const handleTenantError = useCallback(
    (err: unknown): boolean => {
      if (!isHttpError(err) || err.status !== 403 || err.code !== TENANT_ERROR_CODES.accessDenied) {
        return false;
      }
      const snapshot = stateRef.current;
      const previous = snapshot.tenants.find((t) => t.id === snapshot.activeTenantId);
      const personal = snapshot.tenants.find((t) => t.kind === 'personal');
      setState((prev) => ({ ...prev, revokedSpaceName: previous?.name ?? '' }));
      void loadTenants(personal?.id);
      return true;
    },
    [loadTenants, setState],
  );

  const dismissRevokedNotice = useCallback(() => {
    setState((prev) => ({ ...prev, revokedSpaceName: null }));
  }, [setState]);

  return useMemo(
    () => ({
      selectTenant,
      refreshTenants: loadTenants,
      createTenant,
      handleTenantError,
      dismissRevokedNotice,
    }),
    [selectTenant, loadTenants, createTenant, handleTenantError, dismissRevokedNotice],
  );
}

export function TenantProvider({ children }: { children: ReactNode }) {
  const { status: authStatus, user } = useAuth();
  const [state, setState] = useState<TenantState>(EMPTY_STATE);
  const userId = user?.id ?? null;
  const actions = useTenantActions(authStatus, userId, state, setState);

  const visibleState = useMemo(() => {
    if (authStatus !== 'authenticated' || userId === null) {
      return EMPTY_STATE;
    }
    return state.ownerUserId === userId ? state : LOADING_STATE;
  }, [authStatus, userId, state]);

  const activeTenant = useMemo(
    () => visibleState.tenants.find((tenant) => tenant.id === visibleState.activeTenantId) ?? null,
    [visibleState.tenants, visibleState.activeTenantId],
  );

  const value = useMemo<TenantContextValue>(
    () => ({
      tenants: visibleState.tenants,
      activeTenant,
      status: visibleState.status,
      error: visibleState.error,
      revokedSpaceName: visibleState.revokedSpaceName,
      ...actions,
    }),
    [visibleState, activeTenant, actions],
  );

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}

export function useOptionalTenant(): TenantContextValue | null {
  return useContext(TenantContext);
}

export function useTenant(): TenantContextValue {
  const context = useContext(TenantContext);
  if (context === null) {
    throw new Error('useTenant must be used within a TenantProvider.');
  }
  return context;
}
