import React, { createContext, useContext, useEffect, useState } from "react";
import { Session, User } from "@supabase/supabase-js";
import { supabase } from "./supabase";

export type UserProfile = {
  id: string;
  name: string;
  bio: string | null;
  gender: string;
  preference: string;
  is_verified: boolean;
  aura_score: number;
  is_top_rated: boolean;
  birthday: string | null;
  height_cm: number | null;
  city: string | null;
  job_title: string | null;
  education: string | null;
  looking_for: string | null;
  zodiac: string | null;
  smoking: string | null;
  drinking: string | null;
  exercise: string | null;
  pets: string | null;
  kids: string | null;
  languages: string[];
  interests: string[];
  prompt1_question: string | null;
  prompt1_answer: string | null;
  prompt2_question: string | null;
  prompt2_answer: string | null;
  profile_completion: number;
  is_admin: boolean;
  orientation: string[];
  show_gender: boolean;
  neighborhood: string | null;
  has_completed_tutorial: boolean;
};

type AuthState = {
  session:              Session | null;
  user:                 User | null;
  profile:              UserProfile | null;
  loading:              boolean;
  signUp:               (email: string, password: string, redirectTo?: string) => Promise<{ error: string | null }>;
  signIn:               (email: string, password: string) => Promise<{ error: string | null }>;
  signOut:              () => Promise<void>;
  refreshProfile:       () => Promise<void>;
  sendPasswordReset:    (email: string, redirectTo?: string) => Promise<{ error: string | null }>;
  resendConfirmation:   (email: string, redirectTo?: string) => Promise<{ error: string | null }>;
};

const AuthContext = createContext<AuthState>({} as AuthState);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  // ── Busca profile SEM setar state ────────────────────────────
  // Retorna os dados para que o caller possa setar session+profile
  // no MESMO bloco síncrono (React batching) — evitando estado
  // intermediário inválido (session=ok, profile=null) que causava
  // redirect falso pro onboarding.
  //
  // Retorna undefined em caso de erro (sinal para não tocar no state).
  async function loadProfileData(userId: string): Promise<UserProfile | null | undefined> {
    const { data, error } = await supabase
      .from("users")
      .select("*")
      .eq("id", userId)
      .maybeSingle();
    if (error) {
      console.error("fetchProfile error:", error.message);
      return undefined; // erro → não tocar no state
    }
    return data ?? null; // null = user sem perfil (novo)
  }

  async function refreshProfile() {
    const { data: { session: current } } = await supabase.auth.getSession();
    if (current?.user?.id) {
      const result = await loadProfileData(current.user.id);
      if (result !== undefined) {
        setProfile(result);
      }
    }
  }

  useEffect(() => {
    let mounted = true;

    // ── 1. Bootstrap: getSession() ──────────────────────────────
    //
    // REGRA DE OURO: session e profile DEVEM ser setados no MESMO
    // bloco síncrono. Se setSession dispara ANTES de fetchProfile
    // completar, o routing do _layout.tsx vê session + profile=null
    // e redireciona pro onboarding. Por isso:
    //   1. Carrega a session
    //   2. Carrega o profile (await)
    //   3. Seta AMBOS de uma vez → React 18 batching → 1 render
    //   4. Seta loading=false no finally
    //
    supabase.auth.getSession()
      .then(async ({ data: { session } }) => {
        if (!mounted) return;
        try {
          if (session?.user) {
            const profileData = await loadProfileData(session.user.id);
            if (!mounted) return;
            // ── ATÔMICO: session + profile no mesmo tick ──
            setSession(session);
            if (profileData !== undefined) {
              setProfile(profileData);
            }
          } else {
            setSession(null);
            setProfile(null);
          }
        } catch (e) {
          console.error("[AuthProvider] bootstrap error:", e);
        } finally {
          if (mounted) setLoading(false);
        }
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    // ── 2. Listener contínuo ────────────────────────────────────
    // Cobre SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED, PASSWORD_RECOVERY.
    // Mesma regra: session + profile atômicos.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (_event, newSession) => {
        if (!mounted) return;
        try {
          if (newSession?.user) {
            const profileData = await loadProfileData(newSession.user.id);
            if (!mounted) return;
            // ── ATÔMICO ──
            setSession(newSession);
            if (profileData !== undefined) {
              setProfile(profileData);
            }
          } else {
            setSession(null);
            setProfile(null);
          }
        } catch (e) {
          console.error("[AuthProvider] auth change error:", e);
        }
      }
    );

    // ── 3. Emergency timeout ────────────────────────────────────
    // Se getSession() trava (navigator.locks, rede, SDK bug),
    // força loading=false após 5s. Nunca mais loading infinito.
    const safety = setTimeout(() => {
      if (mounted) {
        console.warn("[AuthProvider] emergency timeout — forcing loading=false");
        setLoading(false);
      }
    }, 5000);

    return () => {
      mounted = false;
      clearTimeout(safety);
      subscription.unsubscribe();
    };
  }, []);

  const signUp = async (email: string, password: string, redirectTo?: string) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
    });
    return { error: error?.message ?? null };
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
  };

  const sendPasswordReset = async (email: string, redirectTo?: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo,
    });
    return { error: error?.message ?? null };
  };

  const resendConfirmation = async (email: string, redirectTo?: string) => {
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
    });
    return { error: error?.message ?? null };
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        loading,
        signUp,
        signIn,
        signOut,
        refreshProfile,
        sendPasswordReset,
        resendConfirmation,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
