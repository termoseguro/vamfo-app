/**
 * ResenhIA — Tab Screen (Seleção de Agente)
 * app/(tabs)/resenhia.tsx
 *
 * O lounge de entrada. Usuário escolhe com qual IA quer "esquentar"
 * antes de entrar na pista. Cada agente tem um plano de acesso.
 *
 * Tier gating (Fase 6):
 *   • O backend (get_ai_personas_for_feed) agora retorna required_tier
 *     e is_unlocked por persona. O front usa esses campos pra renderizar
 *     cadeado de forma SUTIL:
 *     - avatar blurred + tint do accent
 *     - badge "🔒 Super/Max" em vez do badge do plano normal
 *     - nome + tagline continuam visíveis (curiosity gap)
 *     - tap leva pro paywall com reason=ai_persona_<slug>
 */

import { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Image,
  SafeAreaView,
  Dimensions,
} from "react-native";
import { useRouter } from "expo-router";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

// ─── Constants ────────────────────────────────────────────────────────────────

const { width: SCREEN_W } = Dimensions.get("window");
const MAX_W = Math.min(SCREEN_W, 480);

// Visual de cada persona (apenas estético — tier vem do backend)
const PERSONA_VISUAL: Record<
  string,
  { emoji: string; bg: string; accent: string }
> = {
  a01: { emoji: "🌹", bg: "#3D1A2A", accent: "#C2697A" },
  a02: { emoji: "💜", bg: "#1A1A3D", accent: "#7C3AED" },
  a03: { emoji: "🔥", bg: "#3D2A1A", accent: "#F59E0B" },
};

const DEFAULT_VISUAL = {
  emoji: "✨",
  bg: "#1A1A20",
  accent: COLORS.primary,
};

// Label + cor do plano (fonte: tier vindo do backend)
const TIER_BADGE: Record<
  string,
  { label: string; color: string; bg: string }
> = {
  free:  { label: "Free",  color: COLORS.textSecondary, bg: COLORS.surfaceHigh },
  super: { label: "Super", color: "#A78BFA",            bg: "#1C1040"          },
  max:   { label: "Max",   color: "#FCD34D",            bg: "#231900"          },
};

// ─── Types ────────────────────────────────────────────────────────────────────

type AiPersona = {
  user_id: string;
  slug: string;
  name: string;
  display_name: string;
  tagline: string;
  personality_tags: string[];
  avatar_url: string | null;
  required_tier: "free" | "super" | "max";
  is_unlocked: boolean;
};

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function ResenhIATabScreen() {
  const router = useRouter();
  const [personas, setPersonas] = useState<AiPersona[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.rpc("get_ai_personas_for_feed");
      if (Array.isArray(data)) setPersonas(data as AiPersona[]);
      setLoading(false);
    })();
  }, []);

  const handleOpen = useCallback(
    (persona: AiPersona) => {
      if (persona.is_unlocked) {
        router.push(`/resenhia/${persona.user_id}`);
      } else {
        // Gatilho sutil: leva pro paywall com reason específica
        router.push(
          `/paywall?reason=lock&tier=${persona.required_tier}&feature=ai_persona_${persona.slug}` as any
        );
      }
    },
    [router]
  );

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Wordmark ── */}
        <View style={styles.header}>
          <View style={styles.wordmarkRow}>
            <Text style={styles.wordmarkBase}>Resenh</Text>
            <Text style={styles.wordmarkIA}>IA</Text>
          </View>
          <Text style={styles.headerSub}>
            Esquenta antes de entrar na pista ✨
          </Text>
        </View>

        {/* ── Disclaimer ── */}
        <View style={styles.disclaimer}>
          <Text style={styles.disclaimerText}>
            🎭 Todos os agentes são IAs treinadas. Nenhuma é uma pessoa real.
          </Text>
        </View>

        {/* ── Persona cards ── */}
        {loading ? (
          <ActivityIndicator
            size="large"
            color={COLORS.primary}
            style={{ marginTop: 52 }}
          />
        ) : (
          <View style={styles.cardList}>
            {personas.map((p) => (
              <PersonaCard
                key={p.user_id}
                persona={p}
                visual={PERSONA_VISUAL[p.slug] ?? DEFAULT_VISUAL}
                onPress={() => handleOpen(p)}
              />
            ))}
          </View>
        )}

        {/* ── Footer note ── */}
        {!loading && (
          <Text style={styles.footerNote}>
            Cada conversa consome stamina diária. Use bem.
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── Persona Card ─────────────────────────────────────────────────────────────

function PersonaCard({
  persona,
  visual,
  onPress,
}: {
  persona: AiPersona;
  visual: typeof DEFAULT_VISUAL;
  onPress: () => void;
}) {
  const locked = !persona.is_unlocked;
  const tierBadge = TIER_BADGE[persona.required_tier] ?? TIER_BADGE.free;

  return (
    <TouchableOpacity
      style={[
        styles.card,
        { borderColor: visual.accent + (locked ? "22" : "44") },
        locked && styles.cardLocked,
      ]}
      onPress={onPress}
      activeOpacity={0.82}
    >
      {/* Radial glow — círculo absoluto canto superior esquerdo */}
      <View
        pointerEvents="none"
        style={[
          styles.cardGlow,
          { backgroundColor: visual.accent },
          locked && { opacity: 0.05 },
        ]}
      />

      {/* Plano de acesso — canto superior direito */}
      <View
        style={[
          styles.planBadge,
          {
            backgroundColor: tierBadge.bg,
            borderColor: tierBadge.color + "66",
          },
        ]}
      >
        {locked && <Text style={[styles.planLockIcon, { color: tierBadge.color }]}>🔒 </Text>}
        <Text style={[styles.planText, { color: tierBadge.color }]}>
          {tierBadge.label}
        </Text>
      </View>

      {/* Avatar */}
      <View style={styles.avatarCol}>
        <View
          style={[
            styles.avatarRing,
            {
              borderColor: visual.accent,
              shadowColor: visual.accent,
            },
            locked && { shadowOpacity: 0.25 },
          ]}
        >
          <View style={[styles.avatarInner, { backgroundColor: visual.bg }]}>
            {persona.avatar_url ? (
              <Image
                source={{ uri: persona.avatar_url }}
                style={styles.avatarImg}
                blurRadius={locked ? 6 : 0}
              />
            ) : (
              <Text style={[styles.avatarEmoji, locked && { opacity: 0.6 }]}>
                {visual.emoji}
              </Text>
            )}
          </View>
        </View>
        {/* AI badge */}
        <View style={[styles.aiBadge, { backgroundColor: visual.accent }]}>
          <Text style={styles.aiBadgeText}>IA</Text>
        </View>
      </View>

      {/* Info */}
      <View style={styles.infoCol}>
        <Text style={styles.personaName} numberOfLines={1}>
          {persona.name}
        </Text>
        <Text style={styles.personaDisplay} numberOfLines={1}>
          {persona.display_name}
        </Text>
        <Text
          style={[styles.personaTagline, { color: visual.accent }]}
          numberOfLines={2}
          ellipsizeMode="tail"
        >
          {persona.tagline}
        </Text>
        <View style={styles.tagsRow}>
          {persona.personality_tags.slice(0, 2).map((tag) => (
            <View
              key={tag}
              style={[styles.tag, { borderColor: visual.accent + "44" }]}
            >
              <Text
                style={[styles.tagText, { color: visual.accent }]}
                numberOfLines={1}
              >
                {tag}
              </Text>
            </View>
          ))}
        </View>
      </View>

      {/* Chevron */}
      <Text
        style={[
          styles.chevron,
          { color: visual.accent },
          locked && { opacity: 0.4, fontSize: 22 },
        ]}
      >
        ›
      </Text>
    </TouchableOpacity>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  scroll: {
    alignItems: "center",
    paddingBottom: 40,
  },

  // ── Header ────────────────────────────────────────────────────
  header: {
    alignItems: "center",
    paddingTop: SIZES.padding.lg,
    paddingBottom: SIZES.padding.md,
    width: "100%",
    maxWidth: MAX_W,
    paddingHorizontal: SIZES.padding.md,
  },
  wordmarkRow: {
    flexDirection: "row",
    alignItems: "baseline",
    marginBottom: 6,
  },
  wordmarkBase: {
    fontSize: SIZES.font.xxl,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    letterSpacing: TYPOGRAPHY.letterSpacing.tight,
  },
  wordmarkIA: {
    fontSize: SIZES.font.xxl,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.primaryLight,
    letterSpacing: TYPOGRAPHY.letterSpacing.wide,
  },
  headerSub: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    textAlign: "center",
    fontStyle: "italic",
  },

  // ── Disclaimer ────────────────────────────────────────────────
  disclaimer: {
    width: "100%",
    maxWidth: MAX_W,
    backgroundColor: COLORS.primaryGlow,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.primary + "22",
    paddingVertical: 8,
    paddingHorizontal: SIZES.padding.md,
    alignItems: "center",
    marginBottom: SIZES.padding.md,
  },
  disclaimerText: {
    fontSize: SIZES.font.xs,
    color: COLORS.textSecondary,
    textAlign: "center",
    letterSpacing: 0.2,
  },

  // ── Card list ─────────────────────────────────────────────────
  cardList: {
    width: "100%",
    maxWidth: MAX_W,
    paddingHorizontal: SIZES.padding.md,
    gap: SIZES.gap.md,
  },

  // ── Persona card ──────────────────────────────────────────────
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: SIZES.padding.md,
    paddingHorizontal: SIZES.padding.md,
    gap: SIZES.gap.md,
    // Depth
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: SIZES.elevation.lg,
  },
  cardLocked: {
    // Menos "brilho" pra sinalizar sutilmente que tá bloqueado
    shadowOpacity: 0.18,
    backgroundColor: COLORS.surface,
  },
  // Radial glow — círculo largo com baixíssima opacidade
  cardGlow: {
    position: "absolute",
    top: -50,
    left: -30,
    width: 160,
    height: 160,
    borderRadius: 80,
    opacity: 0.1,
  },

  // Plan badge
  planBadge: {
    position: "absolute",
    top: 10,
    right: 10,
    borderWidth: 1,
    borderRadius: SIZES.radius.sm,
    paddingHorizontal: 7,
    paddingVertical: 2,
    flexDirection: "row",
    alignItems: "center",
  },
  planText: {
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  planLockIcon: {
    fontSize: 8,
  },

  // Avatar
  avatarCol: {
    position: "relative",
    flexShrink: 0,
  },
  avatarRing: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2,
    padding: 2,
    alignItems: "center",
    justifyContent: "center",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 8,
    elevation: SIZES.elevation.md,
  },
  avatarInner: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: "center",
    alignItems: "center",
    overflow: "hidden",
  },
  avatarImg: {
    width: 56,
    height: 56,
    borderRadius: 28,
  },
  avatarEmoji: { fontSize: 26 },
  aiBadge: {
    position: "absolute",
    bottom: -2,
    right: -4,
    borderRadius: SIZES.radius.xs,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  aiBadgeText: {
    fontSize: 8,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#FFF",
  },

  // Info column
  infoCol: {
    flex: 1,
    gap: 3,
  },
  personaName: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    letterSpacing: TYPOGRAPHY.letterSpacing.tight,
  },
  personaDisplay: {
    fontSize: SIZES.font.xs,
    color: COLORS.textDisabled,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
  personaTagline: {
    fontSize: SIZES.font.xs,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    lineHeight: 16,
    marginTop: 2,
  },
  tagsRow: {
    flexDirection: "row",
    gap: SIZES.gap.xs,
    flexWrap: "wrap",
    marginTop: 5,
  },
  tag: {
    borderWidth: 1,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  tagText: {
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },

  // Chevron
  chevron: {
    fontSize: 26,
    fontWeight: TYPOGRAPHY.weight.bold,
    flexShrink: 0,
    marginRight: -4,
  },

  // Footer
  footerNote: {
    fontSize: SIZES.font.xs,
    color: COLORS.textDisabled,
    marginTop: SIZES.padding.lg,
    fontStyle: "italic",
    textAlign: "center",
  },
});
