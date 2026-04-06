/**
 * AIDrawer — Bottom Sheet para Treinar Lábia com IA
 *
 * Estado Recolhido: chip translúcido "TREINAR LÁBIA @AI" com borda neon
 * Estado Expandido: arrasta pra cima → revela 3 agentes de IA
 *
 * Claramente diferenciado de pessoas reais — é serviço de treino.
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  PanResponder,
  Dimensions,
  Image,
  ActivityIndicator,
} from "react-native";
import { useRouter } from "expo-router";
import { supabase } from "../lib/supabase";
import { COLORS } from "../lib/theme";

const { height: SCREEN_H } = Dimensions.get("window");
const COLLAPSED_H = 56;
const EXPANDED_H = 320;
const SNAP_THRESHOLD = 60;

type AiPersona = {
  user_id: string;
  name: string;
  display_name: string;
  tagline: string;
  personality_tags: string[];
  avatar_url: string | null;
};

// Fallback avatars (emoji + cor) para cada persona
const PERSONA_STYLE: Record<string, { emoji: string; bg: string; accent: string }> = {
  "00000000-0000-0000-0000-000000000a01": { emoji: "🌹", bg: "#3D1A2A", accent: "#C2697A" },
  "00000000-0000-0000-0000-000000000a02": { emoji: "💜", bg: "#1A1A3D", accent: "#7C3AED" },
  "00000000-0000-0000-0000-000000000a03": { emoji: "🔥", bg: "#3D2A1A", accent: "#F59E0B" },
};

const DEFAULT_STYLE = { emoji: "✨", bg: "#1A1A20", accent: "#7C3AED" };

export default function AIDrawer() {
  const router = useRouter();
  const [personas, setPersonas] = useState<AiPersona[]>([]);
  const [loading, setLoading] = useState(true);
  const [isExpanded, setIsExpanded] = useState(false);

  // Animation: translateY drives the sheet position
  const translateY = useRef(new Animated.Value(0)).current;
  const expandedRef = useRef(false);

  // ── Load personas ─────────────────────────────────────────
  useEffect(() => {
    (async () => {
      const { data } = await supabase.rpc("get_ai_personas_for_feed");
      if (Array.isArray(data) && data.length > 0) {
        setPersonas(data);
      }
      setLoading(false);
    })();
  }, []);

  // ── Pan gesture ───────────────────────────────────────────
  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 8,
      onPanResponderMove: (_, g) => {
        // Clamp: can't go below collapsed or above expanded
        const range = EXPANDED_H - COLLAPSED_H;
        const baseOffset = expandedRef.current ? -range : 0;
        const newVal = Math.max(-range, Math.min(0, baseOffset + g.dy));
        translateY.setValue(newVal);
      },
      onPanResponderRelease: (_, g) => {
        const range = EXPANDED_H - COLLAPSED_H;
        if (expandedRef.current) {
          // Currently expanded → snap closed if dragged down enough
          if (g.dy > SNAP_THRESHOLD || g.vy > 0.5) {
            collapse();
          } else {
            expand();
          }
        } else {
          // Currently collapsed → snap open if dragged up enough
          if (g.dy < -SNAP_THRESHOLD || g.vy < -0.5) {
            expand();
          } else {
            collapse();
          }
        }
      },
    })
  ).current;

  const expand = useCallback(() => {
    expandedRef.current = true;
    setIsExpanded(true);
    Animated.spring(translateY, {
      toValue: -(EXPANDED_H - COLLAPSED_H),
      friction: 9,
      tension: 65,
      useNativeDriver: true,
    }).start();
  }, []);

  const collapse = useCallback(() => {
    expandedRef.current = false;
    setIsExpanded(false);
    Animated.spring(translateY, {
      toValue: 0,
      friction: 9,
      tension: 65,
      useNativeDriver: true,
    }).start();
  }, []);

  const toggle = useCallback(() => {
    if (expandedRef.current) collapse();
    else expand();
  }, []);

  const handleOpenChat = useCallback((personaId: string) => {
    collapse();
    router.push(`/resenhia/${personaId}`);
  }, []);

  // Don't render if no personas loaded
  if (loading || personas.length === 0) return null;

  return (
    <Animated.View
      style={[styles.sheet, { transform: [{ translateY }] }]}
      {...panResponder.panHandlers}
    >
      {/* ── Collapsed Chip ── */}
      <TouchableOpacity
        style={styles.chip}
        onPress={toggle}
        activeOpacity={0.85}
      >
        <View style={styles.chipDot} />
        <Text style={styles.chipIcon}>🤖</Text>
        <Text style={styles.chipText}>TREINAR LÁBIA</Text>
        <Text style={styles.chipAt}>@AI</Text>
        <Text style={styles.chipArrow}>{isExpanded ? "▾" : "▴"}</Text>
      </TouchableOpacity>

      {/* ── Expanded Content ── */}
      <View style={styles.expandedContent}>
        {/* Handle bar */}
        <View style={styles.handleBar} />

        <Text style={styles.expandedTitle}>Treine antes do date real</Text>
        <Text style={styles.expandedSub}>
          Pratique flerte e conversa com IAs. Nenhuma é pessoa real.
        </Text>

        {/* Agent cards */}
        <View style={styles.agentRow}>
          {personas.map((p) => {
            const visual = PERSONA_STYLE[p.user_id] ?? DEFAULT_STYLE;
            return (
              <TouchableOpacity
                key={p.user_id}
                style={[styles.agentCard, { borderColor: visual.accent + "55" }]}
                onPress={() => handleOpenChat(p.user_id)}
                activeOpacity={0.8}
              >
                {/* Avatar */}
                <View style={[styles.agentAvatar, { backgroundColor: visual.bg }]}>
                  {p.avatar_url ? (
                    <Image
                      source={{ uri: p.avatar_url }}
                      style={styles.agentAvatarImg}
                    />
                  ) : (
                    <Text style={styles.agentEmoji}>{visual.emoji}</Text>
                  )}
                  {/* AI badge */}
                  <View style={[styles.agentAiBadge, { backgroundColor: visual.accent }]}>
                    <Text style={styles.agentAiBadgeText}>IA</Text>
                  </View>
                </View>

                {/* Info */}
                <Text style={styles.agentName} numberOfLines={1}>
                  {p.name}
                </Text>
                <Text
                  style={[styles.agentTagline, { color: visual.accent }]}
                  numberOfLines={1}
                >
                  {p.tagline}
                </Text>

                {/* Tags */}
                <View style={styles.agentTags}>
                  {p.personality_tags.slice(0, 2).map((tag) => (
                    <View
                      key={tag}
                      style={[styles.agentTag, { borderColor: visual.accent + "44" }]}
                    >
                      <Text style={[styles.agentTagText, { color: visual.accent }]}>
                        {tag}
                      </Text>
                    </View>
                  ))}
                </View>

                {/* CTA */}
                <View style={[styles.agentCta, { backgroundColor: visual.accent + "22" }]}>
                  <Text style={[styles.agentCtaText, { color: visual.accent }]}>
                    Conversar →
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: EXPANDED_H,
    zIndex: 80,
  },

  // ── Collapsed Chip ────────────────────────────────────────
  chip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "center",
    backgroundColor: "rgba(26,26,32,0.88)",
    borderWidth: 1,
    borderColor: "rgba(124,58,237,0.35)",
    borderRadius: 28,
    paddingHorizontal: 18,
    paddingVertical: 10,
    gap: 8,
    // Neon glow
    shadowColor: "#7C3AED",
    shadowOffset: { width: 0, height: 0 },
    shadowRadius: 12,
    shadowOpacity: 0.3,
    elevation: 6,
  },
  chipDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#7C3AED",
    shadowColor: "#7C3AED",
    shadowOffset: { width: 0, height: 0 },
    shadowRadius: 4,
    shadowOpacity: 1,
  },
  chipIcon: { fontSize: 16 },
  chipText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#C4B5FD",
    letterSpacing: 1.2,
  },
  chipAt: {
    fontSize: 12,
    fontWeight: "800",
    color: "#7C3AED",
  },
  chipArrow: {
    fontSize: 10,
    color: "#7C3AED",
    marginLeft: 2,
  },

  // ── Expanded ──────────────────────────────────────────────
  expandedContent: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: "rgba(124,58,237,0.2)",
    paddingHorizontal: 16,
    paddingTop: 8,
    marginTop: 8,
  },
  handleBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: "center",
    marginBottom: 12,
  },
  expandedTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: COLORS.text,
    textAlign: "center",
  },
  expandedSub: {
    fontSize: 12,
    color: COLORS.textSecondary,
    textAlign: "center",
    marginTop: 4,
    marginBottom: 16,
  },

  // ── Agent Cards ───────────────────────────────────────────
  agentRow: {
    flexDirection: "row",
    gap: 10,
    justifyContent: "center",
  },
  agentCard: {
    flex: 1,
    maxWidth: 140,
    backgroundColor: COLORS.background,
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
    alignItems: "center",
  },
  agentAvatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8,
    position: "relative",
  },
  agentAvatarImg: {
    width: 52,
    height: 52,
    borderRadius: 26,
  },
  agentEmoji: { fontSize: 24 },
  agentAiBadge: {
    position: "absolute",
    bottom: -2,
    right: -4,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  agentAiBadgeText: {
    fontSize: 8,
    fontWeight: "900",
    color: "#FFF",
  },
  agentName: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.text,
    textAlign: "center",
  },
  agentTagline: {
    fontSize: 10,
    fontWeight: "600",
    textAlign: "center",
    marginTop: 2,
    marginBottom: 6,
  },
  agentTags: {
    flexDirection: "row",
    gap: 4,
    flexWrap: "wrap",
    justifyContent: "center",
    marginBottom: 8,
  },
  agentTag: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  agentTagText: {
    fontSize: 9,
    fontWeight: "600",
  },
  agentCta: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    width: "100%",
    alignItems: "center",
  },
  agentCtaText: {
    fontSize: 11,
    fontWeight: "700",
  },
});
