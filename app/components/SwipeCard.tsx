/**
 * SwipeCard.tsx
 * ─────────────────────────────────────────────────────────────
 * Card de descoberta premium (v2):
 *  • Multi-foto: tap zones esq/dir + barra segmentada (stories)
 *  • Gesto via react-native-gesture-handler (UI thread, 1:1)
 *  • Haptic ao cruzar o threshold de decisão
 *  • Scrim com LinearGradient real (web + native idênticos)
 *  • expo-image com crossfade + cache
 *  • Stamps VAMFO (verde) / NOPE (vermelho) via Reanimated
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, StyleSheet, Dimensions, Platform } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  interpolate,
  Extrapolation,
  runOnJS,
} from "react-native-reanimated";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import { COLORS, SIZES, TYPOGRAPHY, FONTS, GRADIENTS, SCRIM_LOCATIONS } from "../lib/theme";

// ─── Dimensões exportadas ─────────────────────────────────────
// Outros componentes (ex: index.tsx) importam para alinhar o
// card-por-baixo e o stage ao mesmo tamanho.
const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get("window");

export const CARD_W = Math.min(SCREEN_W - 32, 420);
export const CARD_H = Math.min(
  Math.round(CARD_W * (Platform.OS === "web" ? 1.55 : 1.38)),  // web: 2:3 · mobile: ligeiramente maior que 4:5
  Math.round(SCREEN_H * (Platform.OS === "web" ? 0.82 : 0.72)) // cap adaptativo por plataforma
);

// ─── Física do swipe ──────────────────────────────────────────
const SWIPE_THRESHOLD = 88;
const SWIPE_VELOCITY  = 420; // px/s (gesture-handler usa velocity absoluta)

// Spring realista: peso suave + overshooting mínimo
const SPRING_BACK = {
  damping: 14,
  stiffness: 130,
  mass: 0.85,
  overshootClamping: false,
};

// Fração da largura que funciona como tap zone de navegação de foto
const PHOTO_NAV_ZONE = 0.32;

// ─── Tipos ────────────────────────────────────────────────────
export type SwipeProfile = {
  id:                   string;
  name:                 string;
  birthday:             string | null;
  city:                 string | null;
  neighborhood:         string | null;
  job_title:            string | null;
  aura_score:           number;
  is_top_rated:         boolean;
  is_verified?:         boolean;
  is_recently_active?:  boolean;
  /** Perfil criado há <72h — destaque Fresh Faces (migration 058) */
  is_new_profile?:      boolean;
  interests:            string[];
  photo_url:            string | null;
  /** Todas as fotos em ordem de posição — habilita navegação no card */
  photo_urls?:          string[];
  availability_status:  string | null;
  distance_km:          number | null;
  is_blind_mode?:       boolean;
};

// ─── Configs visuais (espelham index.tsx) ─────────────────────
const AVAILABILITY_CONFIG: Record<string, { label: string; color: string }> = {
  bora_hoje:      { label: "🟢 Bora Hoje",    color: "#22C55E" },
  so_no_fds:      { label: "🟡 Só no FDS",    color: "#EAB308" },
  tomar_um_drink: { label: "🔵 Um Drink",     color: "#3B82F6" },
};

// ─── Helpers ──────────────────────────────────────────────────
function calcAge(birthday: string | null): number | null {
  if (!birthday) return null;
  const birth = new Date(birthday);
  const now   = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  if (
    now.getMonth() < birth.getMonth() ||
    (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate())
  ) age--;
  return age;
}

function distanceLabel(km: number): string {
  if (km < 1)   return "< 1 km";
  if (km <= 2)  return `${km} km · ~${Math.round(km * 12)} min a pé`;
  if (km <= 15) return `${km} km · ~${Math.round(km * 2)} min de carro`;
  return `${km} km · ~${Math.round(km * 1.5)} min de carro`;
}

const hapticImpact = () => {
  if (Platform.OS === "web") return;
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
};
const hapticSelect = () => {
  if (Platform.OS === "web") return;
  Haptics.selectionAsync().catch(() => {});
};

// ════════════════════════════════════════════════════════════════
//  COMPONENTE PRINCIPAL
// ════════════════════════════════════════════════════════════════
export default function SwipeCard({
  profile,
  onLike,
  onPass,
  onTap,
  globalBlind = false,
}: {
  profile:     SwipeProfile;
  onLike:      () => void;
  onPass:      () => void;
  onTap?:      () => void;
  globalBlind?: boolean;
}) {
  // ── Shared values (UI thread) ─────────────────────────────
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  // 0 = dentro do threshold, ±1 = zona de commit (para haptic único)
  const commitZone = useSharedValue(0);

  const age      = calcAge(profile.birthday);
  const availCfg = profile.availability_status
    ? AVAILABILITY_CONFIG[profile.availability_status]
    : null;
  const isBlind  = !!profile.is_blind_mode || globalBlind;

  // ── Multi-foto ────────────────────────────────────────────
  const photos: string[] = useMemo(
    () =>
      profile.photo_urls?.length
        ? profile.photo_urls
        : profile.photo_url
          ? [profile.photo_url]
          : [],
    [profile.photo_urls, profile.photo_url]
  );
  const [photoIndex, setPhotoIndex] = useState(0);
  const currentPhoto = photos[Math.min(photoIndex, photos.length - 1)] ?? null;

  // Prefetch da próxima foto para troca instantânea
  useEffect(() => {
    const next = photos[photoIndex + 1];
    if (next) Image.prefetch(next).catch(() => {});
  }, [photoIndex, photos]);

  // Refs para manter callbacks sempre atualizadas (evita stale closure)
  const onLikeRef = useRef(onLike);
  const onPassRef = useRef(onPass);
  const onTapRef  = useRef(onTap);
  onLikeRef.current = onLike;
  onPassRef.current = onPass;
  onTapRef.current  = onTap;

  // Tap: bordas navegam fotos, centro abre o perfil
  function handleTapAt(x: number) {
    if (photos.length > 1 && !isBlind) {
      if (x < CARD_W * PHOTO_NAV_ZONE) {
        if (photoIndex > 0) { hapticSelect(); setPhotoIndex(photoIndex - 1); }
        return;
      }
      if (x > CARD_W * (1 - PHOTO_NAV_ZONE)) {
        if (photoIndex < photos.length - 1) { hapticSelect(); setPhotoIndex(photoIndex + 1); }
        return;
      }
    }
    onTapRef.current?.();
  }

  function commitSwipe(dir: 1 | -1, velocityY: number) {
    if (dir > 0) onLikeRef.current();
    else         onPassRef.current();
    // Animação fly-off (puramente visual, sem callback)
    translateX.value = withTiming(dir * SCREEN_W * 1.6, { duration: 260 });
    translateY.value = withTiming(velocityY * 0.08, { duration: 260 });
  }

  // ── Gestos (UI thread via worklets) ───────────────────────
  const pan = Gesture.Pan()
    .activeOffsetX([-10, 10]) // não captura taps nem rolagem vertical
    .onUpdate((e) => {
      translateX.value = e.translationX;
      translateY.value = e.translationY * 0.22; // Y amortecido — mais realista

      // Haptic único ao entrar/sair da zona de commit
      const zone =
        e.translationX >  SWIPE_THRESHOLD ?  1 :
        e.translationX < -SWIPE_THRESHOLD ? -1 : 0;
      if (zone !== commitZone.value) {
        commitZone.value = zone;
        if (zone !== 0) runOnJS(hapticImpact)();
      }
    })
    .onEnd((e) => {
      const isSwipe =
        Math.abs(e.translationX) > SWIPE_THRESHOLD ||
        Math.abs(e.velocityX)    > SWIPE_VELOCITY;

      if (isSwipe) {
        const dir: 1 | -1 = (e.translationX || e.velocityX) > 0 ? 1 : -1;
        runOnJS(commitSwipe)(dir, e.velocityY);
      } else {
        commitZone.value = 0;
        // Spring-back com física: oscila levemente antes de parar
        translateX.value = withSpring(0, SPRING_BACK);
        translateY.value = withSpring(0, SPRING_BACK);
      }
    });

  const tap = Gesture.Tap()
    .maxDistance(12)
    .onEnd((e) => {
      runOnJS(handleTapAt)(e.x);
    });

  // Race: o primeiro gesto a ativar vence (pan exige 10px de arrasto)
  const gesture = Gesture.Race(pan, tap);

  // ── Animated styles ───────────────────────────────────────
  const cardStyle = useAnimatedStyle(() => {
    const rotate = interpolate(
      translateX.value,
      [-SCREEN_W / 2, 0, SCREEN_W / 2],
      [-15, 0, 15],
      Extrapolation.CLAMP
    );
    // Subtle scale-down while dragging — Tinder-like tactile feel
    const scale = interpolate(
      Math.abs(translateX.value),
      [0, SCREEN_W * 0.4],
      [1, 0.965],
      Extrapolation.CLAMP
    );
    return {
      transform: [
        { translateX: translateX.value },
        { translateY: translateY.value },
        { rotate: `${rotate}deg` },
        { scale },
      ],
    };
  });

  // Stamp "VAMFO": aparece ao arrastar para a direita
  const stampLikeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      translateX.value, [0, 56, 110], [0, 0.65, 1], Extrapolation.CLAMP
    ),
  }));

  // Stamp "NOPE": aparece ao arrastar para a esquerda
  const stampPassStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      translateX.value, [-110, -56, 0], [1, 0.65, 0], Extrapolation.CLAMP
    ),
  }));

  // ── Render ────────────────────────────────────────────────
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[styles.card, cardStyle]}>
        {/* ── Foto ────────────────────────────────────── */}
        <View style={styles.photoArea}>
          {currentPhoto ? (
            <Image
              source={{ uri: currentPhoto }}
              style={StyleSheet.absoluteFillObject}
              contentFit="cover"
              transition={160}
              recyclingKey={`${profile.id}-${photoIndex}`}
              blurRadius={isBlind ? 38 : 0}
            />
          ) : (
            <View style={[StyleSheet.absoluteFillObject, styles.photoEmpty]}>
              <Text style={styles.photoEmptyIcon}>{isBlind ? "👁️" : "📷"}</Text>
            </View>
          )}

          {/* Barra segmentada (stories) — só com 2+ fotos */}
          {photos.length > 1 && !isBlind && (
            <View style={styles.progressRow} pointerEvents="none">
              {photos.map((_, i) => (
                <View
                  key={i}
                  style={[
                    styles.progressSeg,
                    i === photoIndex ? styles.progressSegActive : null,
                  ]}
                />
              ))}
            </View>
          )}

          {/* Blind mode — frosted glass pill */}
          {isBlind && (
            <View style={styles.blindOverlay}>
              <View style={styles.blindGlass}>
                <Text style={styles.blindTitle}>👁️  Modo Às Cegas</Text>
                <Text style={styles.blindSub}>Decida pela vibe, não pela foto</Text>
              </View>
            </View>
          )}

          {/* Gradient scrim real */}
          <LinearGradient
            pointerEvents="none"
            colors={GRADIENTS.scrim}
            locations={SCRIM_LOCATIONS}
            style={[styles.scrim, { height: CARD_H * 0.62 }]}
          />

          {/* ── Conteúdo do card ──────────────────────── */}
          <View style={styles.content}>
            {/* Fresh Faces — novato <72h */}
            {profile.is_new_profile && !isBlind && (
              <View style={styles.newBadge}>
                <Text style={styles.newBadgeText}>✨ Novo por aqui</Text>
              </View>
            )}

            {/* Status badge */}
            {availCfg && (
              <View
                style={[
                  styles.availBadge,
                  {
                    backgroundColor: availCfg.color + "22",
                    borderColor: availCfg.color,
                  },
                ]}
              >
                <Text style={[styles.availBadgeText, { color: availCfg.color }]}>
                  {availCfg.label}
                </Text>
              </View>
            )}

            {/* Indicador "Online recentemente" */}
            {profile.is_recently_active && !isBlind && (
              <View style={styles.onlineRow}>
                <View style={styles.onlineDot} />
                <Text style={styles.onlineText}>Online recentemente</Text>
              </View>
            )}

            {/* Nome + idade + badges */}
            <View style={styles.nameRow}>
              <Text style={styles.cardName} numberOfLines={1}>
                {isBlind ? profile.name.split(" ")[0] : profile.name}
              </Text>
              {age !== null && (
                <Text style={styles.cardAge}>{age}</Text>
              )}
              {profile.is_verified && !isBlind && (
                <View style={styles.verifiedBadge}>
                  <Text style={styles.verifiedIcon}>✓</Text>
                </View>
              )}
              {profile.is_top_rated && (
                <Text style={styles.topRatedStar}>⭐</Text>
              )}
            </View>

            {/* Localização */}
            {!isBlind && (profile.city || profile.neighborhood) && (
              <Text style={styles.cardCity}>
                📍 {[profile.neighborhood, profile.city].filter(Boolean).join(", ")}
              </Text>
            )}

            {/* Distância */}
            {!isBlind && profile.distance_km != null && (
              <Text style={styles.cardDistance}>
                {distanceLabel(profile.distance_km)}
              </Text>
            )}

            {/* Tags */}
            <View style={styles.tagsRow}>
              {profile.aura_score > 0 && (
                <View style={styles.tagAura}>
                  <Text style={styles.tagAuraText}>
                    ⭐ {Number(profile.aura_score).toFixed(1)} aura
                  </Text>
                </View>
              )}
              {!isBlind && profile.job_title && (
                <View style={styles.tag}>
                  <Text style={styles.tagText}>{profile.job_title}</Text>
                </View>
              )}
              {profile.interests?.slice(0, 2).map((t) => (
                <View key={t} style={styles.tag}>
                  <Text style={styles.tagText}>{t}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* ── Stamps ─────────────────────────────────── */}
        <Animated.View style={[styles.stamp, styles.stampLike, stampLikeStyle]}>
          <View style={styles.stampLikeBg}>
            <Text style={styles.stampLikeText}>VAMFO</Text>
          </View>
        </Animated.View>
        <Animated.View style={[styles.stamp, styles.stampPass, stampPassStyle]}>
          <View style={styles.stampPassBg}>
            <Text style={styles.stampPassText}>NOPE</Text>
          </View>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

// ════════════════════════════════════════════════════════════════
//  STYLES
// ════════════════════════════════════════════════════════════════
const styles = StyleSheet.create({
  // ── Card container ──
  card: {
    width:  CARD_W,
    height: CARD_H,
    borderRadius: SIZES.radius.xl,
    overflow: "hidden",
    backgroundColor: COLORS.surface,
    // Sombra premium
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.52,
    shadowRadius: 26,
    elevation: 22,
  },

  // ── Foto ──
  photoArea: { flex: 1 },
  photoEmpty: {
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: COLORS.surfaceHigh,
  },
  photoEmptyIcon: { fontSize: 48, color: COLORS.textDisabled },

  // ── Barra segmentada de fotos ──
  progressRow: {
    position: "absolute",
    top: 10,
    left: 12,
    right: 12,
    flexDirection: "row",
    gap: 5,
    zIndex: 5,
  },
  progressSeg: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.32)",
  },
  progressSegActive: {
    backgroundColor: "#FFF",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.4,
    shadowRadius: 2,
  },

  // ── Blind mode ──
  blindOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 3,
  },
  blindGlass: {
    backgroundColor: "rgba(14,14,18,0.74)",
    borderWidth: 1,
    borderColor: "rgba(194,105,122,0.38)",
    borderRadius: 20,
    paddingHorizontal: 28,
    paddingVertical: 18,
    alignItems: "center",
  },
  blindTitle: {
    fontSize: 18,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.primaryLight,
    letterSpacing: 1.5,
    marginBottom: 6,
  },
  blindSub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: "center",
  },

  // ── Scrim ──
  scrim: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 2,
  },

  // ── Conteúdo ──
  content: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    paddingTop: 48,
    paddingBottom: 24,
    zIndex: 4,
  },
  availBadge: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
    marginBottom: 8,
  },
  newBadge: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(74, 222, 154, 0.16)",
    borderWidth: 1,
    borderColor: COLORS.success,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
    marginBottom: 8,
  },
  newBadgeText: {
    fontSize: 12,
    color: COLORS.success,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  availBadgeText: { fontSize: 12, fontWeight: TYPOGRAPHY.weight.bold },

  // ── Online recentemente ──
  onlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 5,
  },
  onlineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#22C55E",
    shadowColor: "#22C55E",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 4,
  },
  onlineText: {
    fontSize: 12,
    color: "#22C55E",
    fontWeight: TYPOGRAPHY.weight.semiBold,
    letterSpacing: 0.2,
  },

  // ── Badge de verificação ──
  verifiedBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    shadowRadius: 5,
  },
  verifiedIcon: {
    fontSize: 11,
    color: "#FFF",
    fontWeight: TYPOGRAPHY.weight.extraBold,
    lineHeight: 14,
  },

  // Tipografia — nome em serifa editorial (Fraunces), resto Inter
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  cardName: {
    fontSize: 32,
    fontFamily: FONTS.displayBold,
    color: "#FFF",
    letterSpacing: -0.5,
    textShadowColor: "rgba(0,0,0,0.55)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
    flexShrink: 1,
  },
  cardAge: {
    fontSize: 26,
    fontFamily: FONTS.sansMedium,
    color: "rgba(255,255,255,0.88)",
    textShadowColor: "rgba(0,0,0,0.45)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  topRatedStar: { fontSize: 18 },

  cardCity: {
    fontSize: 14,
    fontFamily: FONTS.sans,
    color: "rgba(255,255,255,0.78)",
    marginTop: 4,
    letterSpacing: 0.2,
  },
  cardDistance: {
    fontSize: 12,
    fontFamily: FONTS.sans,
    color: "rgba(255,255,255,0.55)",
    marginTop: 2,
    letterSpacing: 0.3,
  },

  // Tags
  tagsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 10,
  },
  tagAura: {
    backgroundColor: "rgba(194,105,122,0.22)",
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  tagAuraText: {
    fontSize: 11,
    color: COLORS.primaryLight,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: 0.3,
  },
  tag: {
    backgroundColor: "rgba(255,255,255,0.14)",
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  tagText: {
    fontSize: 11,
    color: "#FFF",
    fontWeight: TYPOGRAPHY.weight.semiBold,
    letterSpacing: 0.2,
  },

  // ── Stamps ──
  stamp: {
    position: "absolute",
    top: 44,
    zIndex: 10,
  },
  stampLike: {
    left: 16,
    transform: [{ rotate: "-12deg" }],
  },
  stampPass: {
    right: 16,
    transform: [{ rotate: "12deg" }],
  },
  stampLikeBg: {
    backgroundColor: "rgba(74, 222, 154, 0.18)",
    borderWidth: 3.5,
    borderColor: COLORS.success,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  stampPassBg: {
    backgroundColor: "rgba(224, 92, 108, 0.18)",
    borderWidth: 3.5,
    borderColor: COLORS.error,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  stampLikeText: {
    fontSize: 30,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.success,
    letterSpacing: 4,
  },
  stampPassText: {
    fontSize: 30,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.error,
    letterSpacing: 4,
  },
});
