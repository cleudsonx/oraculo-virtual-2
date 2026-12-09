"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { onAuthStateChanged, signInWithPopup, signOut as fbSignOut, type User as FirebaseUser } from "firebase/auth";
import { acceptLgpd, fetchMe } from "@/lib/api";
import { getFirebaseAuth, googleProvider } from "@/lib/firebase";
import type { UserProfile } from "@/lib/types";

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  token: string | null;
  loading: boolean;
  error: string | null;
  impersonateLevel: number | null;
  setImpersonateLevel: (level: number | null) => void;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  confirmLgpd: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [impersonateLevel, setImpersonateLevel] = useState<number | null>(null);

  const loadProfile = useCallback(
    async (fbUser: FirebaseUser, impLevel: number | null) => {
      const idToken = await fbUser.getIdToken();
      setToken(idToken);
      const me = await fetchMe(idToken, impLevel);
      setProfile(me);
      setError(null);
    },
    []
  );

  useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) {
      setLoading(false);
      return;
    }
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) {
        setProfile(null);
        setToken(null);
        setLoading(false);
        return;
      }
      try {
        await loadProfile(fbUser, impersonateLevel);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Erro ao carregar perfil.");
        setProfile(null);
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, [impersonateLevel, loadProfile]);

  const signInWithGoogle = async () => {
    const auth = getFirebaseAuth();
    if (!auth) {
      setError("Firebase não configurado. Defina NEXT_PUBLIC_FIREBASE_* no .env.local.");
      return;
    }
    setError(null);
    await signInWithPopup(auth, googleProvider);
  };

  const signOut = async () => {
    const auth = getFirebaseAuth();
    if (auth) await fbSignOut(auth);
    setImpersonateLevel(null);
    setProfile(null);
    setToken(null);
  };

  const confirmLgpd = async () => {
    if (!token || !firebaseUser) return;
    await acceptLgpd(token);
    await loadProfile(firebaseUser, impersonateLevel);
  };

  const refreshProfile = async () => {
    if (!firebaseUser) return;
    await loadProfile(firebaseUser, impersonateLevel);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        token,
        loading,
        error,
        impersonateLevel,
        setImpersonateLevel,
        signInWithGoogle,
        signOut,
        confirmLgpd,
        refreshProfile,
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
