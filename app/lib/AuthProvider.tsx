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
      // CRÍTICO: NÃO setar profile=null em caso de erro.
      // Se o JWT está expirado (401), PostgREST retorna erro mas o user
      // pode ter perfil. Setar null causaria redirect falso pro onboarding.
      // Mantém o profile anterior (ou null se nunca foi carregado).
      console.error("fetchProfile error:", error.message);
      return;
    }
    setProfile(data ?? null);
  }

  async function refreshProfile() {
    // Busca session direto do SDK em vez de depender do state
    // (que pode estar stale por closure).
    const { data: { session: current } } = await supabase.auth.getSession();
    if (current?.user?.id) {
      await fetchProfile(current.user.id);
    }
  }

  useEffect(() => {
    let mounted = true;

    // ── 1. Bootstrap: getSession() explícito ─────────────────────
    // Padrão canônico do Supabase v2: getSession() primeiro para
    // resolver o estado inicial, depois onAuthStateChange para
    // mudanças subsequentes. getSession() adquire o navigator.lock,
    // faz o refresh se necessário, e resolve. O onAuthStateChange
    // registrado logo após reutiliza o _initialize() já rodado.
    //
    // try-catch-finally OBRIGATÓRIO: se fetchProfile lança exceção
    // (rede caiu, CORS, timeout), o código após o await jamais
    // executa — sem finally, setLoading(false) nunca seria chamado
    // e o app travaria na tela de carregamento pra sempre.
    supabase.auth.getSession()
      .then(async ({ data: { session } }) => {
        if (!mounted) return;
        try {
          if (session?.user) {
            setSession(session);
            await fetchProfile(session.user.id);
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
        // getSession() em si falhou (storage corrompido, SDK bug)
        if (mounted) setLoading(false);
      });

    // ── 2. Listener contínuo ─────────────────────────────────────
    // Cobre SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED, PASSWORD_RECOVERY.
    // NÃO gerencia loading — o bootstrap acima já resolveu.
    // try-catch protege contra exceções em fetchProfile.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (_event, session) => {
        if (!mounted) return;
        try {
          if (session?.user) {
            setSession(session);
            await fetchProfile(session.user.id);
          } else {
            setSession(null);
            setProfile(null);
          }
        } catch (e) {
          console.error("[AuthProvider] auth change error:", e);
        }
      }
    );

    // ── 3. Emergency timeout ─────────────────────────────────────
    // Se TUDO falhar (getSession trava, listener não dispara),
    // força loading=false após 5s. Usuário cai no login como
    // fallback seguro. Nunca mais loading infinito.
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
