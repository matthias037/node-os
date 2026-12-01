"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import * as frappe from "@/lib/frappe";
import type { LoginResult } from "@/lib/frappe";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface AuthContextValue {
  status: AuthStatus;
  /** Frappe user id (an email), or null when signed out. */
  user: string | null;
  fullName: string | null;
  signIn: (email: string, password: string) => Promise<LoginResult>;
  signOut: () => Promise<void>;
  /** Après un changement de nom depuis « Mon profil » : l'en-tête suit sans rechargement. */
  renommer: (fullName: string) => void;
  /**
   * La version de la photo de profil : `""` tant qu'on ne sait pas (l'image se
   * demande, et les initiales restent si elle manque), `null` quand on sait
   * qu'il n'y en a pas, sinon l'instant du dernier changement.
   */
  photoVersion: string | null;
  changerPhoto: (version: string | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<string | null>(null);
  const [fullName, setFullName] = useState<string | null>(null);
  const [photoVersion, setPhotoVersion] = useState<string | null>("");

  // Resume an existing Frappe session instead of asking for the password again.
  useEffect(() => {
    let cancelled = false;

    frappe
      .getLoggedUser()
      .then((loggedUser) => {
        if (cancelled) return;
        if (!loggedUser) frappe.clearSessionCookies();
        setUser(loggedUser);
        setStatus(loggedUser ? "authenticated" : "unauthenticated");
        // Free: Frappe already put the display name in a cookie at login.
        if (loggedUser) setFullName(frappe.getFullName());
      })
      .catch(() => {
        if (cancelled) return;
        frappe.clearSessionCookies();
        setUser(null);
        setStatus("unauthenticated");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await frappe.login(email, password);
    // `result.user` plutôt que l'e-mail saisi : Frappe accepte aussi un
    // identifiant sans arobase (le compte `Administrator`), et c'est la valeur
    // normalisée qui doit servir d'identité.
    setUser(result.user ?? email);
    setFullName(result.fullName ?? null);
    setStatus("authenticated");
    // Rendu à l'appelant : lui seul sait d'où part la navigation.
    return result;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await frappe.logout();
    } finally {
      // Drop local state even if the round-trip failed, then do a full reload
      // so the proxy re-evaluates the (now cleared) session cookie.
      setUser(null);
      setFullName(null);
      setStatus("unauthenticated");
      window.location.assign("/login");
    }
  }, []);

  // Le nom vit dans un cookie posé par Frappe à la connexion ; on le réécrit
  // pour qu'un rechargement garde le nouveau nom sans attendre la prochaine
  // connexion. Même forme que Frappe : encodé, entre guillemets.
  const renommer = useCallback((nouveau: string) => {
    setFullName(nouveau);
    if (typeof document !== "undefined") {
      document.cookie = `full_name=${encodeURIComponent(`"${nouveau}"`)}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
    }
  }, []);

  const changerPhoto = useCallback((version: string | null) => setPhotoVersion(version), []);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, fullName, signIn, signOut, renommer, photoVersion, changerPhoto }),
    [status, user, fullName, signIn, signOut, renommer, photoVersion, changerPhoto],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth doit être utilisé à l'intérieur de <AuthProvider>");
  }
  return context;
}
