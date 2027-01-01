import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import type { AuthUser } from '@ksojecki/platform-shared/contracts';
import { loadSession, login as loginRequest, logout as logoutRequest } from './authApi';

export type AuthStatus = 'loading' | 'guest' | 'authenticated';

export interface AuthContextValue {
  user: AuthUser | null;
  status: AuthStatus;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

interface AuthContextState extends AuthContextValue {
  updateUser: (updatedUser: AuthUser) => void;
}

const AuthContext = createContext<AuthContextState | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');

  const refreshSession = useCallback(async () => {
    try {
      const session = await loadSession();
      setUser(session.user);
      setStatus('authenticated');
    } catch {
      setUser(null);
      setStatus('guest');
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const login = useCallback(async (email: string, password: string) => {
    const session = await loginRequest({ email, password });
    setUser(session.user);
    setStatus('authenticated');
  }, []);

  const logout = useCallback(async () => {
    await logoutRequest();
    setUser(null);
    setStatus('guest');
  }, []);

  const updateUser = useCallback((updatedUser: AuthUser) => {
    setUser((currentUser) => (currentUser?.id === updatedUser.id ? updatedUser : currentUser));
  }, []);

  const value = useMemo(
    () => ({
      user,
      status,
      login,
      logout,
      refreshSession,
      updateUser,
    }),
    [login, logout, refreshSession, status, updateUser, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function useAuthContext(): AuthContextState {
  const context = useContext(AuthContext);

  if (context === null) {
    throw new Error('useAuth must be used within AuthProvider.');
  }

  return context;
}

export function useAuth(): AuthContextValue {
  return useAuthContext();
}

export function useUpdateAuthUser() {
  return useAuthContext().updateUser;
}
