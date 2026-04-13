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

    // ── Mecanismo ÚNICO de bootstrap + listener contínuo ─────────
    //
    // POR QUE SÓ onAuthStateChange:
    //   No Supabase v2, getSession() NÃO é um read local. Ele adquire
    //   um navigator.lock interno e tenta refresh do token via rede.
    //   onAuthStateChange(INITIAL_SESSION) TAMBÉM chama getSession()
    //   internamente. Chamar ambos cria LOCK CONTENTION: se o refresh
    //   do token demora (rede lenta, cold start), os dois ficam
    //   bloqueados esperando o lock, e setLoading(false) nunca executa.
    //
    //   Solução: usar APENAS onAuthStateChange. O evento INITIAL_SESSION
    //   dispara automaticamente no setup, faz o refresh, e retorna a
    //   sessão validada. É o mecanismo canônico do Supabase v2.
    //
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (_event, session) => {
        if (!mounted) return;

        if (session?.user) {
          setSession(session);
          await fetchProfile(session.user.id);
        } else {
          setSession(null);
          setProfile(null);
        }
        if (mounted) setLoading(false);
      }
    );

    // ── Safety timeout ───────────────────────────────────────────
    // Se INITIAL_SESSION não resolver em 4s (rede caiu, servidor
    // lento, edge case no SDK), força loading=false para NUNCA
    // travar na tela de carregamento. Usuário cairá no login
    // (fallback seguro para auth state não resolvido).
    const safety = setTimeout(() => {
      if (mounted) {
        console.warn("[AuthProvider] bootstrap timeout — forcing loading=false");
        setLoading(false);
      }
    }, 4000);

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
