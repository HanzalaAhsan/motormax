import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { isApiError } from "@/lib/api";
import { setAuthToken } from "@/lib/authToken";
import { authApi, type LoginPayload, type RegisterPayload, type RegisterResponse } from "@/features/auth/api";
import type { User } from "@/types/api";

interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  canBid: boolean;
  login: (payload: LoginPayload) => Promise<User>;
  logout: () => Promise<void>;
  register: (payload: RegisterPayload) => Promise<RegisterResponse>;
  setUser: (user: User | null) => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AUTH_QUERY_KEY = ["auth", "me"] as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: AUTH_QUERY_KEY,
    queryFn: async () => {
      try {
        return await authApi.me();
      } catch (error) {
        if (isApiError(error) && (error.status === 401 || error.status === 403)) return null;
        throw error;
      }
    },
    retry: false,
    staleTime: 30_000,
  });

  const user = query.data ?? null;

  const setUser = useCallback(
    (next: User | null) => {
      queryClient.setQueryData(AUTH_QUERY_KEY, next);
    },
    [queryClient],
  );

  const login = useCallback(
    async (payload: LoginPayload) => {
      const result = await authApi.login(payload);
      // Store the token fallback before any follow-up requests run.
      setAuthToken(result.token);
      queryClient.setQueryData(AUTH_QUERY_KEY, result.user);
      await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "auth" });
      return result.user;
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    let failure: unknown = null;
    try {
      await authApi.logout();
    } catch (error) {
      failure = error;
    }
    setAuthToken(null);
    // Update the auth query in place BEFORE removing other caches: queryClient.clear()
    // while the auth query is actively observed leaves the mounted useQuery hook
    // showing the previous user until a reload.
    queryClient.setQueryData(AUTH_QUERY_KEY, null);
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "auth" });
    if (failure !== null) {
      const status = isApiError(failure) ? failure.status : 0;
      // 401/403 means the server session is already gone — treat as signed out.
      if (status !== 401 && status !== 403) throw failure;
    }
  }, [queryClient]);

  const register = useCallback((payload: RegisterPayload) => authApi.register(payload), []);

  const refreshUser = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEY });
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading: query.isLoading,
      isAuthenticated: Boolean(user),
      isAdmin: Boolean(user?.is_staff && user.is_active),
      canBid: Boolean(user?.can_bid),
      login,
      logout,
      register,
      setUser,
      refreshUser,
    }),
    [user, query.isLoading, login, logout, register, setUser, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
