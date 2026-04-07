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
    const { data, error } = await supabase
      .from("users")
      .select("*")
      .eq("id", userId)
      .single();
    // PGRST116 = "no rows" — usuário autenticado mas sem perfil ainda (onboarding)
    if (error && error.code !== "PGRST116") {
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
    // CRÍTICO: awaita fetchProfile antes de desligar o loading.
    // Sem isso, o routing dispara com profile=null e causa redirect
    // errado para /onboarding mesmo para usuários já cadastrados.
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!mounted) return;
      setSession(session);
      if (session?.user) {
        await fetchProfile(session.user.id);
      }
      if (mounted) setLoading(false);
    });

    // ── Listener de mudanças de auth ──────────────────────────────
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session);
        if (session?.user) {
          fetchProfile(session.user.id);
        } else {
          setProfile(null);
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
