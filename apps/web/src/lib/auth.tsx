import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { UserSummary } from "@fieldmark/shared";
import { ApiError, api } from "./api";

interface AuthContextValue {
  user: UserSummary | null;
  initializing: boolean;
  login: (email: string, password: string, remember: boolean) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserSummary | null>(() =>
    api.auth.cachedUser(),
  );
  const [initializing, setInitializing] = useState(true);

  const clearAuth = useCallback(() => {
    api.auth.clearSession();
    setUser(null);
  }, []);

  const logout = useCallback(async () => {
    await api.auth.logout();
    setUser(null);
  }, []);

  useEffect(() => {
    if (!api.auth.hasSession()) {
      setInitializing(false);
      return;
    }
    api.auth
      .me()
      .then((current) => {
        api.auth.cacheUser(current);
        setUser(current);
      })
      .catch((error: unknown) => {
        if (
          error instanceof ApiError &&
          [400, 401, 403].includes(error.status)
        ) {
          clearAuth();
        }
      })
      .finally(() => setInitializing(false));
  }, [clearAuth]);

  useEffect(() => {
    window.addEventListener(api.unauthorizedEvent, clearAuth);
    return () => window.removeEventListener(api.unauthorizedEvent, clearAuth);
  }, [clearAuth]);

  const login = useCallback(
    async (email: string, password: string, remember: boolean) => {
      const result = await api.auth.login(email, password);
      api.auth.persistSession(result, remember);
      setUser(result.user);
    },
    [],
  );

  const value = useMemo(
    () => ({ user, initializing, login, logout }),
    [initializing, login, logout, user],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
