import React, { createContext, useContext, useEffect, useState } from "react";
import { Platform } from "react-native";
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
  prompt3_question: string | null;
  prompt3_answer: string | null;
  music_track: string | null;
  music_artist: string | null;
  music_artwork_url: string | null;
  music_preview_url: string | null;
  profile_completion: number;
  is_admin: boolean;
  orientation: string[];
  show_gender: boolean;
  neighborhood: string | null;
  has_completed_tutorial: boolean;
  last_seen_at: string | null;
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
  // Retorna undefined em caso de erro/timeout (sinal para não tocar no state).
  // Timeout de 8s: tolerante a redes lentas, cold start do Supabase e
  // reload do PostgREST após NOTIFY de migrations recentes.
  async function loadProfileData(userId: string): Promise<UserProfile | null | undefined> {
    const query = supabase
      .from("users")
      .select("*")
      .eq("id", userId)
      .maybeSingle();
    const timeout = new Promise<{ data: null; error: { message: string } }>((resolve) =>
      setTimeout(() => resolve({ data: null, error: { message: "profile_fetch_timeout_8s" } }), 8000)
    );
    const { data, error } = await Promise.race([query, timeout]);
    if (error) {
      // warn em vez de error — é fallback gracioso, não fatal.
      console.warn("[AuthProvider] profile fetch fallback:", error.message);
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
    // Declarado antes do bootstrap para poder ser CANCELADO quando ele
    // termina. Antes o timer só era limpo no unmount, então o aviso
    // "emergency timeout" aparecia em TODO boot saudável, aos 10s —
    // ruído que mascarava travamentos de verdade.
    let safety: ReturnType<typeof setTimeout>;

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
          clearTimeout(safety);          // boot concluiu: desarma o alarme
          if (mounted) setLoading(false);
        }
      })
      .catch(() => {
        clearTimeout(safety);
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
    // Se getSession() trava (rede, SDK bug), força loading=false
    // após 10s. Alinhado com o loadProfileData timeout (8s) + folga.
    // Combinado com o lock no-op no web (supabase.ts), esse fallback
    // raramente dispara — mas garante UX nunca presa.
    safety = setTimeout(() => {
      if (mounted) {
        console.warn("[AuthProvider] emergency timeout — forcing loading=false");
        setLoading(false);
      }
    }, 10000);

    return () => {
      mounted = false;
      clearTimeout(safety);
      subscription.unsubscribe();
    };
  }, []);

  // ── Web: recuperação pós-hibernação da aba ──────────────────
  // Timers do browser são estrangulados em aba inativa → o auto
  // refresh do token não roda e ele expira. Ao voltar, forçamos
  // um getSession() (que renova se preciso) para a primeira ação
  // do usuário não morrer num 401. Com o fetch-timeout do client,
  // mesmo uma conexão morta se resolve em segundos.
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        supabase.auth.getSession().catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // ── Presence heartbeat ──────────────────────────────────────
  // A cada 60s (e imediatamente no mount), bate na RPC touch_last_seen
  // pra marcar o usuário como "online". Falha silenciosamente se a
  // migration 050 ainda não foi aplicada — assim não quebra o boot.
  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) return;

    let cancelled = false;
    async function ping() {
      try {
        await supabase.rpc("touch_last_seen");
      } catch {
        // migration 050 não aplicada — ignora
      }
    }

    ping();
    const id = setInterval(() => {
      if (!cancelled) ping();
    }, 60_000);

    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [session?.user?.id]);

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
