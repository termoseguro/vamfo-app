/**
 * RadarGrid — Visão em grade tipo Grindr (cascade)
 *
 * Alternativa visual ao mapa Leaflet/react-native-maps. Mostra os
 * usuários próximos em colunas (2 mobile, 3 tablet, 4 desktop) com:
 *  • Foto com blur quando o user nao pode revelar
 *  • Intent tag badge no topo (cor do tag)
 *  • Dot online (last_seen_at < 5min) — Task 1.3 ligará isso
 *  • Distância / location_name
 *  • Quick Tap "Oi 👋" no canto (feature Grindr)
 *  • Aura pill quando aura_score > 0
 *
 * Recebe a MESMA lista que o mapa (`checkins` do radar.tsx) — a fonte
 * de verdade fica no parent. Aqui é só apresentação + ações.
 */

import { useMemo } from "react";
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";

// ─── Tipos compartilhados com radar.tsx ──────────────────────────
type IntentValue = "treino" | "drink" | "aberto" | "passagem" | null;

export type RadarGridItem = {
  id: string;
  user_id: string;
  location_name: string;
  expires_at: string;
  intent_tag: IntentValue;
  main_photo_url: string | null;
  /** Ímã ativo (migration 060) — card ganha aro dourado + chip 🧲 */
  has_magnet?: boolean;
  user: {
    id: string;
    name: string;
    is_verified: boolean;
    aura_score: number;
    is_top_rated: boolean;
    city: string | null;
    job_title: string | null;
    last_seen_at?: string | null; // ligado na Task 1.3
  };
};

// ─── Config visual das intents (mesma do RadarMap.web.tsx) ───────
const INTENT_CONFIG: Record<
  Exclude<IntentValue, null>,
  { color: string; label: string; icon: string }
> = {
  treino:   { color: "#F97316", label: "Treinando",  icon: "barbell-outline" },
  drink:    { color: "#3B82F6", label: "Drink",      icon: "beer-outline"    },
  aberto:   { color: "#22C55E", label: "Aberto",     icon: "chatbubble-outline" },
  passagem: { color: "#A78BFA", label: "Passagem",   icon: "flash-outline"   },
};

// ─── Breakpoints responsivos ────────────────────────────────────
function columnsFor(width: number): number {
  if (width >= 1280) return 5;
  if (width >= 1024) return 4;
  if (width >= 768)  return 3;
  return 2;
}

function isOnline(lastSeenAt?: string | null): boolean {
  if (!lastSeenAt) return false;
  const diff = Date.now() - new Date(lastSeenAt).getTime();
  return diff < 5 * 60_000; // 5 minutos
}

function presenceLabel(lastSeenAt?: string | null): string | null {
  if (!lastSeenAt) return null;
  const diff = Date.now() - new Date(lastSeenAt).getTime();
  if (diff < 60_000) return "agora";
  const min = Math.floor(diff / 60_000);
  if (min < 60) return `${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h`;
  return null;
}

// ════════════════════════════════════════════════════════════════
//  RADAR GRID
// ════════════════════════════════════════════════════════════════
export type RadarGridProps = {
  items: RadarGridItem[];
  currentUserId: string | undefined;
  canSeeAllPhotos: boolean;           // true se top_rated/max plan
  onUserPress: (userId: string) => void;
  onQuickTap: (item: RadarGridItem) => void;
  onReveal: (item: RadarGridItem) => void;
  revealPriceCoins: number;
  isHotZone: boolean;
};

export default function RadarGrid({
  items,
  currentUserId,
  canSeeAllPhotos,
  onUserPress,
  onQuickTap,
  onReveal,
  revealPriceCoins,
  isHotZone,
}: RadarGridProps) {
  const { width } = useWindowDimensions();

  const cols = useMemo(() => columnsFor(width), [width]);

  // Lista filtrada: tira o próprio user (ele tem painel separado)
  const visibleItems = useMemo(
    () => items.filter((i) => i.user_id !== currentUserId),
    [items, currentUserId]
  );

  if (visibleItems.length === 0) {
    return (
      <View style={styles.emptyWrap}>
        <Ionicons name="people-outline" size={48} color={COLORS.textDisabled} />
        <Text style={styles.emptyTitle}>Ninguém detectado ainda</Text>
        <Text style={styles.emptyHint}>
          Quando alguém fizer check-in por perto, aparece aqui.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.grid}>
      {visibleItems.map((item) => (
        <GridCard
          key={item.id}
          item={item}
          width={`${100 / cols}%` as any}
          canSeePhoto={canSeeAllPhotos}
          onPress={() => onUserPress(item.user_id)}
          onQuickTap={() => onQuickTap(item)}
          onReveal={() => onReveal(item)}
          revealPriceCoins={revealPriceCoins}
          isHotZone={isHotZone}
        />
      ))}
    </View>
  );
}

// ════════════════════════════════════════════════════════════════
//  GRID CARD
// ════════════════════════════════════════════════════════════════
function GridCard({
  item,
  width,
  canSeePhoto,
  onPress,
  onQuickTap,
  onReveal,
  revealPriceCoins,
  isHotZone,
}: {
  item: RadarGridItem;
  width: any;
  canSeePhoto: boolean;
  onPress: () => void;
  onQuickTap: () => void;
  onReveal: () => void;
  revealPriceCoins: number;
  isHotZone: boolean;
}) {
  const intent = item.intent_tag ? INTENT_CONFIG[item.intent_tag] : null;
  const online = isOnline(item.user.last_seen_at);
  const presence = presenceLabel(item.user.last_seen_at);
  const showBlur = !canSeePhoto && !!item.main_photo_url;

  return (
    <View style={[styles.cardWrap, { width }]}>
      <View style={[styles.card, item.has_magnet && styles.cardMagnet]}>
        {/* ── Foto ── */}
        <TouchableOpacity
          style={styles.photoWrap}
          activeOpacity={0.88}
          onPress={onPress}
        >
          {item.main_photo_url ? (
            <Image
              source={{ uri: item.main_photo_url }}
              style={styles.photo}
              blurRadius={showBlur ? 22 : 0}
            />
          ) : (
            <View style={[styles.photo, styles.noPhoto]}>
              <Ionicons
                name="person-outline"
                size={36}
                color={COLORS.textDisabled}
              />
            </View>
          )}

          {/* Scrim inferior */}
          <View style={styles.scrim} pointerEvents="none" />

          {/* Ímã ativo — top-left, acima do intent (é O sinal) */}
          {item.has_magnet && (
            <View style={styles.magnetBadge}>
              <Ionicons name="magnet" size={10} color="#0E0E12" />
              <Text style={styles.magnetBadgeText}>Ímã</Text>
            </View>
          )}

          {/* Intent tag — top-left (desce se o Ímã ocupa o topo) */}
          {intent && (
            <View
              style={[
                styles.intentBadge,
                { backgroundColor: intent.color + "DD", borderColor: intent.color },
                item.has_magnet && { top: 34 },
              ]}
            >
              <Ionicons name={intent.icon as any} size={10} color="#FFF" />
              <Text style={styles.intentText}>{intent.label}</Text>
            </View>
          )}

          {/* Online dot — top-right */}
          {online && (
            <View style={styles.onlineDotWrap}>
              <View style={styles.onlineDot} />
            </View>
          )}

          {/* Verified — top-right (abaixo do online se ambos) */}
          {item.user.is_verified && (
            <View
              style={[
                styles.verifiedBadge,
                online && { top: 32 },
              ]}
            >
              <Ionicons name="checkmark" size={10} color="#FFF" />
            </View>
          )}

          {/* Reveal blur overlay */}
          {showBlur && (
            <View style={styles.revealOverlay}>
              <TouchableOpacity
                style={styles.revealBtn}
                onPress={onReveal}
                activeOpacity={0.85}
              >
                <Ionicons name="lock-closed" size={14} color="#FFF" />
                <Text style={styles.revealText}>
                  {revealPriceCoins}c{isHotZone ? " 🔥" : ""}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Nome + meta sobre o scrim */}
          <View style={styles.bottomInfo} pointerEvents="none">
            <Text style={styles.name} numberOfLines={1}>
              {item.user.name}
            </Text>
            <View style={styles.metaRow}>
              {item.user.aura_score > 0 && (
                <>
                  <Ionicons name="star" size={9} color="#FFD700" />
                  <Text style={styles.metaText}>
                    {Number(item.user.aura_score).toFixed(1)}
                  </Text>
                </>
              )}
              {presence && (
                <Text style={styles.metaText}>
                  {item.user.aura_score > 0 ? " · " : ""}
                  {online ? "online" : `há ${presence}`}
                </Text>
              )}
            </View>
          </View>
        </TouchableOpacity>

        {/* ── Quick Tap "Oi 👋" — bottom-right floating ── */}
        <TouchableOpacity
          style={styles.quickTapBtn}
          onPress={onQuickTap}
          activeOpacity={0.8}
          accessibilityLabel={`Mandar Oi para ${item.user.name}`}
          accessibilityRole="button"
        >
          <Text style={styles.quickTapEmoji}>👋</Text>
        </TouchableOpacity>
      </View>

      {/* Location compacta abaixo do card */}
      <Text style={styles.locationLine} numberOfLines={1}>
        <Ionicons name="location-outline" size={10} color={COLORS.textDisabled} />
        {" "}{item.location_name}
      </Text>
    </View>
  );
}

// ════════════════════════════════════════════════════════════════
//  STYLES
// ════════════════════════════════════════════════════════════════
const styles = StyleSheet.create({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    width: "100%",
    paddingHorizontal: SIZES.padding.sm,
  },

  // ── Empty state ─────────────────────────────────────────────
  emptyWrap: {
    paddingVertical: SIZES.padding.xxl,
    paddingHorizontal: SIZES.padding.lg,
    alignItems: "center",
    gap: SIZES.gap.md,
  },
  emptyTitle: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    marginTop: SIZES.gap.sm,
  },
  emptyHint: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    textAlign: "center",
    maxWidth: 280,
    lineHeight: 20,
  },

  // ── Card wrapper (col) ──────────────────────────────────────
  cardWrap: {
    padding: SIZES.gap.xs,
  },
  card: {
    width: "100%",
    aspectRatio: 3 / 4,
    borderRadius: SIZES.radius.lg,
    overflow: "hidden",
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
    position: "relative",
  },
  // Ímã ativo: aro dourado + glow (o card "chama")
  cardMagnet: {
    borderWidth: 1.5,
    borderColor: "#FCD34D",
    shadowColor: "#FCD34D",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 10,
    elevation: 8,
  },

  photoWrap: {
    flex: 1,
    width: "100%",
    position: "relative",
  },
  photo: {
    width: "100%",
    height: "100%",
    backgroundColor: COLORS.surfaceHigh,
  },
  noPhoto: {
    alignItems: "center",
    justifyContent: "center",
  },

  // Scrim inferior pra texto ficar legível
  scrim: {
    position: "absolute",
    left: 0, right: 0, bottom: 0,
    height: "55%",
    backgroundColor: "transparent",
    // gradient pseudo: dark layer
    // RN não tem linear-gradient nativo — uso overlay sólido sutil
    // (no web fica OK; no mobile podemos trocar por expo-linear-gradient depois)
    shadowColor: "#000",
  },

  // Ímã badge — top-left (dourado, acima do intent)
  magnetBadge: {
    position: "absolute",
    top: 8,
    left: 8,
    zIndex: 3,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "#FCD34D",
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  magnetBadgeText: {
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#0E0E12",
    letterSpacing: 0.4,
  },

  // Intent badge — top-left
  intentBadge: {
    position: "absolute",
    top: 8,
    left: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
  },
  intentText: {
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: "#FFF",
    letterSpacing: 0.2,
  },

  // Online dot — top-right
  onlineDotWrap: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "rgba(14,14,18,0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  onlineDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#22C55E",
    shadowColor: "#22C55E",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 4,
  },

  // Verified — top-right (slot 2)
  verifiedBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },

  // Reveal overlay
  revealOverlay: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(14,14,18,0.25)",
  },
  revealBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: SIZES.radius.full,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 6,
  },
  revealText: {
    color: "#FFF",
    fontWeight: TYPOGRAPHY.weight.bold,
    fontSize: SIZES.font.sm,
  },

  // Bottom info (nome + meta)
  bottomInfo: {
    position: "absolute",
    left: 8,
    right: 36, // espaço pro quickTap
    bottom: 8,
  },
  name: {
    color: "#FFF",
    fontSize: SIZES.font.md,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    letterSpacing: -0.3,
    textShadowColor: "rgba(0,0,0,0.8)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    marginTop: 2,
  },
  metaText: {
    color: "#F2F2F5",
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    textShadowColor: "rgba(0,0,0,0.8)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },

  // Quick Tap — bottom-right
  quickTapBtn: {
    position: "absolute",
    right: 6,
    bottom: 6,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(14,14,18,0.72)",
    borderWidth: 1,
    borderColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 6,
    elevation: 4,
  },
  quickTapEmoji: {
    fontSize: 16,
  },

  locationLine: {
    fontSize: 10,
    color: COLORS.textDisabled,
    marginTop: 4,
    paddingHorizontal: 2,
  },
});
