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

  async function fetchProfile(userId: string) {
    // maybeSingle() retorna null (sem erro, sem 406) quando não há linha.
    // single() lança PGRST116/406 quando 0 rows — causava ruído nos logs
    // e confusão no diagnóstico.
    const { data, error } = await supabase
      .from("users")
      .select("*")
      .eq("id", userId)
      .maybeSingle();
    if (error) {
      console.error("fetchProfile error:", error.message);
    }
    setProfile(data ?? null);
  }

  async function refreshProfile() {
    if (session?.user?.id) {
      await fetchProfile(session.user.id);
    }
  }

  useEffect(() => {
    let mounted = true;

    // ── Sessão inicial ────────────────────────────────────────────
    // getSession() retorna o cache local — pode ser um token expirado.
    // Por isso, NÃO usamos direto para fetch de perfil. Em vez disso,
    // deixamos o onAuthStateChange (que valida + renova o token) ser
    // a fonte de verdade. Aqui apenas tratamos o caso "sem sessão
    // nenhuma" para desligar o loading rápido.
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!mounted) return;
      if (!session) {
        // Sem sessão no cache → vai pro login, sem esperar listener
        setSession(null);
        setProfile(null);
        setLoading(false);
      }
      // Se há sessão, o onAuthStateChange abaixo vai disparar com
      // o token renovado e cuidar do fetchProfile + setLoading.
    });

    // ── Listener de mudanças de auth ──────────────────────────────
    // Disparado pelo SDK após validar/renovar o token. É a fonte de
    // verdade — cobre: INITIAL_SESSION, TOKEN_REFRESHED, SIGNED_IN,
    // SIGNED_OUT, PASSWORD_RECOVERY.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (_event, session) => {
        if (!mounted) return;

        if (session?.user) {
          setLoading(true);
          setSession(session);
          await fetchProfile(session.user.id);
          if (mounted) setLoading(false);
        } else {
          // Logout, sessão expirada sem refresh, ou token revogado
          setSession(null);
          setProfile(null);
          setLoading(false);
        }
      }
    );

    return () => {
      mounted = false;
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
