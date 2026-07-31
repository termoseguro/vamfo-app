/**
 * ResenhiaBubble.tsx — Componentes visuais do chat ResenhIA
 *
 * Exporta:
 *  • ChatBubble — bubble premium com entry animation (slide+fade)
 *      - User: backdrop accent rosa, sombra colorida
 *      - AI:  surface + glow lateral accent + nome da persona
 *  • QuickReplies — 3 chips animados após cada mensagem da IA
 *  • IceBreakersPanel — 3 sugestões clicáveis no empty state
 *
 * Tudo Reanimated 3, haptic-ready.
 */

import { useEffect } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  withSpring,
  interpolate,
  Extrapolation,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";

let Haptics: any = null;
try { Haptics = require("expo-haptics"); } catch {}
const tap = (s: "light" | "medium" = "light") =>
  Haptics?.impactAsync?.(s).catch(() => {});

// ════════════════════════════════════════════════════════════════
//  CHAT BUBBLE — entry animation slide+fade
// ════════════════════════════════════════════════════════════════
export type ChatBubbleProps = {
  role: "user" | "assistant";
  content: string;
  time: string;
  accent: string;
  aiName?: string;
  animate?: boolean;
};

export function ChatBubble({
  role, content, time, accent, aiName, animate = true,
}: ChatBubbleProps) {
  const isUser = role === "user";

  const op   = useSharedValue(animate ? 0 : 1);
  const transY = useSharedValue(animate ? 12 : 0);

  useEffect(() => {
    if (!animate) return;
    op.value     = withTiming(1,  { duration: 280 });
    transY.value = withSpring(0, { damping: 14, stiffness: 140 });
  }, []); // eslint-disable-line

  const style = useAnimatedStyle(() => ({
    opacity: op.value,
    transform: [{ translateY: transY.value }],
  }));

  return (
    <Animated.View style={[styles.row, isUser ? styles.rowEnd : styles.rowStart, style]}>
      <View
        style={[
          styles.bubble,
          isUser
            ? [styles.bubbleUser, { backgroundColor: accent, shadowColor: accent }]
            : [styles.bubbleAi, { borderColor: accent + "33", shadowColor: accent }],
        ]}
      >
        {/* Tail SVG-ish corner (apenas border-radius diferente no canto) */}
        {!isUser && aiName && (
          <View style={styles.aiHeaderRow}>
            <View style={[styles.aiBadge, { backgroundColor: accent + "22" }]}>
              <Text style={[styles.aiBadgeText, { color: accent }]}>IA</Text>
            </View>
            <Text style={[styles.aiName, { color: accent }]} numberOfLines={1}>
              {aiName}
            </Text>
          </View>
        )}
        <Text style={[styles.text, isUser && styles.textUser]}>{content}</Text>
        <Text style={[styles.time, isUser && styles.timeUser]}>{time}</Text>
      </View>
    </Animated.View>
  );
}

// ════════════════════════════════════════════════════════════════
//  QUICK REPLIES — chips after AI message
// ════════════════════════════════════════════════════════════════
export type QuickRepliesProps = {
  options: string[];
  accent: string;
  onPick: (text: string) => void;
};

export function QuickReplies({ options, accent, onPick }: QuickRepliesProps) {
  const op = useSharedValue(0);

  useEffect(() => {
    op.value = withDelay(180, withTiming(1, { duration: 380 }));
  }, []); // eslint-disable-line

  const style = useAnimatedStyle(() => ({
    opacity: op.value,
    transform: [{ translateY: interpolate(op.value, [0, 1], [10, 0], Extrapolation.CLAMP) }],
  }));

  return (
    <Animated.View style={[styles.quickRow, style]}>
      {options.map((o, i) => (
        <QuickChip
          key={`${i}-${o}`}
          text={o}
          accent={accent}
          delay={i * 90}
          onPress={() => { tap("light"); onPick(o); }}
        />
      ))}
    </Animated.View>
  );
}

function QuickChip({
  text, accent, delay, onPress,
}: { text: string; accent: string; delay: number; onPress: () => void }) {
  const op = useSharedValue(0);
  useEffect(() => {
    op.value = withDelay(delay, withTiming(1, { duration: 260 }));
  }, []); // eslint-disable-line
  const style = useAnimatedStyle(() => ({
    opacity: op.value,
    transform: [{ scale: 0.94 + op.value * 0.06 }],
  }));
  return (
    <Animated.View style={style}>
      <TouchableOpacity
        style={[styles.quickChip, { borderColor: accent + "55" }]}
        onPress={onPress}
        activeOpacity={0.75}
        accessibilityRole="button"
      >
        <Text style={[styles.quickChipText, { color: accent }]}>{text}</Text>
      </TouchableOpacity>
    </Animated.View>
  );
}

// ════════════════════════════════════════════════════════════════
//  ICE BREAKERS PANEL — empty state
// ════════════════════════════════════════════════════════════════
export type IceBreakersPanelProps = {
  options: string[];
  accent: string;
  onPick: (text: string) => void;
};

export function IceBreakersPanel({ options, accent, onPick }: IceBreakersPanelProps) {
  return (
    <View style={styles.iceWrap}>
      <View style={styles.iceHeaderRow}>
        <Ionicons name="sparkles" size={13} color={accent} />
        <Text style={[styles.iceHeader, { color: accent }]}>
          QUEBRA O GELO
        </Text>
      </View>

      {options.map((o, i) => (
        <IceItem
          key={`${i}-${o}`}
          text={o}
          accent={accent}
          delay={i * 120}
          onPress={() => { tap("light"); onPick(o); }}
        />
      ))}

      <Text style={styles.iceHint}>
        Toca em uma sugestão pra enviar, ou escreve a sua.
      </Text>
    </View>
  );
}

function IceItem({
  text, accent, delay, onPress,
}: { text: string; accent: string; delay: number; onPress: () => void }) {
  const op   = useSharedValue(0);
  const trY = useSharedValue(8);

  useEffect(() => {
    op.value  = withDelay(delay, withTiming(1, { duration: 380 }));
    trY.value = withDelay(delay, withSpring(0, { damping: 14, stiffness: 140 }));
  }, []); // eslint-disable-line

  const style = useAnimatedStyle(() => ({
    opacity: op.value,
    transform: [{ translateY: trY.value }],
  }));

  return (
    <Animated.View style={style}>
      <TouchableOpacity
        style={[styles.iceItem, { borderColor: accent + "44" }]}
        onPress={onPress}
        activeOpacity={0.8}
        accessibilityRole="button"
      >
        <Text style={styles.iceItemText} numberOfLines={2}>
          {text}
        </Text>
        <Ionicons name="arrow-up-circle" size={20} color={accent} />
      </TouchableOpacity>
    </Animated.View>
  );
}

// ════════════════════════════════════════════════════════════════
//  STYLES
// ════════════════════════════════════════════════════════════════
const styles = StyleSheet.create({
  // ── Bubble ─────────────────────────────────────────────────
  row: {
    flexDirection: "row",
    marginBottom: SIZES.gap.sm + 2,
  },
  rowStart: { justifyContent: "flex-start" },
  rowEnd:   { justifyContent: "flex-end" },

  bubble: {
    maxWidth: "82%",
    borderRadius: SIZES.radius.lg + 2,
    paddingHorizontal: 13,
    paddingTop: 9,
    paddingBottom: 8,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 3,
  },
  bubbleUser: {
    borderBottomRightRadius: 6,
    shadowOpacity: 0.38,
  },
  bubbleAi: {
    backgroundColor: COLORS.surface,
    borderBottomLeftRadius: 6,
    borderWidth: 1,
    shadowOpacity: 0.22,
  },

  aiHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 5,
  },
  aiBadge: {
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  aiBadgeText: {
    fontSize: 8,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    letterSpacing: 1,
  },
  aiName: {
    fontSize: SIZES.font.xs,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: 0.3,
  },

  text: {
    fontSize: SIZES.font.sm + 1,
    color: COLORS.text,
    lineHeight: 21,
  },
  textUser: { color: "#FFF" },
  time: {
    fontSize: 9,
    color: COLORS.textDisabled,
    alignSelf: "flex-end",
    marginTop: 4,
  },
  timeUser: { color: "rgba(255,255,255,0.65)" },

  // ── Quick replies ──────────────────────────────────────────
  quickRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    paddingHorizontal: SIZES.padding.md,
    paddingTop: 4,
    paddingBottom: 8,
  },
  quickChip: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  quickChipText: {
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },

  // ── Ice breakers ───────────────────────────────────────────
  iceWrap: {
    width: "100%",
    paddingHorizontal: SIZES.padding.md,
    paddingTop: SIZES.padding.lg,
    gap: 8,
  },
  iceHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 6,
  },
  iceHeader: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    letterSpacing: 1.6,
  },
  iceItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderRadius: SIZES.radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  iceItemText: {
    flex: 1,
    fontSize: 14,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.medium,
    lineHeight: 19,
  },
  iceHint: {
    fontSize: 11,
    color: COLORS.textDisabled,
    fontStyle: "italic",
    textAlign: "center",
    marginTop: 10,
  },
});
