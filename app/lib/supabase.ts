import "react-native-url-polyfill/auto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { Platform } from "react-native";

const supabaseUrl     = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

// No web o supabase-js default usa navigator.locks para serializar
// refresh entre abas. Se uma aba/service worker morre sem liberar o
// lock, getSession() trava indefinidamente — usuário fica preso na
// tela de loading até limpar cache. Substituímos por no-op: uma aba
// única gerencia a própria sessão sem lock distribuído.
// Ref: https://github.com/supabase/supabase-js/issues/936
const noopLock = async <R>(_name: string, _acquireTimeout: number, fn: () => Promise<R>): Promise<R> => fn();

// ── Fetch com timeout (anti "carregamento eterno") ────────────
// O supabase-js NÃO tem timeout de rede: uma conexão que morreu
// durante a hibernação da aba (F5 após muito tempo parado) fica
// pendurada para sempre e trava getSession()/queries. Com timeout,
// o hang vira erro em 30s e os caminhos resilientes do app
// (emergency timeout do AuthProvider, fallbacks de RPC) assumem.
// Se o caller já passa um AbortSignal próprio, respeitamos o dele.
const FETCH_TIMEOUT_MS = 30_000;
const fetchWithTimeout: typeof fetch = (input: any, init?: any) => {
  if (init?.signal) return fetch(input, init);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  return fetch(input, { ...init, signal: controller.signal }).finally(() =>
    clearTimeout(timer)
  );
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: { fetch: fetchWithTimeout },
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    // Web: detecta automaticamente o ?code= do link de email (confirmação e reset)
    // Mobile: deep links são tratados pela Linking API do Expo
    detectSessionInUrl: Platform.OS === "web",
    lock: Platform.OS === "web" ? noopLock : undefined,
  },
});
