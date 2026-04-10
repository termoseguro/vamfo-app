/**
 * VAMFO — useRevenueCat
 * hooks/useRevenueCat.ts
 *
 * Hook React que expoe o estado de assinaturas/IAP do usuario corrente.
 *
 * Responsabilidades:
 *   1. Inicializar o SDK (idempotente) com o user_id do Supabase
 *   2. Buscar Offerings ativas do RevenueCat
 *   3. Manter CustomerInfo em estado e atualizar via listener
 *   4. Expor helpers de compra/restaurar/checagem de entitlement
 *   5. Sincronizar a compra com o backend Supabase via RPC
 *
 * Convencao de Entitlements no painel RevenueCat:
 *   • "super" — concede tudo do plano Super (R$ 29,90 mensal)
 *   • "max"   — concede tudo do plano Max   (R$ 59,90 mensal)
 *
 * Convencao de Offerings:
 *   • Identifier "default" contendo 2 packages (super_monthly, max_monthly)
 *   • Cada package mapeia 1:1 com um produto na App Store / Play Store
 *
 * O preco SEMPRE e lido de package.product.priceString (ja com R$, $ etc.).
 * Nunca renderize um preco hardcoded.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Platform } from "react-native";
import { useAuth } from "../lib/AuthProvider";
import { supabase } from "../lib/supabase";
import {
  getPurchases,
  initRevenueCat,
  isRevenueCatAvailable,
} from "../lib/revenuecat";

/* ─────────────────────────── Tipos ─────────────────────────── */

// Subset do CustomerInfo que usamos. Evita acoplar 100% no SDK.
export type EntitlementTier = "super" | "max" | null;

export type RcCustomerInfo = {
  activeEntitlements: string[];
  tier: EntitlementTier;
  managementURL: string | null;
  expirationByEntitlement: Record<string, string | null>;
};

export type RcPackage = {
  identifier: string;
  planId: "super" | "max";
  title: string;
  description: string;
  priceString: string;       // ← FONTE UNICA do preco exibido
  pricePerMonthString: string; // util pra "R$ 29,90/mes"
  productId: string;
  /** package nativo do SDK (passado pra purchasePackage) */
  raw: any;
};

export type UseRevenueCatState = {
  loading:        boolean;
  available:      boolean;            // false no web ou sem keys
  customerInfo:   RcCustomerInfo | null;
  packages:       RcPackage[];        // ordenado super → max
  superPackage:   RcPackage | null;
  maxPackage:     RcPackage | null;

  isPro:          boolean;             // tier !== null
  hasEntitlement: (tier: "super" | "max") => boolean;

  purchasePackage: (pkg: RcPackage) => Promise<{ ok: true; tier: EntitlementTier } | { ok: false; error: string; cancelled?: boolean }>;
  restorePurchases: () => Promise<{ ok: boolean; error?: string }>;
  refresh: () => Promise<void>;
};

/* ─────────────────────────── Helpers ───────────────────────── */

function entitlementsToTier(active: string[]): EntitlementTier {
  if (active.includes("max")) return "max";
  if (active.includes("super")) return "super";
  return null;
}

function normalizeCustomerInfo(raw: any): RcCustomerInfo {
  const ents = raw?.entitlements?.active ?? {};
  const activeEntitlements = Object.keys(ents);
  const expirationByEntitlement: Record<string, string | null> = {};
  for (const key of activeEntitlements) {
    expirationByEntitlement[key] = ents[key]?.expirationDate ?? null;
  }
  return {
    activeEntitlements,
    tier: entitlementsToTier(activeEntitlements),
    managementURL: raw?.managementURL ?? null,
    expirationByEntitlement,
  };
}

function pickPlanIdFromPackage(pkg: any): "super" | "max" | null {
  // Convencao: identifier do package OU productId comecam com "super" / "max"
  const id = (pkg?.identifier ?? "").toLowerCase();
  const productId = (pkg?.product?.identifier ?? "").toLowerCase();
  if (id.includes("max") || productId.includes("max")) return "max";
  if (id.includes("super") || productId.includes("super")) return "super";
  return null;
}

function normalizePackage(pkg: any): RcPackage | null {
  const planId = pickPlanIdFromPackage(pkg);
  if (!planId) return null;
  return {
    identifier:           pkg.identifier,
    planId,
    title:                pkg.product?.title ?? planId,
    description:          pkg.product?.description ?? "",
    priceString:          pkg.product?.priceString ?? "",
    pricePerMonthString:  pkg.product?.priceString ?? "",
    productId:            pkg.product?.identifier ?? "",
    raw:                  pkg,
  };
}

/* ─────────────────────────── Hook ──────────────────────────── */

export function useRevenueCat(): UseRevenueCatState {
  const { user } = useAuth();

  const [loading,      setLoading]      = useState<boolean>(true);
  const [customerInfo, setCustomerInfo] = useState<RcCustomerInfo | null>(null);
  const [packages,     setPackages]     = useState<RcPackage[]>([]);

  const available = isRevenueCatAvailable();

  /* ── carrega offerings + customer info ── */
  const load = useCallback(async () => {
    if (!available) {
      setLoading(false);
      return;
    }
    const Px = getPurchases();
    if (!Px) { setLoading(false); return; }

    try {
      setLoading(true);
      const offerings = await Px.getOfferings();
      const current   = offerings?.current;
      const list: RcPackage[] = [];
      if (current) {
        for (const pkg of current.availablePackages ?? []) {
          const norm = normalizePackage(pkg);
          if (norm) list.push(norm);
        }
      }
      // Ordena: super primeiro, max depois
      list.sort((a, b) => (a.planId === "super" ? -1 : 1) - (b.planId === "super" ? -1 : 1));
      setPackages(list);

      const ci = await Px.getCustomerInfo();
      setCustomerInfo(normalizeCustomerInfo(ci));
    } catch (err) {
      console.warn("[useRevenueCat] load falhou:", err);
    } finally {
      setLoading(false);
    }
  }, [available]);

  /* ── init + listener ── */
  useEffect(() => {
    if (!available) {
      setLoading(false);
      return;
    }
    let mounted = true;

    (async () => {
      await initRevenueCat(user?.id ?? null);
      if (!mounted) return;
      await load();
    })();

    const Px = getPurchases();
    let unsubscribe: (() => void) | null = null;
    if (Px && typeof Px.addCustomerInfoUpdateListener === "function") {
      const handler = (raw: any) => {
        if (!mounted) return;
        setCustomerInfo(normalizeCustomerInfo(raw));
      };
      Px.addCustomerInfoUpdateListener(handler);
      unsubscribe = () => {
        try { Px.removeCustomerInfoUpdateListener?.(handler); } catch {}
      };
    }

    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, [user?.id, available, load]);

  /* ── compra ── */
  const purchasePackage = useCallback(
    async (pkg: RcPackage) => {
      const Px = getPurchases();
      if (!Px || !available) {
        return { ok: false as const, error: "iap_unavailable" };
      }
      try {
        const res = await Px.purchasePackage(pkg.raw);
        const ci  = normalizeCustomerInfo(res.customerInfo);
        setCustomerInfo(ci);

        // Calcula expiracao do entitlement comprado
        const expIso = ci.expirationByEntitlement[pkg.planId] ?? null;

        // Sincroniza com Supabase: cria user_subscriptions + concede bonus
        const store = Platform.OS === "ios" ? "app_store" : "play_store";
        const { error } = await supabase.rpc("sync_subscription_from_revenuecat", {
          p_plan_id:       pkg.planId,
          p_revenuecat_id: res.transaction?.transactionIdentifier
                            ?? res.productIdentifier
                            ?? `${pkg.planId}-${Date.now()}`,
          p_store:         store,
          p_period_end:    expIso ?? new Date(Date.now() + 30 * 86400_000).toISOString(),
        });
        if (error) {
          console.warn("[useRevenueCat] sync_subscription falhou:", error.message);
        }

        return { ok: true as const, tier: ci.tier };
      } catch (err: any) {
        if (err?.userCancelled) {
          return { ok: false as const, error: "user_cancelled", cancelled: true };
        }
        return { ok: false as const, error: err?.message ?? "purchase_failed" };
      }
    },
    [available],
  );

  /* ── restore ── */
  const restorePurchases = useCallback(async () => {
    const Px = getPurchases();
    if (!Px || !available) return { ok: false, error: "iap_unavailable" };
    try {
      const ci = await Px.restorePurchases();
      setCustomerInfo(normalizeCustomerInfo(ci));
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? "restore_failed" };
    }
  }, [available]);

  /* ── derived ── */
  const isPro          = !!customerInfo?.tier;
  const hasEntitlement = useCallback(
    (tier: "super" | "max"): boolean => {
      if (!customerInfo) return false;
      if (tier === "super") return customerInfo.tier === "super" || customerInfo.tier === "max";
      return customerInfo.tier === "max";
    },
    [customerInfo],
  );

  const superPackage = useMemo(
    () => packages.find((p) => p.planId === "super") ?? null,
    [packages],
  );
  const maxPackage = useMemo(
    () => packages.find((p) => p.planId === "max") ?? null,
    [packages],
  );

  return {
    loading,
    available,
    customerInfo,
    packages,
    superPackage,
    maxPackage,
    isPro,
    hasEntitlement,
    purchasePackage,
    restorePurchases,
    refresh: load,
  };
}
