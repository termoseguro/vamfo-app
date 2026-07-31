/**
 * VAMFO — Paywall (RevenueCat dinamico)
 * app/paywall.tsx
 *
 * Tela unica de monetizacao do app. Substitui a versao "loja de coins"
 * anterior por uma estrutura focada em ASSINATURAS (Super/Max), com
 * estilo dark sofisticado e precificacao 100% dinamica via RevenueCat.
 *
 * Arquitetura:
 *   1. useRevenueCat() expoe `superPackage` e `maxPackage` ja normalizados
 *   2. NUNCA hardcoded de preco — sempre `pkg.priceString`
 *   3. Switcher pra alternar Super | Max com beneficios proprios
 *   4. Botao CTA: "Assinar [Plano] por [Preco]"
 *   5. Apos compra: o hook ja sincroniza com Supabase via RPC
 *      sync_subscription_from_revenuecat e concede o bonus mensal
 *
 * Fluxo de uso:
 *   • Acionado por feature gate (ex: "Quem me Curtiu" no Max)
 *   • Acionado por insufficient_coins (mostra aviso pra avaliar Super
 *     que da bonus mensal)
 *   • Acionado pelo botao "Assinar" no menu/perfil
 *
 * Query params suportados:
 *   ?reason=lock|insufficient_coins|cta
 *   &tier=super|max     (pre-seleciona o plano no switcher)
 *   &required=N         (apenas pra mostrar quanto faltou em coins)
 *
 * Nota sobre web: no browser o RevenueCat fica indisponivel.
 * Mostramos um aviso com instrucao de baixar o app — futura integracao
 * Stripe Checkout entraria aqui.
 */

import { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "../lib/AuthProvider";
import { supabase } from "../lib/supabase";
import { useRevenueCat, type RcPackage } from "../hooks/useRevenueCat";
import PressableScale from "../components/PressableScale";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";

/* ─────────────────────────── plano → beneficios ─────────────── */

type PlanCopy = {
  tagline:  string;
  benefits: string[];
};

const PLAN_COPY: Record<"super" | "max", PlanCopy> = {
  super: {
    tagline: "Para quem quer aparecer mais e ter mais matches.",
    benefits: [
      "Likes ilimitados — sem limite diario",
      "Voltar atras de graca (Rewind)",
      "1 Boost gratuito por semana",
      "Veja quem te curtiu (lista borrada)",
      "Personas IA: a02 desbloqueada",
      "Trato (Battle Pass) Premium",
    ],
  },
  max: {
    tagline: "Acesso completo. Tudo do Super + recursos exclusivos.",
    benefits: [
      "Tudo do Super, incluido",
      "Quem me Curtiu — lista nitida e completa",
      "Modo Incognito — navegue sem aparecer",
      "Passaporte sem limites — qualquer cidade",
      "3 Boosts gratuitos por semana",
      "+50 Vamfo Coins toda semana",
      "Personas IA: a01, a02, a03",
    ],
  },
};

const REASON_TITLE: Record<string, { title: string; sub: string }> = {
  lock: {
    title: "Recurso exclusivo dos planos Vamfo",
    sub:   "Voce esta a um clique de destravar tudo.",
  },
  insufficient_coins: {
    title: "Sem coins suficientes",
    sub:   "Assine um plano e ganhe bonus mensal de coins automaticamente.",
  },
  boost: {
    title: "Apareca no topo do feed",
    sub:   "Boosts ilimitados ou bonus mensal no plano Vamfo.",
  },
  passport: {
    title: "Conheca pessoas em qualquer cidade",
    sub:   "Passaporte sem limites no plano Max.",
  },
  rewind: {
    title: "Voltou atras sem querer?",
    sub:   "Rewind ilimitado ja vem com o plano Super.",
  },
  default: {
    title: "Eleve sua experiencia VAMFO",
    sub:   "Likes ilimitados, Boosts, Passaporte e mais.",
  },
};

/* Copy especifica de cada persona IA — quando feature=ai_persona_XX.
 * Fase 7: sem nomes humanos hardcoded — usa arquétipo. */
const AI_PERSONA_COPY: Record<
  string,
  { title: string; sub: string; tier: "super" | "max" }
> = {
  a02: {
    title: "A Parceira te espera 💜",
    sub:   "Sua companheira virtual pra planejar o proximo encontro — disponivel no Super.",
    tier:  "super",
  },
  a03: {
    title: "A Ousada ta chamando 🔥",
    sub:   "Conversas sem filtro no lounge VAMFO. So no plano Max.",
    tier:  "max",
  },
};

/* ─────────────────────────── component ─────────────────────── */

export default function Paywall() {
  const { user } = useAuth();
  const router   = useRouter();
  const params   = useLocalSearchParams<{
    reason?:    string;
    tier?:      string;
    required?:  string;
    feature?:   string;
  }>();

  const rc = useRevenueCat();

  // Feature override: quando feature=ai_persona_XX, usamos copy e tier especificos
  const aiPersonaMatch = params.feature?.match(/^ai_persona_(a\d{2})$/);
  const aiPersonaSlug  = aiPersonaMatch?.[1];
  const aiPersonaCopy  = aiPersonaSlug ? AI_PERSONA_COPY[aiPersonaSlug] : null;

  const [selected, setSelected] = useState<"super" | "max">(
    aiPersonaCopy?.tier ?? (params.tier as "super" | "max") ?? "super",
  );
  const [purchasing, setPurchasing] = useState(false);
  const [coinsBalance, setCoinsBalance] = useState<number | null>(null);

  /* ── side: carrega saldo (so pra mostrar quando reason=insufficient_coins) ── */
  useEffect(() => {
    if (!user) return;
    supabase
      .from("wallet")
      .select("vamfo_coins_balance")
      .eq("user_id", user.id)
      .single()
      .then(({ data }) => setCoinsBalance(data?.vamfo_coins_balance ?? 0));
  }, [user]);

  const reasonKey = (params.reason ?? "default") as keyof typeof REASON_TITLE;
  const reason    = aiPersonaCopy
    ? { title: aiPersonaCopy.title, sub: aiPersonaCopy.sub }
    : (REASON_TITLE[reasonKey] ?? REASON_TITLE.default);
  const required  = params.required ? Number(params.required) : null;

  const selectedPackage: RcPackage | null = useMemo(() => {
    if (selected === "super") return rc.superPackage;
    return rc.maxPackage;
  }, [selected, rc.superPackage, rc.maxPackage]);

  const copy = PLAN_COPY[selected];

  /* ── compra ── */
  async function handleSubscribe() {
    if (!selectedPackage) {
      Alert.alert("Indisponivel", "Pacote nao encontrado. Tente novamente em instantes.");
      return;
    }
    setPurchasing(true);
    const res = await rc.purchasePackage(selectedPackage);
    setPurchasing(false);

    if (res.ok) {
      Alert.alert(
        "Compra concluida!",
        `Bem-vindo ao plano ${selected === "max" ? "VAMFO Max" : "VAMFO Super"}. Aproveite!`,
        [{ text: "Continuar", onPress: () => router.back() }],
      );
      return;
    }

    if (res.cancelled) return; // user cancelou — sem alerta

    Alert.alert(
      "Nao foi possivel concluir",
      res.error === "iap_unavailable"
        ? "Compras dentro do app nao estao disponiveis nessa plataforma."
        : "Tente novamente. Se o problema persistir, fale com o suporte.",
    );
  }

  async function handleRestore() {
    const res = await rc.restorePurchases();
    Alert.alert(
      res.ok ? "Compras restauradas" : "Nao restaurado",
      res.ok
        ? "Se voce ja tinha uma assinatura, ela foi reativada."
        : "Nada pra restaurar nesta conta.",
    );
  }

  /* ── loading ── */
  if (rc.loading && rc.available) {
    return (
      <View style={styles.loadingRoot}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.loadingText}>Carregando planos...</Text>
      </View>
    );
  }

  /* ── ja e premium ── */
  if (rc.isPro) {
    return (
      <View style={styles.root}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.header}>
            <PressableScale style={styles.closeBtn} onPress={() => router.back()}>
              <Text style={styles.closeBtnText}>X</Text>
            </PressableScale>
            <Text style={styles.eyebrow}>VAMFO {rc.customerInfo?.tier?.toUpperCase()}</Text>
            <Text style={styles.title}>Voce ja e Premium</Text>
            <Text style={styles.subtitle}>
              Sua assinatura esta ativa. Aproveite todos os recursos.
            </Text>
          </View>
        </ScrollView>
      </View>
    );
  }

  /* ── render ── */
  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* ── header ── */}
        <View style={styles.header}>
          <PressableScale style={styles.closeBtn} onPress={() => router.back()}>
            <Text style={styles.closeBtnText}>X</Text>
          </PressableScale>
          <Text style={styles.eyebrow}>VAMFO PREMIUM</Text>
          <Text style={styles.title}>{reason.title}</Text>
          <Text style={styles.subtitle}>{reason.sub}</Text>

          {required !== null && coinsBalance !== null && (
            <View style={styles.coinsRow}>
              <Text style={styles.coinsRowLabel}>Saldo:</Text>
              <Text style={styles.coinsRowValue}>{coinsBalance} coins</Text>
              <Text style={styles.coinsRowSep}>|</Text>
              <Text style={styles.coinsRowLabel}>Necessario:</Text>
              <Text style={[styles.coinsRowValue, { color: COLORS.error }]}>
                {required} coins
              </Text>
            </View>
          )}

          {/* Faltou coins? A loja resolve na hora (sem assinar nada) */}
          {reasonKey === "insufficient_coins" && (
            <Pressable
              style={styles.buyCoinsBtn}
              onPress={() => router.push("/coins" as any)}
            >
              <Text style={styles.buyCoinsIcon}>🪙</Text>
              <Text style={styles.buyCoinsText}>Comprar coins avulsas</Text>
            </Pressable>
          )}
        </View>

        {/* ── switcher Super / Max ── */}
        <View style={styles.switcher}>
          <SwitcherButton
            label="Super"
            active={selected === "super"}
            onPress={() => setSelected("super")}
            color={COLORS.primary}
          />
          <SwitcherButton
            label="Max"
            active={selected === "max"}
            onPress={() => setSelected("max")}
            color="#FCD34D"
            badge="MELHOR CUSTO-BENEFICIO"
          />
        </View>

        {/* ── card de plano selecionado ── */}
        <View
          style={[
            styles.planCard,
            selected === "max" && styles.planCardMax,
          ]}
        >
          <Text
            style={[
              styles.planName,
              { color: selected === "max" ? "#FCD34D" : COLORS.primary },
            ]}
          >
            VAMFO {selected.toUpperCase()}
          </Text>
          <Text style={styles.planTagline}>{copy.tagline}</Text>

          {/* preco dinamico */}
          {selectedPackage ? (
            <View style={styles.priceBlock}>
              <Text style={styles.priceValue}>{selectedPackage.priceString}</Text>
              <Text style={styles.pricePer}>/mes</Text>
            </View>
          ) : (
            <View style={styles.priceBlock}>
              <Text style={styles.priceUnavailable}>
                {rc.available
                  ? "Carregando preco..."
                  : "Disponivel no app iOS / Android"}
              </Text>
            </View>
          )}

          {/* beneficios */}
          <View style={styles.benefitsList}>
            {copy.benefits.map((benefit, idx) => (
              <View key={idx} style={styles.benefitRow}>
                <View
                  style={[
                    styles.benefitDot,
                    { backgroundColor: selected === "max" ? "#FCD34D" : COLORS.primary },
                  ]}
                />
                <Text style={styles.benefitText}>{benefit}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* ── CTA ── */}
        {rc.available ? (
          <PressableScale
            style={[
              styles.cta,
              selected === "max" ? styles.ctaMax : styles.ctaSuper,
              (purchasing || !selectedPackage) && styles.ctaDisabled,
            ]}
            onPress={handleSubscribe}
            disabled={purchasing || !selectedPackage}
          >
            {purchasing ? (
              <ActivityIndicator color="#0E0E12" />
            ) : (
              <Text style={styles.ctaText}>
                {selectedPackage
                  ? `Assinar ${selected === "max" ? "Max" : "Super"} por ${selectedPackage.priceString}`
                  : "Indisponivel"}
              </Text>
            )}
          </PressableScale>
        ) : (
          <View style={styles.webNotice}>
            <Text style={styles.webNoticeTitle}>Compras nao disponiveis no navegador</Text>
            <Text style={styles.webNoticeText}>
              Para assinar VAMFO Premium, abra o app no {Platform.OS === "web" ? "iPhone ou Android" : "iOS / Android"}.
            </Text>
          </View>
        )}

        {/* ── restore + footer ── */}
        {rc.available && (
          <PressableScale style={styles.restoreBtn} onPress={handleRestore}>
            <Text style={styles.restoreText}>Restaurar compras</Text>
          </PressableScale>
        )}

        <Text style={styles.footer}>
          Cobranca recorrente automatica. Voce pode cancelar a qualquer momento na
          {Platform.OS === "ios" ? " App Store" : Platform.OS === "android" ? " Play Store" : " loja do seu dispositivo"}.
          A renovacao acontece 24h antes do fim do periodo, ao mesmo preco.
        </Text>
      </ScrollView>
    </View>
  );
}

/* ─────────────────────────── sub ─────────────────────────── */

function SwitcherButton({
  label,
  active,
  color,
  badge,
  onPress,
}: {
  label:  string;
  active: boolean;
  color:  string;
  badge?: string;
  onPress: () => void;
}) {
  return (
    <PressableScale
      style={[
        styles.switcherBtn,
        active && { backgroundColor: color, borderColor: color },
      ]}
      onPress={onPress}
    >
      <Text
        style={[
          styles.switcherText,
          active && { color: "#0E0E12", fontWeight: TYPOGRAPHY.weight.extraBold },
        ]}
      >
        {label}
      </Text>
      {badge && (
        <Text
          style={[
            styles.switcherBadge,
            { color: active ? "#0E0E12" : color },
          ]}
        >
          {badge}
        </Text>
      )}
    </PressableScale>
  );
}

/* ─────────────────────────── styles ─────────────────────────── */

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  loadingRoot: {
    flex: 1, backgroundColor: COLORS.background,
    alignItems: "center", justifyContent: "center", gap: 12,
  },
  loadingText: { color: COLORS.textSecondary, fontSize: 13 },
  scroll: {
    paddingBottom: 40,
    alignItems: "center",
  },

  /* header */
  header: {
    width: "100%", maxWidth: 480,
    paddingHorizontal: 24, paddingTop: 60, paddingBottom: 18,
  },
  closeBtn: {
    position: "absolute", top: 50, right: 20,
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: COLORS.surface,
    borderWidth: 1, borderColor: COLORS.border,
    alignItems: "center", justifyContent: "center",
    zIndex: 2,
  },
  closeBtnText: { fontSize: 14, color: COLORS.textSecondary, fontWeight: "700" },
  eyebrow: {
    fontSize: 11, fontWeight: "800",
    color: COLORS.primary, letterSpacing: 2.5, marginBottom: 8,
  },
  title: {
    fontSize: 26, fontWeight: "800", color: COLORS.text,
    letterSpacing: -0.5, marginBottom: 8,
  },
  subtitle: { fontSize: 14, color: COLORS.textSecondary, lineHeight: 21 },
  coinsRow: {
    flexDirection: "row", alignItems: "center",
    gap: 6, marginTop: 14,
  },
  coinsRowLabel: { fontSize: 11, color: COLORS.textSecondary, textTransform: "uppercase", letterSpacing: 1 },
  coinsRowValue: { fontSize: 13, color: COLORS.text, fontWeight: "700" },
  coinsRowSep:   { fontSize: 12, color: COLORS.textDisabled, marginHorizontal: 4 },
  buyCoinsBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    marginTop: 14,
    backgroundColor: "rgba(252,211,77,0.1)",
    borderWidth: 1, borderColor: "rgba(252,211,77,0.45)",
    borderRadius: SIZES.radius.full,
    paddingVertical: 11, paddingHorizontal: 22,
    alignSelf: "center",
  },
  buyCoinsIcon: { fontSize: 15 },
  buyCoinsText: { fontSize: 14, fontWeight: "800", color: "#FCD34D" },

  /* switcher */
  switcher: {
    width: "100%", maxWidth: 480,
    flexDirection: "row",
    paddingHorizontal: 24,
    gap: 10,
    marginBottom: 18,
  },
  switcherBtn: {
    flex: 1,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  switcherText: {
    fontSize: 15,
    fontWeight: "700",
    color: COLORS.text,
    letterSpacing: 0.4,
  },
  switcherBadge: {
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },

  /* plan card */
  planCard: {
    width: "100%", maxWidth: 480,
    marginHorizontal: 24,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1, borderColor: COLORS.border,
    padding: 24,
    marginBottom: 20,
    alignSelf: "center",
  },
  planCardMax: {
    borderColor: "#FCD34D",
    backgroundColor: "rgba(252, 211, 77, 0.06)",
    shadowColor: "#FCD34D",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 16,
    elevation: 6,
  },
  planName: {
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 2,
    marginBottom: 6,
  },
  planTagline: {
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 20,
    marginBottom: 18,
  },
  priceBlock: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
    marginBottom: 22,
  },
  priceValue: {
    fontSize: 38,
    fontWeight: "900",
    color: COLORS.text,
    letterSpacing: -1,
  },
  pricePer: {
    fontSize: 14,
    color: COLORS.textSecondary,
    fontWeight: "600",
  },
  priceUnavailable: {
    fontSize: 14,
    color: COLORS.textDisabled,
    fontStyle: "italic",
  },
  benefitsList: {
    gap: 12,
  },
  benefitRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  benefitDot: {
    width: 6, height: 6, borderRadius: 3,
    marginTop: 8,
  },
  benefitText: {
    flex: 1,
    fontSize: 14,
    color: COLORS.text,
    lineHeight: 20,
  },

  /* cta */
  cta: {
    width: "100%", maxWidth: 480,
    marginHorizontal: 24,
    paddingVertical: 18,
    borderRadius: SIZES.radius.xl,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: 14,
  },
  ctaSuper: { backgroundColor: COLORS.primary },
  ctaMax:   { backgroundColor: "#FCD34D" },
  ctaDisabled: { opacity: 0.5 },
  ctaText: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0E0E12",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },

  /* web notice */
  webNotice: {
    width: "100%", maxWidth: 480,
    marginHorizontal: 24,
    padding: 18,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1, borderColor: COLORS.border,
    alignSelf: "center",
    marginBottom: 14,
  },
  webNoticeTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: COLORS.text,
    marginBottom: 6,
  },
  webNoticeText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 19,
  },

  /* restore */
  restoreBtn: {
    paddingVertical: 12,
    paddingHorizontal: 24,
    alignSelf: "center",
  },
  restoreText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 1,
  },

  /* footer */
  footer: {
    width: "100%", maxWidth: 480,
    paddingHorizontal: 24, marginTop: 8,
    fontSize: 11, color: COLORS.textDisabled,
    textAlign: "center", lineHeight: 17,
  },
});
