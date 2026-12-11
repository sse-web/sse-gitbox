"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { AuthStateResponse } from "@/lib/types";

const VISIBILITY_REFRESH_MIN_INTERVAL_MS = 60_000;

interface AuthContextValue {
  auth: AuthStateResponse | null;
  loading: boolean;
  refreshAuth: () => Promise<AuthStateResponse | null>;
  logout: (target?: "all" | "github") => Promise<void>;
}

const AuthCtx = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [auth, setAuth] = useState<AuthStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const ssoTriggeredRef = useRef(false);
  const inflightRef = useRef<Promise<AuthStateResponse | null> | null>(null);
  const lastFetchedAtRef = useRef<number>(0);

  const refreshAuth = useCallback(async (): Promise<AuthStateResponse | null> => {
    if (inflightRef.current) {
      return inflightRef.current;
    }

    const promise = (async () => {
    try {
      const res = await fetch("/api/auth/me", {
        cache: "no-store",
        credentials: "include",
      });
      if (!res.ok) return null;
      const data = (await res.json()) as AuthStateResponse;
      lastFetchedAtRef.current = Date.now();
      setAuth(data);

      // Automatic silent SSO login: if not signed in yet, SSE OAuth is active,
      // and we haven't checked in this browser session, silently check SSE Accounts!
      if (
        !data.loggedIn &&
        data.autoSsoEligible &&
        !ssoTriggeredRef.current &&
        typeof window !== "undefined" &&
        !window.location.pathname.startsWith("/sign-in")
      ) {
        const alreadyTried = window.sessionStorage.getItem(
          "sse_gitbox_auto_sso_tried"
        );
        if (!alreadyTried) {
          ssoTriggeredRef.current = true;
          window.sessionStorage.setItem("sse_gitbox_auto_sso_tried", "1");
          const currentPath = `${window.location.pathname}${window.location.search}`;
          window.location.replace(
            `/api/auth/sse/login?silent=1&next=${encodeURIComponent(currentPath)}`
          );
          return data;
        }
      }

      if (data.loggedIn && typeof window !== "undefined") {
        window.sessionStorage.removeItem("sse_gitbox_auto_sso_tried");
      }

      return data;
    } catch {
      return null;
    } finally {
      setLoading(false);
      inflightRef.current = null;
    }
    })();

    inflightRef.current = promise;
    return promise;
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  useEffect(() => {
    function onVisible() {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastFetchedAtRef.current >= VISIBILITY_REFRESH_MIN_INTERVAL_MS
      ) {
        void refreshAuth();
      }
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refreshAuth]);

  const logout = useCallback(
    async (target: "all" | "github" = "all") => {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target }),
      }).catch(() => {});
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem("sse_gitbox_auto_sso_tried", "1");
      }
      await refreshAuth();
    },
    [refreshAuth]
  );

  return (
    <AuthCtx.Provider value={{ auth, loading, refreshAuth, logout }}>
      {children}
    </AuthCtx.Provider>
  );
}

export function useGitBoxAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error("useGitBoxAuth must be used within AuthProvider");
  return ctx;
}
