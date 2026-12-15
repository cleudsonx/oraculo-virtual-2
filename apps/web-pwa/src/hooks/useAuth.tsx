"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { onIdTokenChanged, signInWithPopup, signOut as fbSignOut, type User as FirebaseUser } from "firebase/auth";
import { acceptLgpd, fetchMe, setTokenRefresher } from "@/lib/api";
import { getFirebaseAuth, googleProvider } from "@/lib/firebase";
import type { UserProfile } from "@/lib/types";

const IS_DEMO_MODE =
  process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_DEMO_MODE === "true";

const DEMO_TOKEN_KEY = "acervo_demo_token";

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  token: string | null;
  loading: boolean;
  error: string | null;
  demoEnabled: boolean;
  impersonateLevel: number | null;
  setImpersonateLevel: (level: number | null) => void;
  signInWithGoogle: () => Promise<void>;
  signInDemo: (role: "admin" | "geral") => Promise<void>;
  signOut: () => Promise<void>;
  confirmLgpd: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  getFreshToken: (forceRefresh?: boolean) => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [impersonateLevel, setImpersonateLevel] = useState<number | null>(null);

  const loadWithToken = useCallback(
    async (idToken: string, impLevel: number | null) => {
      setToken(idToken);
      const me = await fetchMe(idToken, impLevel);
      setProfile(me);
      setError(null);
    },
    []
  );

  useEffect(() => {
    if (IS_DEMO_MODE && typeof window !== "undefined") {
      const savedDemo = window.sessionStorage.getItem(DEMO_TOKEN_KEY);
      if (savedDemo) {
        loadWithToken(savedDemo, impersonateLevel)
          .catch((err) => {
            setError(err instanceof Error ? err.message : "Erro ao carregar demo.");
            setProfile(null);
          })
          .finally(() => setLoading(false));
        return;
      }
    }

    const auth = getFirebaseAuth();
    if (!auth) {
      setLoading(false);
      return;
    }
    const unsub = onIdTokenChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) {
        setProfile(null);
        setToken(null);
        setLoading(false);
        return;
      }
      try {
        const idToken = await fbUser.getIdToken();
        await loadWithToken(idToken, impersonateLevel);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Erro ao carregar perfil.");
        setProfile(null);
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, [impersonateLevel, loadWithToken]);

  const signInWithGoogle = async () => {
    const auth = getFirebaseAuth();
    if (!auth) {
      setError("Firebase não configurado. Use o Modo Demo Local ou defina NEXT_PUBLIC_FIREBASE_* no .env.local.");
      return;
    }
    setError(null);
    await signInWithPopup(auth, googleProvider);
  };

  const signInDemo = async (role: "admin" | "geral") => {
    if (!IS_DEMO_MODE) return;
    const demoToken =
      role === "admin"
        ? "test:uid-demo-admin:admin@acervovivo.local:Admin Demo"
        : "test:uid-demo-geral:visitante@acervovivo.local:Visitante Demo";
    window.sessionStorage.setItem(DEMO_TOKEN_KEY, demoToken);
    setLoading(true);
    try {
      await loadWithToken(demoToken, impersonateLevel);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro no Modo Demo.");
    } finally {
      setLoading(false);
    }
  };

  const signOut = async () => {
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(DEMO_TOKEN_KEY);
    }
    const auth = getFirebaseAuth();
    if (auth) await fbSignOut(auth);
    setImpersonateLevel(null);
    setProfile(null);
    setToken(null);
  };

  const confirmLgpd = async () => {
    if (!token) return;
    await acceptLgpd(token);
    await loadWithToken(token, impersonateLevel);
  };

  const refreshProfile = async () => {
    if (token) {
      await loadWithToken(token, impersonateLevel);
    } else if (firebaseUser) {
      const idToken = await firebaseUser.getIdToken();
      await loadWithToken(idToken, impersonateLevel);
    }
  };

  const getFreshToken = useCallback(
    async (forceRefresh = false): Promise<string | null> => {
      const currentUser = getFirebaseAuth()?.currentUser ?? firebaseUser;
      if (currentUser) {
        const fresh = await currentUser.getIdToken(Boolean(forceRefresh));
        setToken(fresh);
        return fresh;
      }
      return token;
    },
    [firebaseUser, token]
  );

  useEffect(() => {
    setTokenRefresher(getFreshToken);
    return () => setTokenRefresher(null);
  }, [getFreshToken]);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        token,
        loading,
        error,
        demoEnabled: IS_DEMO_MODE,
        impersonateLevel,
        setImpersonateLevel,
        signInWithGoogle,
        signInDemo,
        signOut,
        confirmLgpd,
        refreshProfile,
        getFreshToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth deve ser usado dentro de AuthProvider.");
  return ctx;
}
