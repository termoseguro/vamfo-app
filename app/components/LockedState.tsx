/**
 * VAMFO — LockedState
 * components/LockedState.tsx
 *
 * Estado de "feature bloqueada por plano". Usado em telas premium
 * (ex: Quem me Curtiu, Modo Incognito) quando o usuario nao tem
 * o tier necessario.
 *
 * Padroes UX:
 *   • Visual sofisticado, mesmo dark mode da Pista
 *   • Mostra o tier exigido e quais beneficios o user vai destravar
 *   • CTA primario leva direto pro paywall com ?reason=lock
 *   • Acessivel: contraste alto, tamanho de toque generoso
 *
 * Use assim:
 *   <LockedState
 *     icon="🔒"
 *     title="Quem me Curtiu"
 *     description="Veja todas as pessoas que ja deram match potencial em voce."
 *     requiredTier="max"
 *     benefits={["Lista nitida e completa", "Filtros avancados", "..."]}
 *   />
 */

import { View, Text, StyleSheet, ScrollView } from "react-native";
import { useRouter } from "expo-router";
import PressableScale from "./PressableScale";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";
import type { PremiumTier } from "../lib/premiumAccess";

type Props = {
  icon?:        string;
  title:        string;
  description:  string;
  requiredTier: Exclude<PremiumTier, "free">;
  benefits?:    string[];
  /** parametros pra anexar ao paywall (ex: { reason: 'who-liked' }) */
  paywallParams?: Record<string, string>;
};

const TIER_LABEL: Record<Exclude<PremiumTier, "free">, string> = {
  super: "VAMFO Super",
  max:   "VAMFO Max",
};

const TIER_COLOR: Record<Exclude<PremiumTier, "free">, string> = {
  super: COLORS.primaryLight,
  max:   "#FCD34D", // dourado
};

export default function LockedState({
  icon = "🔒",
  title,
  description,
  requiredTier,
  benefits = [],
  paywallParams,
}: Props) {
  const router = useRouter();
  const accent = TIER_COLOR[requiredTier];

  function openPaywall() {
    const query = new URLSearchParams({
      reason: "lock",
      tier:   requiredTier,
      ...(paywallParams ?? {}),
    }).toString();
    router.push(`/paywall?${query}` as any);
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.inner}>
        <View style={[styles.iconRing, { borderColor: accent }]}>
          <Text style={styles.icon}>{icon}</Text>
        </View>

        <Text style={[styles.eyebrow, { color: accent }]}>
          DISPONIVEL NO {TIER_LABEL[requiredTier].toUpperCase()}
        </Text>

        <Text style={styles.title}>{title}</Text>
        <Text style={styles.description}>{description}</Text>

        {benefits.length > 0 && (
          <View style={styles.benefitsBox}>
            {benefits.map((b, idx) => (
              <View key={idx} style={styles.benefitRow}>
                <View style={[styles.benefitDot, { backgroundColor: accent }]} />
                <Text style={styles.benefitText}>{b}</Text>
              </View>
            ))}
          </View>
        )}

        <PressableScale
          style={[styles.cta, { backgroundColor: accent }]}
          onPress={openPaywall}
        >
          <Text style={styles.ctaText}>
            Conhecer {TIER_LABEL[requiredTier]}
          </Text>
        </PressableScale>

        <Text style={styles.footnote}>
          Cancelamento a qualquer momento • Sem fidelidade
        </Text>
      </View>
    </ScrollView>
  );
}

/* ─────────────────────────── styles ─────────────────────────── */

const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: COLORS.background },
  scroll: {
    flexGrow: 1,
    justifyContent: "center",
    paddingVertical: 32,
    paddingHorizontal: 24,
  },
  inner: {
    width: "100%",
    maxWidth: 460,
    alignSelf: "center",
    alignItems: "center",
  },

  iconRing: {
    width: 96, height: 96,
    borderRadius: 48,
    borderWidth: 2,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 24,
  },
  icon: { fontSize: 38 },

  eyebrow: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    letterSpacing: 2.2,
    marginBottom: 10,
    textAlign: "center",
  },
  title: {
    fontSize: 26,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    letterSpacing: -0.5,
    textAlign: "center",
    marginBottom: 10,
  },
  description: {
    fontSize: 15,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 22,
    marginBottom: 24,
  },

  benefitsBox: {
    width: "100%",
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    marginBottom: 28,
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

  cta: {
    width: "100%",
    paddingVertical: 16,
    borderRadius: SIZES.radius.xl,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  ctaText: {
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#0E0E12",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },

  footnote: {
    fontSize: 11,
    color: COLORS.textDisabled,
    textAlign: "center",
  },
});
