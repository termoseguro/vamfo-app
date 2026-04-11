/**
 * AiTeaserCard.tsx
 * ─────────────────────────────────────────────────────────────
 * Card de convite discreto para a ResenhIA, injetado no feed da
 * Pista a cada N swipes (definido no index.tsx).
 *
 * Premissas de UX (conversa com Rafa — 2026-04-10):
 *  • Precisa ser SUTIL. Não pode parecer "venda casada".
 *  • Precisa ser CLARAMENTE identificado como IA (ética + legal).
 *  • Não registra nada no banco — ação "skip" é ephemeral (some
 *    pela sessão, volta no próximo app open).
 *  • Gatilhos de marketing: curiosidade + personificação + presença
 *    (nome real da persona, avatar, vibe). Não usa urgência fake.
 *
 * Dimensões: espelham CARD_W/CARD_H do SwipeCard para o layout
 * da Pista não quebrar quando o teaser aparece no lugar de um
 * perfil humano.
 */

import { View, Text, StyleSheet, Image } from "react-native";
import PressableScale from "./PressableScale";
import { CARD_W, CARD_H } from "./SwipeCard";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";

// Visual de cada persona (espelho do definido em (tabs)/resenhia.tsx)
const PERSONA_VISUAL: Record<
  string,
  { emoji: string; bg: string; accent: string; tagline: string }
> = {
  a01: {
    emoji: "🌹",
    bg: "#3D1A2A",
    accent: "#C2697A",
    tagline: "Topa um papo antes de deslizar?",
  },
  a02: {
    emoji: "💜",
    bg: "#1A1A3D",
    accent: "#7C3AED",
    tagline: "Precisando de um conselho de amiga?",
  },
  a03: {
    emoji: "🔥",
    bg: "#3D2A1A",
    accent: "#F59E0B",
    tagline: "Bora esquentar o clima?",
  },
};

export type AiTeaserData = {
  slug: string;
  user_id: string;
  name: string;
  avatar_url: string | null;
  is_unlocked: boolean;
};

export default function AiTeaserCard({
  persona,
  onOpen,
  onSkip,
}: {
  persona: AiTeaserData;
  onOpen: () => void;
  onSkip: () => void;
}) {
  const visual = PERSONA_VISUAL[persona.slug] ?? {
    emoji: "✨",
    bg: "#1A1A20",
    accent: COLORS.primary,
    tagline: "Dá um alô antes de deslizar?",
  };

  return (
    <View style={[styles.card, { backgroundColor: visual.bg }]}>
      {/* ── Label: gatilho "é IA, sem enrolação" ── */}
      <View style={styles.topRow}>
        <View style={[styles.aiBadge, { backgroundColor: visual.accent }]}>
          <Text style={styles.aiBadgeText}>IA · RESENHIA</Text>
        </View>
      </View>

      {/* ── Avatar grande centrado ── */}
      <View style={styles.avatarWrap}>
        <View
          style={[
            styles.avatarRing,
            {
              borderColor: visual.accent,
              shadowColor: visual.accent,
            },
          ]}
        >
          <View style={[styles.avatarInner, { backgroundColor: visual.bg }]}>
            {persona.avatar_url ? (
              <Image
                source={{ uri: persona.avatar_url }}
                style={styles.avatarImg}
              />
            ) : (
              <Text style={styles.avatarEmoji}>{visual.emoji}</Text>
            )}
          </View>
        </View>
      </View>

      {/* ── Headline ── */}
      <View style={styles.textBlock}>
        <Text style={styles.greeting}>
          <Text style={{ color: visual.accent }}>{persona.name}</Text>
          <Text style={styles.greetingNeutral}> quer trocar uma ideia</Text>
        </Text>
        <Text style={styles.tagline}>{visual.tagline}</Text>
      </View>

      {/* ── Actions ── */}
      <View style={styles.actions}>
        <PressableScale style={styles.skipBtn} onPress={onSkip}>
          <Text style={styles.skipBtnText}>Agora não</Text>
        </PressableScale>
        <PressableScale
          style={[styles.openBtn, { backgroundColor: visual.accent }]}
          onPress={onOpen}
        >
          <Text style={styles.openBtnText}>Conhecer →</Text>
        </PressableScale>
      </View>

      {/* ── Footer nota legal: sem enganar que é pessoa ── */}
      <Text style={styles.legalNote}>
        Agente de IA. Nenhuma pessoa real envolvida.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: CARD_W,
    height: CARD_H,
    borderRadius: SIZES.radius.xl,
    overflow: "hidden",
    padding: SIZES.padding.lg,
    justifyContent: "space-between",
    alignItems: "center",
    // Sombra suave pra combinar com SwipeCard
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: SIZES.elevation.xl,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },

  topRow: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "center",
    marginTop: 4,
  },
  aiBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: SIZES.radius.sm,
  },
  aiBadgeText: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#0E0E12",
    letterSpacing: 1.2,
  },

  avatarWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  avatarRing: {
    width: 148,
    height: 148,
    borderRadius: 74,
    borderWidth: 3,
    padding: 4,
    alignItems: "center",
    justifyContent: "center",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    shadowRadius: 16,
    elevation: SIZES.elevation.lg,
  },
  avatarInner: {
    width: 132,
    height: 132,
    borderRadius: 66,
    justifyContent: "center",
    alignItems: "center",
    overflow: "hidden",
  },
  avatarImg: {
    width: 132,
    height: 132,
    borderRadius: 66,
  },
  avatarEmoji: {
    fontSize: 72,
  },

  textBlock: {
    alignItems: "center",
    paddingHorizontal: SIZES.padding.md,
  },
  greeting: {
    fontSize: SIZES.font.xl,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    textAlign: "center",
    letterSpacing: TYPOGRAPHY.letterSpacing.tight,
    marginBottom: 6,
  },
  greetingNeutral: {
    color: COLORS.text,
  },
  tagline: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    textAlign: "center",
    fontStyle: "italic",
    lineHeight: 20,
  },

  actions: {
    width: "100%",
    flexDirection: "row",
    gap: SIZES.gap.sm,
  },
  skipBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: SIZES.radius.lg,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
  },
  skipBtnText: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  openBtn: {
    flex: 1.4,
    paddingVertical: 14,
    borderRadius: SIZES.radius.lg,
    alignItems: "center",
  },
  openBtnText: {
    fontSize: SIZES.font.sm,
    color: "#0E0E12",
    fontWeight: TYPOGRAPHY.weight.extraBold,
    letterSpacing: 0.3,
  },

  legalNote: {
    fontSize: 10,
    color: COLORS.textDisabled,
    textAlign: "center",
    fontStyle: "italic",
    marginTop: -4,
  },
});
