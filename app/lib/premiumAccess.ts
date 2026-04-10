/**
 * VAMFO — Premium access utilities
 * lib/premiumAccess.ts
 *
 * Camada fina sobre o estado do useRevenueCat para que telas e
 * componentes possam perguntar "esse usuario tem acesso ao recurso X?"
 * sem importar o SDK direto.
 *
 * Combina:
 *   • RevenueCat (entitlement comprado) — fonte mais rapida no mobile
 *   • Backend Supabase (user_subscriptions / get_user_plan)
 *     — fonte autoritativa, util no web e como fallback
 *
 * Ordem de precedencia: RC > Supabase. Se um deles diz "max", e max.
 */

import { supabase } from "./supabase";
import type { RcCustomerInfo } from "../hooks/useRevenueCat";

export type PremiumTier = "free" | "super" | "max";

export type PremiumFeature =
  | "see_who_liked_full"     // Quem me Curtiu (lista completa)
  | "see_who_liked_partial"  // Lista borrada
  | "rewind_free"            // Rewind sem custo de coins
  | "incognito_mode"         // Browse sem aparecer
  | "passport_free"          // Passaporte ilimitado
  | "boost_monthly"          // Boost gratuito recorrente
  | "battle_pass_premium"    // Trato BP premium
  | "ai_personas_premium"    // Personas IA avancadas
  | "monthly_coins_bonus";   // Bonus mensal de coins

/* ─────────────────────────── core ─────────────────────────── */

const TIER_RANK: Record<PremiumTier, number> = {
  free:  0,
  super: 1,
  max:   2,
};

export function tierFromCustomerInfo(ci: RcCustomerInfo | null): PremiumTier {
  if (!ci) return "free";
  if (ci.tier === "max") return "max";
  if (ci.tier === "super") return "super";
  return "free";
}

/**
 * Compara dois tiers e diz se `current` cobre `required`.
 *   max  cobre super, super cobre free.
 */
export function tierCovers(current: PremiumTier, required: PremiumTier): boolean {
  return TIER_RANK[current] >= TIER_RANK[required];
}

/* ─────────────────────────── feature gating ───────────────── */

/**
 * Tier minimo necessario para cada feature premium.
 * Mantenha esta tabela como fonte unica — telas/componentes apenas
 * chamam `featureRequiresTier(feature)` ao inves de hardcodar.
 */
const FEATURE_MIN_TIER: Record<PremiumFeature, PremiumTier> = {
  see_who_liked_partial: "super",  // Super: borrado
  see_who_liked_full:    "max",    // Max:   nitido
  rewind_free:           "super",  // Super: rewind ilimitado de graca
  incognito_mode:        "max",    // Max:   navegacao anonima
  passport_free:         "max",    // Max:   passaporte ilimitado
  boost_monthly:         "super",  // Super: 1 boost gratis/semana
  battle_pass_premium:   "super",  // Super+Max: trato BP premium
  ai_personas_premium:   "max",    // Max:   personas IA avancadas
  monthly_coins_bonus:   "max",    // Max:   50 coins/mes
};

export function featureRequiresTier(feature: PremiumFeature): PremiumTier {
  return FEATURE_MIN_TIER[feature];
}

/**
 * Checagem rapida (sincrona). Use quando ja tem o `customerInfo`
 * em mao (ex: dentro de uma tela que ja roda `useRevenueCat`).
 */
export function checkPremiumAccess(
  feature: PremiumFeature,
  ci: RcCustomerInfo | null,
): boolean {
  return tierCovers(tierFromCustomerInfo(ci), featureRequiresTier(feature));
}

/* ─────────────────────────── async fetch ──────────────────── */

/**
 * Le o plano direto do Supabase (RPC `get_user_plan`).
 * Util pra:
 *   • Fallback no web (sem RevenueCat)
 *   • Background tasks
 *   • Telas que nao querem montar o hook
 *
 * NUNCA bloqueia: em caso de erro retorna 'free' por seguranca
 * (a logica autorizativa vive no backend, isso aqui e UI).
 */
export async function fetchPremiumTier(): Promise<PremiumTier> {
  const { data, error } = await supabase.rpc("get_user_plan");
  if (error || !data) return "free";
  const id = (data as any).id as string;
  if (id === "max") return "max";
  if (id === "super") return "super";
  return "free";
}

/**
 * Versao async do feature check usando Supabase como fonte.
 * Fallback ideal pra ambientes sem RevenueCat.
 */
export async function checkPremiumAccessAsync(
  feature: PremiumFeature,
): Promise<boolean> {
  const tier = await fetchPremiumTier();
  return tierCovers(tier, featureRequiresTier(feature));
}
