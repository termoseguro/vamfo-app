/**
 * ResenhIA — Tab Screen (Seleção de Arquétipo)
 * app/(tabs)/resenhia.tsx
 *
 * Lounge de entrada. Usuário escolhe com qual VIBE quer treinar
 * antes de entrar na pista. Cada arquétipo tem um plano de acesso.
 *
 * REFATOR FASE 7 (2026-04-11):
 *  • Cards mostram ARQUÉTIPO ("A Conquista", "A Parceira", "A Ousada")
 *    em vez de nomes humanos hardcoded — o nome real é sorteado
 *    em runtime dentro do chat (depende do gênero do user).
 *  • Avatar = silhueta SVG (gênero baseado em users.preference).
 *  • Se preference='other' (Todos), silhueta neutra (mistério).
 *  • Tier gating sutil: blur + cadeado quando bloqueado.
 *
 * UX rule (Rafa): "uma mulher hetero não pode ver wingwoman de
 * sedução" — por isso o front fetcha users.preference e adapta
 * o gênero da silhueta antes mesmo de entrar no chat.
 */

import { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  SafeAreaView,
  Dimensions,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import RAnimated, { FadeInDown } from "react-native-reanimated";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/AuthProvider";
import { COLORS, SIZES, TYPOGRAPHY, FONTS } from "../../lib/theme";
import { PERSONA_VISUAL, DEFAULT_PERSONA_VISUAL } from "../../lib/personaVisuals";
import SilhouetteAvatar, {
  type SilhouetteGender,
} from "../../components/SilhouetteAvatar";

// ─── Constants ────────────────────────────────────────────────────────────────

const { width: SCREEN_W } = Dimensions.get("window");
const MAX_W = Math.min(SCREEN_W, 480);

const DEFAULT_VISUAL = DEFAULT_PERSONA_VISUAL;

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
  archetype: string;
  tagline: string;
  personality_tags: string[];
  required_tier: "free" | "super" | "max";
  is_unlocked: boolean;
};

// Mapping de users.preference (gender_type) → gênero da silhueta.
// 'other' = "Todos" → silhueta neutra (mistério até user escolher).
function preferenceToSilhouette(pref: string | null): SilhouetteGender {
  if (pref === "male" || pref === "female" || pref === "non_binary") {
    return pref;
  }
  return null; // 'other' ou indefinido → neutro
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function ResenhIATabScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [personas, setPersonas] = useState<AiPersona[]>([]);
  const [silhouetteGender, setSilhouetteGender] =
    useState<SilhouetteGender>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    (async () => {
      // Fetch paralelo: pool de arquétipos + preferência do user
      const [{ data: personasData }, { data: userData }] = await Promise.all([
        supabase.rpc("get_ai_personas_for_feed"),
        supabase.from("users").select("preference").eq("id", user.id).single(),
      ]);

      if (Array.isArray(personasData)) {
        setPersonas(personasData as AiPersona[]);
      }
      setSilhouetteGender(
        preferenceToSilhouette((userData as any)?.preference ?? null)
      );
      setLoading(false);
    })();
  }, [user]);

  const handleOpen = useCallback(
    (persona: AiPersona) => {
      if (persona.is_unlocked) {
        router.push(`/resenhia/${persona.user_id}`);
      } else {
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
            🎭 Todos os agentes são IAs treinadas. Nenhum é uma pessoa real.
          </Text>
        </View>

        {/* ── Persona cards (entrada em cascata) ── */}
        {loading ? (
          <ActivityIndicator
            size="large"
            color={COLORS.primary}
            style={{ marginTop: 52 }}
          />
        ) : (
          <View style={styles.cardList}>
            {personas.map((p, i) => (
              <RAnimated.View
                key={p.user_id}
                entering={FadeInDown.duration(280).delay(i * 70)}
              >
                <PersonaCard
                  persona={p}
                  visual={PERSONA_VISUAL[p.slug] ?? DEFAULT_VISUAL}
                  silhouetteGender={silhouetteGender}
                  onPress={() => handleOpen(p)}
                />
              </RAnimated.View>
            ))}
          </View>
        )}

        {/* ── Missões de IA (migration 059) ── */}
        {!loading && (
          <RAnimated.View entering={FadeInDown.duration(280).delay(260)} style={styles.questStrip}>
            <Ionicons name="flag" size={14} color={COLORS.primaryLight} />
            <Text style={styles.questStripText}>
              Missão do dia: <Text style={styles.questStripBold}>5 mensagens</Text> = XP na Jornada
            </Text>
          </RAnimated.View>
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
  silhouetteGender,
  onPress,
}: {
  persona: AiPersona;
  // Tipos largos: PERSONA_VISUAL usa "as const" e estreitaria p/ literais
  visual: { bg: string; accent: string };
  silhouetteGender: SilhouetteGender;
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
      {/* Radial glow no canto */}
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
        {locked && (
          <Ionicons name="lock-closed" size={10} color={tierBadge.color} style={{ marginRight: 3 }} />
        )}
        <Text style={[styles.planText, { color: tierBadge.color }]}>
          {tierBadge.label}
        </Text>
      </View>

      {/* Avatar — silhueta SVG */}
      <View style={styles.avatarCol}>
        <SilhouetteAvatar
          gender={silhouetteGender}
          accent={visual.accent}
          size={72}
          opacity={locked ? 0.45 : 1}
        />
        <View style={[styles.aiBadge, { backgroundColor: visual.accent }]}>
          <Text style={styles.aiBadgeText}>IA</Text>
        </View>
      </View>

      {/* Info — arquétipo é o destaque */}
      <View style={styles.infoCol}>
        <Text style={styles.archetypeName} numberOfLines={1}>
          {persona.archetype}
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
      <Ionicons
        name="chevron-forward"
        size={20}
        color={visual.accent}
        style={locked ? { opacity: 0.4 } : undefined}
      />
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
    fontSize: 28,
    fontFamily: FONTS.displayBold,
    color: COLORS.text,
    letterSpacing: TYPOGRAPHY.letterSpacing.tight,
  },
  wordmarkIA: {
    fontSize: 28,
    fontFamily: FONTS.displayItalic,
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
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: SIZES.elevation.lg,
  },
  cardLocked: {
    shadowOpacity: 0.18,
    backgroundColor: COLORS.surface,
  },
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

  // Avatar column
  avatarCol: {
    position: "relative",
    flexShrink: 0,
  },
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
    gap: 4,
  },
  archetypeName: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    letterSpacing: TYPOGRAPHY.letterSpacing.tight,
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
  questStrip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 9,
    backgroundColor: COLORS.primarySurface,
    borderWidth: 1,
    borderColor: COLORS.primaryGlow,
    borderRadius: SIZES.radius.full,
    alignSelf: "center",
  },
  questStripText: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  questStripBold: {
    color: COLORS.primaryLight,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  footerNote: {
    fontSize: SIZES.font.xs,
    color: COLORS.textDisabled,
    marginTop: SIZES.padding.lg,
    fontStyle: "italic",
    textAlign: "center",
  },
});
