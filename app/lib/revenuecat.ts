/**
 * VAMFO — RevenueCat SDK init
 * lib/revenuecat.ts
 *
 * Centraliza a inicializacao do react-native-purchases.
 *
 * Decisoes de arquitetura:
 *   • Web nao tem IAP nativo. Toda chamada vira no-op para que o app
 *     continue funcionando no navegador (ex: preview, painel admin).
 *     Quando precisar cobrar no web, plugar Stripe Checkout aqui.
 *
 *   • As chaves publicas do RevenueCat ficam em env. NUNCA hardcoded.
 *     Crie .env (e .env.example) com:
 *       EXPO_PUBLIC_REVENUECAT_IOS_KEY=appl_xxx
 *       EXPO_PUBLIC_REVENUECAT_ANDROID_KEY=goog_xxx
 *
 *   • Identificacao do usuario usa o UUID do Supabase. Isso permite
 *     que o backend (sync_subscription_from_revenuecat RPC) cruze a
 *     compra com a conta correta.
 *
 *   • Idempotente: chamar initRevenueCat() varias vezes nao reinicia
 *     o SDK; apenas garante o login do usuario corrente.
 */

import { Platform } from "react-native";

// Tipo dummy pra web nao quebrar import (typing-only).
type PurchasesModule = typeof import("react-native-purchases").default;

let Purchases: PurchasesModule | null = null;
let configured = false;
let currentUserId: string | null = null;

/** Web-safe: importa o modulo nativo so quando faz sentido. */
function loadPurchases(): PurchasesModule | null {
  if (Platform.OS === "web") return null;
  if (Purchases) return Purchases;
  try {
    // require dinamico evita que o bundler web tente resolver pacote nativo

    const mod = require("react-native-purchases");
    Purchases = mod.default ?? mod;
    return Purchases;
  } catch (err) {
    console.warn("[RevenueCat] modulo nao disponivel:", err);
    return null;
  }
}

/** Chave publica certa pra plataforma corrente. */
function pickApiKey(): string | null {
  if (Platform.OS === "ios") {
    return process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? null;
  }
  if (Platform.OS === "android") {
    return process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? null;
  }
  return null;
}

/**
 * Inicializa o SDK e identifica o usuario.
 * Seguro pra chamar repetidamente.
 *
 * @param userId UUID do usuario (auth.users.id do Supabase)
 */
export async function initRevenueCat(userId: string | null): Promise<void> {
  const Px = loadPurchases();
  if (!Px) return; // web ou modulo nao instalado

  const apiKey = pickApiKey();
  if (!apiKey) {
    console.warn(
      "[RevenueCat] EXPO_PUBLIC_REVENUECAT_*_KEY ausente para",
      Platform.OS,
    );
    return;
  }

  if (!configured) {
    Px.configure({ apiKey, appUserID: userId ?? undefined });
    configured = true;
    currentUserId = userId;
    return;
  }

  // Ja configurado: garante que o usuario logado e o esperado.
  if (userId && userId !== currentUserId) {
    try {
      await Px.logIn(userId);
      currentUserId = userId;
    } catch (err) {
      console.warn("[RevenueCat] logIn falhou:", err);
    }
  }
}

/** Loga out (ao deslogar do app). */
export async function logoutRevenueCat(): Promise<void> {
  const Px = loadPurchases();
  if (!Px || !configured) return;
  try {
    await Px.logOut();
    currentUserId = null;
  } catch {
    // user ja anonimo — ignora
  }
}

/** Acesso ao SDK ja inicializado (ou null em ambientes sem IAP). */
export function getPurchases(): PurchasesModule | null {
  return loadPurchases();
}

export const isRevenueCatAvailable = (): boolean =>
  Platform.OS !== "web" && pickApiKey() !== null;
