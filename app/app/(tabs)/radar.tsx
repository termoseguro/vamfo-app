/**
 * VAMFO — Radar V2
 * app/(tabs)/radar.tsx
 *
 * UI premium hiper-localizada:
 *  • BottomSheet drag nativo (Reanimated 3) substituindo Modal
 *  • Tags de Intenção (LFG): Treinando / Tomando algo / Aberto / Passagem
 *  • Duration picker: 1h / 2h / 4h
 *  • SuperBoostFAB: botão flutuante com ring pulsante quando ativo
 *  • Cards com intent_tag visível + Ionicons
 *  • Empty state gamificado (convida ao check-in)
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Modal,
  Alert,
  ActivityIndicator,
  Image,
  Dimensions,
  ScrollView,
} from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  withRepeat,
  withSequence,
  interpolate,
  Extrapolation,
  runOnJS,
} from "react-native-reanimated";
import { GestureDetector, Gesture } from "react-native-gesture-handler";
import * as Location from "expo-location";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";
import RadarMap from "../../components/RadarMap";
import type { RadarMapUser, HeatmapZone } from "../../components/RadarMap";
import RadarGrid, { type RadarGridItem } from "../../components/RadarGrid";
import VamfoMatchModal from "../../components/VamfoMatchModal";
import MagnetSheet from "../../components/MagnetSheet";
import { fetchPremiumTier, tierCovers, type PremiumTier } from "../../lib/premiumAccess";

// ─── Haptics ─────────────────────────────────────────────────
let Haptics: any = null;
try { Haptics = require("expo-haptics"); } catch {}
const impact = (style: "light" | "medium" | "heavy" = "light") =>
  Haptics?.impactAsync?.(style).catch(() => {});

// ─── Dimensões ───────────────────────────────────────────────
const { height: SCREEN_H, width: SCREEN_W } = Dimensions.get("window");
const SHEET_PEEK      = 96;   // altura visível quando fechado
const SHEET_OPEN      = SCREEN_H * 0.72;
const SHEET_SNAP_MID  = SCREEN_H * 0.42;

// ─── Intent tags ─────────────────────────────────────────────
const INTENT_TAGS = [
  { value: "treino",   label: "Treinando",          icon: "barbell-outline",   color: "#F97316" },
  { value: "drink",    label: "Tomando algo",        icon: "beer-outline",      color: "#3B82F6" },
  { value: "aberto",   label: "Aberto a conversas",  icon: "chatbubble-outline", color: "#22C55E" },
  { value: "passagem", label: "Só de passagem",      icon: "flash-outline",     color: "#A78BFA" },
] as const;

type IntentValue = typeof INTENT_TAGS[number]["value"] | null;

const DURATION_OPTIONS = [
  { value: 1 as const, label: "1h"  },
  { value: 2 as const, label: "2h"  },
  { value: 4 as const, label: "4h"  },
];

// ─── Advance Pin: opções de horário (super+ apenas) ──────────
const ADVANCE_TIME_OPTIONS = [
  { label: "Daqui a 1h",    hoursFromNow: 1 },
  { label: "Daqui a 2h",    hoursFromNow: 2 },
  { label: "Daqui a 3h",    hoursFromNow: 3 },
  { label: "Hoje à noite",  fixedHour: 20   },
  { label: "Amanhã à tarde", fixedHour: 14, tomorrow: true },
] as const;

// ─── Types ────────────────────────────────────────────────────
type CheckinUser = {
  id: string;
  name: string;
  is_verified: boolean;
  aura_score: number;
  is_top_rated: boolean;
  city: string | null;
  job_title: string | null;
  last_seen_at: string | null;
};

type Checkin = {
  id: string;
  user_id: string;
  location_name: string;
  expires_at: string;
  intent_tag: IntentValue;
  user: CheckinUser;
  main_photo_url: string | null;
  has_magnet?: boolean; // Ímã ativo (migration 060)
};

// ─── Helpers ─────────────────────────────────────────────────
function timeRemaining(expiresAt: string): string {
  const diff = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0) return "Expirado";
  const hours   = Math.floor(diff / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  if (hours > 0) return `${hours}h ${minutes}min`;
  return `${minutes}min`;
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000)  return "agora há pouco";
  const min = Math.floor(diff / 60_000);
  if (min < 60)       return `${min}min atrás`;
  const hours = Math.floor(min / 60);
  if (hours < 24)     return `${hours}h atrás`;
  return `${Math.floor(hours / 24)}d atrás`;
}

function getIntentConfig(value: IntentValue) {
  return INTENT_TAGS.find((t) => t.value === value) ?? null;
}

// ════════════════════════════════════════════════════════════════
//  INTENT TAG PICKER
// ════════════════════════════════════════════════════════════════
function IntentTagPicker({
  selected,
  onSelect,
}: {
  selected: IntentValue;
  onSelect: (v: IntentValue) => void;
}) {
  return (
    <View style={tagStyles.root}>
      <Text style={tagStyles.label}>O que você está fazendo?</Text>
      <View style={tagStyles.row}>
        {INTENT_TAGS.map((tag) => {
          const active = selected === tag.value;
          return (
            <TouchableOpacity
              key={tag.value}
              style={[
                tagStyles.chip,
                active && { backgroundColor: tag.color + "22", borderColor: tag.color },
              ]}
              onPress={() => {
                impact("light");
                onSelect(active ? null : tag.value);
              }}
              activeOpacity={0.8}
            >
              <Ionicons
                name={tag.icon as any}
                size={16}
                color={active ? tag.color : COLORS.textSecondary}
              />
              <Text
                style={[
                  tagStyles.chipText,
                  active && { color: tag.color, fontWeight: TYPOGRAPHY.weight.bold },
                ]}
              >
                {tag.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const tagStyles = StyleSheet.create({
  root: { marginBottom: SIZES.padding.md },
  label: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    marginBottom: SIZES.gap.sm,
  },
  row: { flexDirection: "row", flexWrap: "wrap", gap: SIZES.gap.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: COLORS.surface,
  },
  chipText: {
    fontSize: SIZES.font.sm - 1,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
});

// ════════════════════════════════════════════════════════════════
//  DURATION PICKER
// ════════════════════════════════════════════════════════════════
function DurationPicker({
  selected,
  onSelect,
}: {
  selected: 1 | 2 | 4;
  onSelect: (v: 1 | 2 | 4) => void;
}) {
  return (
    <View style={durStyles.root}>
      <Text style={durStyles.label}>Duração do check-in</Text>
      <View style={durStyles.row}>
        {DURATION_OPTIONS.map((opt) => {
          const active = selected === opt.value;
          return (
            <TouchableOpacity
              key={opt.value}
              style={[durStyles.btn, active && durStyles.btnActive]}
              onPress={() => { impact("light"); onSelect(opt.value); }}
              activeOpacity={0.8}
            >
              <Text style={[durStyles.btnText, active && durStyles.btnTextActive]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const durStyles = StyleSheet.create({
  root: { marginBottom: SIZES.padding.md },
  label: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    marginBottom: SIZES.gap.sm,
  },
  row: { flexDirection: "row", gap: SIZES.gap.sm },
  btn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: SIZES.radius.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: "center",
  },
  btnActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryGlow,
  },
  btnText: {
    fontSize: SIZES.font.md,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  btnTextActive: {
    color: COLORS.primaryLight,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
});

// ════════════════════════════════════════════════════════════════
//  SUPER BOOST FAB
// ════════════════════════════════════════════════════════════════
function SuperBoostFAB({
  active,
  minutesLeft,
  coins,
  onPress,
}: {
  active: boolean;
  minutesLeft: number;
  coins: number;
  onPress: () => void;
}) {
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (active) {
      pulse.value = withRepeat(
        withSequence(
          withTiming(1.18, { duration: 700 }),
          withTiming(1,    { duration: 700 }),
        ),
        -1,
        false
      );
    } else {
      pulse.value = withTiming(1, { duration: 300 });
    }
  }, [active]);

  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
    opacity: interpolate(pulse.value, [1, 1.18], [0.55, 0], Extrapolation.CLAMP),
  }));

  const btnStyle = useAnimatedStyle(() => ({
    transform: [{ scale: active ? pulse.value * 0.92 + 0.08 : 1 }],
  }));

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      style={fabStyles.wrapper}
    >
      {/* Ring pulsante */}
      {active && (
        <Animated.View style={[fabStyles.ring, ringStyle]} />
      )}
      <Animated.View style={[fabStyles.btn, active && fabStyles.btnActive, btnStyle]}>
        <Ionicons
          name="flash"
          size={22}
          color={active ? "#FFD700" : COLORS.textSecondary}
        />
        <Text style={[fabStyles.label, active && fabStyles.labelActive]}>
          {active ? `${minutesLeft}min` : `${coins}c`}
        </Text>
      </Animated.View>
    </TouchableOpacity>
  );
}

const fabStyles = StyleSheet.create({
  wrapper: {
    position: "absolute",
    right: SIZES.padding.md,
    bottom: SHEET_PEEK + SIZES.padding.md,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 20,
  },
  ring: {
    position: "absolute",
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 3,
    borderColor: "#FFD700",
    shadowColor: "#FFD700",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 14,
  },
  btn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 8,
  },
  btnActive: {
    borderColor: "#FFD700",
    backgroundColor: "rgba(255,215,0,0.1)",
    shadowColor: "#FFD700",
    shadowOpacity: 0.5,
    shadowRadius: 12,
  },
  label: {
    fontSize: 9,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: 0.5,
  },
  labelActive: { color: "#FFD700" },
});

// ════════════════════════════════════════════════════════════════
//  RADAR USER CARD
// ════════════════════════════════════════════════════════════════
function RadarUserCard({
  item,
  isMe,
  alreadyLiked,
  canSeePhoto,
  radarPrices,
  isHotZone,
  onPress,
  onLike,
  onReveal,
}: {
  item: Checkin;
  isMe: boolean;
  alreadyLiked: boolean;
  canSeePhoto: boolean;
  radarPrices: { reveal: number; boost4h: number; boost6h: number };
  isHotZone: boolean;
  onPress: () => void;
  onLike: () => void;
  onReveal: () => void;
}) {
  const showBlur = !canSeePhoto && !!item.main_photo_url;
  const intentCfg = getIntentConfig(item.intent_tag);

  return (
    <View style={cardStyles.root}>
      {/* Foto */}
      <TouchableOpacity
        style={cardStyles.photoWrap}
        onPress={onPress}
        activeOpacity={isMe ? 1 : 0.88}
        disabled={isMe}
      >
        {item.main_photo_url ? (
          <>
            <Image
              source={{ uri: item.main_photo_url }}
              style={cardStyles.photo}
              blurRadius={showBlur ? 26 : 0}
            />
            {showBlur && (
              <View style={cardStyles.lockOverlay}>
                <View style={cardStyles.lockGlass}>
                  <Ionicons name="lock-closed" size={28} color={COLORS.primaryLight} />
                  <TouchableOpacity style={cardStyles.revealBtn} onPress={onReveal}>
                    <Text style={cardStyles.revealText}>
                      Revelar · {radarPrices.reveal} coins{isHotZone ? " 🔥" : ""}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </>
        ) : (
          <View style={[cardStyles.photo, cardStyles.noPhoto]}>
            <Ionicons name="person-outline" size={42} color={COLORS.textDisabled} />
          </View>
        )}

        {/* Intent tag badge — canto superior esquerdo */}
        {intentCfg && (
          <View style={[cardStyles.intentBadge, { backgroundColor: intentCfg.color + "22", borderColor: intentCfg.color }]}>
            <Ionicons name={intentCfg.icon as any} size={11} color={intentCfg.color} />
            <Text style={[cardStyles.intentText, { color: intentCfg.color }]}>
              {intentCfg.label}
            </Text>
          </View>
        )}
      </TouchableOpacity>

      {/* Info */}
      <View style={cardStyles.info}>
        <TouchableOpacity
          style={cardStyles.nameRow}
          onPress={onPress}
          disabled={isMe}
          activeOpacity={0.7}
        >
          <Text style={cardStyles.name}>
            {isMe ? `${item.user.name} (Você)` : item.user.name}
          </Text>
          {item.user.is_verified && (
            <View style={cardStyles.verifiedDot}>
              <Ionicons name="checkmark" size={10} color="#FFF" />
            </View>
          )}
          {item.user.aura_score > 0 && (
            <View style={cardStyles.auraPill}>
              <Ionicons name="star" size={10} color="#FFD700" />
              <Text style={cardStyles.auraText}>
                {Number(item.user.aura_score).toFixed(1)}
              </Text>
            </View>
          )}
        </TouchableOpacity>

        {item.user.job_title && (
          <Text style={cardStyles.detail}>{item.user.job_title}</Text>
        )}

        <View style={cardStyles.metaRow}>
          <Ionicons name="location-outline" size={12} color={COLORS.textDisabled} />
          <Text style={cardStyles.location} numberOfLines={1}>
            {item.location_name}
          </Text>
        </View>

        <View style={cardStyles.metaRow}>
          <Ionicons name="time-outline" size={12} color={COLORS.primary} />
          <Text style={cardStyles.timeLeft}>{timeRemaining(item.expires_at)}</Text>
        </View>

        {!isMe && (
          <TouchableOpacity
            style={[cardStyles.likeBtn, alreadyLiked && cardStyles.likeBtnDone]}
            onPress={onLike}
            disabled={alreadyLiked}
            activeOpacity={0.85}
          >
            <Ionicons
              name={alreadyLiked ? "heart" : "heart-outline"}
              size={16}
              color={alreadyLiked ? COLORS.textDisabled : "#FFF"}
            />
            <Text style={[cardStyles.likeText, alreadyLiked && cardStyles.likeTextDone]}>
              {alreadyLiked ? "Curtido" : "Curtir"}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const cardStyles = StyleSheet.create({
  root: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    marginBottom: SIZES.gap.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 6,
  },
  photoWrap: { width: "100%" },
  photo: {
    width: "100%",
    aspectRatio: 4 / 3,
    backgroundColor: COLORS.surfaceHigh,
  },
  noPhoto: { justifyContent: "center", alignItems: "center" },
  lockOverlay: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.18)",
  },
  lockGlass: {
    backgroundColor: "rgba(14,14,18,0.78)",
    borderWidth: 1,
    borderColor: "rgba(194,105,122,0.35)",
    borderRadius: SIZES.radius.xl,
    paddingHorizontal: 24,
    paddingVertical: 20,
    alignItems: "center",
    gap: SIZES.gap.md,
  },
  revealBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: SIZES.padding.md,
    paddingVertical: 10,
  },
  revealText: {
    color: "#FFF",
    fontWeight: TYPOGRAPHY.weight.bold,
    fontSize: SIZES.font.sm,
  },
  intentBadge: {
    position: "absolute",
    top: 10,
    left: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 9,
    paddingVertical: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 3,
  },
  intentText: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: 0.2,
  },
  info: {
    paddingHorizontal: SIZES.padding.md,
    paddingVertical: SIZES.padding.sm + 4,
    gap: SIZES.gap.xs + 2,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.gap.sm,
    flexWrap: "wrap",
  },
  name: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    letterSpacing: -0.3,
  },
  verifiedDot: {
    width: 18, height: 18, borderRadius: 9,
    backgroundColor: COLORS.primary,
    alignItems: "center", justifyContent: "center",
  },
  auraPill: {
    flexDirection: "row", alignItems: "center", gap: 3,
    backgroundColor: "rgba(255,215,0,0.12)",
    borderWidth: 1, borderColor: "rgba(255,215,0,0.25)",
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 7, paddingVertical: 3,
  },
  auraText: {
    fontSize: 11, fontWeight: TYPOGRAPHY.weight.bold, color: "#FFD700",
  },
  detail: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  location: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    flex: 1,
  },
  timeLeft: {
    fontSize: SIZES.font.sm - 1,
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  likeBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SIZES.gap.sm,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.md,
    paddingVertical: 12,
    marginTop: SIZES.gap.sm,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 6,
  },
  likeBtnDone: {
    backgroundColor: COLORS.surfaceHigh,
    shadowOpacity: 0,
    elevation: 0,
  },
  likeText: {
    color: "#FFF",
    fontWeight: TYPOGRAPHY.weight.bold,
    fontSize: SIZES.font.md,
  },
  likeTextDone: { color: COLORS.textDisabled },
});

// ════════════════════════════════════════════════════════════════
//  MAIN COMPONENT
// ════════════════════════════════════════════════════════════════
export default function Radar() {
  const { user, profile } = useAuth();
  const router = useRouter();

  // ── Data state ───────────────────────────────────────────────
  const [checkins, setCheckins]   = useState<Checkin[]>([]);
  const [loading, setLoading]     = useState(true);
  const [myCheckin, setMyCheckin] = useState<Checkin | null>(null);
  const [coins, setCoins]         = useState(0);
  const [likedIds, setLikedIds]   = useState<Set<string>>(new Set());
  const [isHotZone, setIsHotZone] = useState(false);
  const [radarPrices, setRadarPrices] = useState({ reveal: 50, boost4h: 30, boost6h: 50 });

  // ── Ímã (migration 060) ──────────────────────────────────────
  const [magnetOpen, setMagnetOpen]             = useState(false);
  const [magnetActivating, setMagnetActivating] = useState(false);
  const [magnetInfo, setMagnetInfo] = useState<{
    active: boolean;
    magnet_until: string | null;
    cost: number;
    duration_min: number;
  }>({ active: false, magnet_until: null, cost: 80, duration_min: 60 });

  async function fetchMagnetStatus() {
    // Falha silenciosa se a migration 060 não estiver aplicada
    supabase.rpc("magnet_status").then(
      ({ data }) => {
        if (data) {
          setMagnetInfo({
            active: !!data.active,
            magnet_until: data.magnet_until ?? null,
            cost: data.cost ?? 80,
            duration_min: data.duration_min ?? 60,
          });
        }
      },
      () => {}
    );
  }

  async function handleActivateMagnet() {
    if (magnetActivating) return;
    setMagnetActivating(true);
    const { data, error } = await supabase.rpc("activate_magnet");
    setMagnetActivating(false);

    if (error || !data?.success) {
      if (data?.error === "insufficient_coins") {
        setMagnetOpen(false);
        router.push(
          `/paywall?reason=insufficient_coins&required=${data.required ?? magnetInfo.cost}` as any
        );
        return;
      }
      if (data?.error === "not_verified") {
        Alert.alert("Verificação necessária", "O Ímã fica disponível após sua verificação ser aprovada.");
        return;
      }
      Alert.alert("Ops", "Não foi possível ativar o Ímã agora. Tenta de novo.");
      return;
    }

    impact("heavy");
    setCoins(data.new_balance ?? coins);
    setMagnetInfo((prev) => ({
      ...prev,
      active: true,
      magnet_until: data.magnet_until ?? prev.magnet_until,
    }));
    setMagnetOpen(false);
    Alert.alert(
      "Ímã ligado! 🧲",
      data.notified > 0
        ? `${data.notified} ${data.notified === 1 ? "pessoa que cruzou seu caminho foi avisada" : "pessoas que cruzaram seu caminho foram avisadas"}. Seu card está em dourado no Radar delas.`
        : "Seu card está destacado. Assim que alguém cruzar seu caminho, você aparece em dourado no Radar."
    );
  }

  // ── Check-in form state ──────────────────────────────────────
  const [locationName, setLocationName] = useState("");
  const [intentTag, setIntentTag]       = useState<IntentValue>(null);
  const [duration, setDuration]         = useState<1 | 2 | 4>(2);
  const [submitting, setSubmitting]     = useState(false);

  // ── GPS + map state ───────────────────────────────────────────
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [mapUsers, setMapUsers] = useState<RadarMapUser[]>([]);
  const [heatmapZones, setHeatmapZones] = useState<HeatmapZone[]>([]);

  // ── View mode: 'map' (Leaflet/native map) vs 'grid' (Grindr-style cascade)
  const [viewMode, setViewMode] = useState<"map" | "grid">("map");

  // ── Match modal (premium VamfoMatchModal) ──────────────────
  const [matchModal, setMatchModal] = useState<{
    name: string;
    photoUrl: string | null;
    matchId: string | null;
  } | null>(null);

  // ── Plan tier ────────────────────────────────────────────────
  const [userTier, setUserTier] = useState<PremiumTier>("free");

  // ── Advance pin (super+ only) ───────────────────────────────
  const [isAdvancePin, setIsAdvancePin] = useState(false);
  const [advanceTimeIndex, setAdvanceTimeIndex] = useState(0);

  // ── Boost state ──────────────────────────────────────────────
  const [boostModalVisible, setBoostModalVisible] = useState(false);
  const [superBoostExpiresAt, setSuperBoostExpiresAt] = useState<string | null>(null);
  const [superBoostMinutesLeft, setSuperBoostMinutesLeft] = useState(0);

  // ── BottomSheet (Reanimated 4 + RNGH v2 Gesture API) ────────
  // translateY: 0 = fechado (peek), -SHEET_OPEN = totalmente aberto
  const sheetY = useSharedValue(0);
  const startY = useSharedValue(0);
  const [sheetIsOpen, setSheetIsOpen] = useState(false);

  // Snap points relativos ao bottom da tela
  const SNAP_CLOSED = 0;
  const SNAP_MID    = -(SHEET_SNAP_MID - SHEET_PEEK);
  const SNAP_OPEN   = -(SHEET_OPEN     - SHEET_PEEK);

  function snapSheet(to: "closed" | "mid" | "open") {
    const targets = { closed: SNAP_CLOSED, mid: SNAP_MID, open: SNAP_OPEN };
    sheetY.value = withSpring(targets[to], { damping: 20, stiffness: 180, mass: 0.9 });
    setSheetIsOpen(to !== "closed");
  }

  const panGesture = Gesture.Pan()
    .onStart(() => {
      startY.value = sheetY.value;
    })
    .onUpdate((event) => {
      const next = startY.value + event.translationY;
      sheetY.value = Math.max(SNAP_OPEN, Math.min(SNAP_CLOSED, next));
    })
    .onEnd((event) => {
      const velocity = event.velocityY;
      const current  = sheetY.value;

      if (velocity > 500) {
        runOnJS(snapSheet)("closed");
      } else if (velocity < -500) {
        runOnJS(snapSheet)("open");
      } else {
        const midpoint = (SNAP_MID + SNAP_CLOSED) / 2;
        const midOpen  = (SNAP_OPEN + SNAP_MID) / 2;
        if (current > midpoint)     runOnJS(snapSheet)("closed");
        else if (current > midOpen) runOnJS(snapSheet)("mid");
        else                        runOnJS(snapSheet)("open");
      }
    });

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: SHEET_OPEN + sheetY.value }],
  }));

  // Overlay escurece conforme o sheet sobe
  const overlayStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      sheetY.value, [SNAP_OPEN, SNAP_CLOSED], [0.55, 0], Extrapolation.CLAMP
    ),
    pointerEvents: sheetY.value < -20 ? "auto" : "none",
  }));

  // ── Fetch ────────────────────────────────────────────────────
  async function fetchTier() {
    const tier = await fetchPremiumTier();
    setUserTier(tier);
  }

  async function fetchHeatmap() {
    try {
      const { data, error } = await supabase.rpc("get_heatmap_zones", {
        p_min_density: 2,
        p_grid_size: 0.005, // ~550m cells (mais granular que o default)
      });
      if (!error && data) {
        setHeatmapZones(
          (data as any[]).map((z: any) => ({
            lat: Number(z.zone_lat),
            lng: Number(z.zone_lng),
            weight: z.weight,
            isFuture: !!z.is_future,
          }))
        );
      }
    } catch {
      // get_heatmap_zones pode não existir se migration 015 não rodou
    }
  }

  async function fetchCoins() {
    if (!user) return;
    const { data } = await supabase
      .from("wallet")
      .select("vamfo_coins_balance")
      .eq("user_id", user.id)
      .single();
    setCoins(data?.vamfo_coins_balance ?? 0);
  }

  async function fetchCheckins() {
    if (!user) { setLoading(false); return; }
    setLoading(true);

    const { data: crossings, error: crossErr } = await supabase.rpc(
      "get_crossed_paths",
      { p_radius_m: 250, p_hours: 24, p_limit: 50 }
    );

    if (crossErr) {
      console.error("get_crossed_paths error:", crossErr);
      setCheckins([]);
      setLoading(false);
      return;
    }

    const crossedList: any[] = crossings ?? [];
    const userIds = crossedList.map((c: any) => c.id).filter(Boolean);

    let photoMap: Record<string, string> = {};
    let lastSeenMap: Record<string, string | null> = {};
    if (userIds.length > 0) {
      // Fotos + last_seen em paralelo
      const [{ data: photosData }, { data: usersData }] = await Promise.all([
        supabase
          .from("profile_photos")
          .select("user_id, photo_path")
          .in("user_id", userIds)
          .eq("position", 1),
        supabase
          .from("users")
          .select("id, last_seen_at")
          .in("id", userIds),
      ]);

      photosData?.forEach((p: any) => {
        const { data: urlData } = supabase.storage
          .from("profile-photos")
          .getPublicUrl(p.photo_path);
        photoMap[p.user_id] = urlData.publicUrl;
      });

      // usersData pode falhar silenciosamente se migration 050 não rodou
      // (a coluna last_seen_at não existe). Nesse caso, lastSeenMap vazio
      // = sem indicador de presença = comportamento gracioso.
      usersData?.forEach((u: any) => {
        lastSeenMap[u.id] = u.last_seen_at ?? null;
      });
    }

    const { data: myLikes } = await supabase
      .from("radar_likes")
      .select("liked_id")
      .eq("liker_id", user!.id);

    setLikedIds(new Set(myLikes?.map((l: any) => l.liked_id) ?? []));

    const parsed: Checkin[] = crossedList.map((c: any) => ({
      id: `cross-${c.id}-${c.crossed_at}`,
      user_id: c.id,
      location_name: `${c.distance_m}m de você · ${timeAgo(c.crossed_at)}`,
      expires_at: new Date(
        new Date(c.crossed_at).getTime() + 24 * 60 * 60 * 1000
      ).toISOString(),
      intent_tag: c.intent_tag ?? null,
      has_magnet: !!c.has_magnet,
      user: {
        id: c.id,
        name: c.name,
        is_verified: !!c.is_verified,
        aura_score: Number(c.aura_score ?? 0),
        is_top_rated: !!c.is_top_rated,
        city: c.city,
        job_title: c.job_title,
        last_seen_at: lastSeenMap[c.id] ?? null,
      },
      main_photo_url: photoMap[c.id] ?? null,
    }));

    setCheckins(parsed);

    // Check-in manual ativo do próprio usuário
    // Tenta com intent_tag; se falhar (migration 049 não aplicada), tenta sem
    let myCheckinRow: any = null;
    const { data: row1, error: err1 } = await supabase
      .from("live_checkins")
      .select("id, user_id, location_name, expires_at, intent_tag")
      .eq("user_id", user.id)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!err1) {
      myCheckinRow = row1;
    } else {
      // Fallback sem intent_tag
      const { data: row2 } = await supabase
        .from("live_checkins")
        .select("id, user_id, location_name, expires_at")
        .eq("user_id", user.id)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      myCheckinRow = row2;
    }

    if (myCheckinRow) {
      setMyCheckin({
        id: myCheckinRow.id,
        user_id: myCheckinRow.user_id,
        location_name: myCheckinRow.location_name,
        expires_at: myCheckinRow.expires_at,
        intent_tag: myCheckinRow.intent_tag ?? null,
        user: {
          id: user.id,
          name: profile?.name ?? "Você",
          is_verified: true,
          aura_score: 0,
          is_top_rated: false,
          city: null,
          job_title: null,
          last_seen_at: new Date().toISOString(),
        },
        main_photo_url: null,
      });
    } else {
      setMyCheckin(null);
    }

    setLoading(false);
  }

  async function requestLocationAndCheckHotZone() {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") return;
    try {
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const coords = { lat: loc.coords.latitude, lng: loc.coords.longitude };
      setUserCoords(coords);

      // Busca check-ins com coordenadas para os marcadores do mapa
      // Defensivo: se a migration 049 não rodou, a query falha silenciosamente
      try {
        if (!user?.id) throw new Error("no user");
        const { data: liveData, error: liveErr } = await supabase
          .from("live_checkins")
          .select("user_id, location_name, lat, lng, intent_tag, expires_at")
          .gt("expires_at", new Date().toISOString())
          .neq("user_id", user.id);

        if (!liveErr && liveData && liveData.length > 0) {
          const liveUserIds = liveData.map((c: any) => c.user_id);
          const { data: profiles } = await supabase
            .from("profiles")
            .select("id, name")
            .in("id", liveUserIds);
          const nameMap: Record<string, string> = {};
          profiles?.forEach((p: any) => { nameMap[p.id] = p.name; });

          setMapUsers(
            liveData
              .filter((c: any) => c.lat && c.lng)
              .map((c: any) => ({
                id: c.user_id,
                name: nameMap[c.user_id] ?? "Alguém",
                lat: c.lat,
                lng: c.lng,
                intentTag: c.intent_tag ?? null,
                photoUrl: null,
                isBoosted: false,
              }))
          );
        }
      } catch {
        // migration 049 não aplicada — ignora silenciosamente
      }

      // Hot zone pricing
      const { data } = await supabase.rpc("get_current_radar_price", {
        p_lat: coords.lat,
        p_lng: coords.lng,
        p_action_type: "radar_boost_4h",
      });
      if (data?.success) {
        setIsHotZone(data.is_hot_zone === true);
        const m: number = data.multiplier ?? 1;
        setRadarPrices({
          reveal: Math.ceil(50 * m),
          boost4h: Math.ceil(30 * m),
          boost6h: Math.ceil(50 * m),
        });
      }
    } catch {
      // silently ignore GPS errors
    }
  }

  useFocusEffect(
    useCallback(() => {
      fetchCheckins();
      fetchCoins();
      fetchTier();
      fetchHeatmap();
      fetchMagnetStatus();
      requestLocationAndCheckHotZone();
    }, [])
  );

  // Sincroniza marcador do próprio usuário no mapa
  useEffect(() => {
    if (!user) return;
    setMapUsers((prev) => {
      const withoutMe = prev.filter((u) => u.id !== user.id);
      if (myCheckin && userCoords) {
        return [
          ...withoutMe,
          {
            id: user.id,
            name: profile?.name ?? "Você",
            lat: userCoords.lat,
            lng: userCoords.lng,
            intentTag: myCheckin.intent_tag,
            photoUrl: null,
            isBoosted: false,
            isMe: true,
          },
        ];
      }
      return withoutMe;
    });
  }, [myCheckin, userCoords]);

  // Timer: expira cards localmente sem refetch
  useEffect(() => {
    const interval = setInterval(() => {
      setCheckins((prev) =>
        prev.filter((c) => new Date(c.expires_at).getTime() > Date.now())
      );
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  // Tick do super boost
  useEffect(() => {
    if (!superBoostExpiresAt) { setSuperBoostMinutesLeft(0); return; }
    function tick() {
      const diff = new Date(superBoostExpiresAt!).getTime() - Date.now();
      if (diff <= 0) { setSuperBoostMinutesLeft(0); setSuperBoostExpiresAt(null); }
      else setSuperBoostMinutesLeft(Math.ceil(diff / 60000));
    }
    tick();
    const id = setInterval(tick, 30000);
    return () => clearInterval(id);
  }, [superBoostExpiresAt]);

  // ── Actions ──────────────────────────────────────────────────
  async function handleCheckin() {
    if (!locationName.trim()) {
      Alert.alert("Atenção", "Informe onde você está.");
      return;
    }
    if (!profile?.is_verified) {
      Alert.alert("Perfil não verificado", "Verifique seu perfil antes de usar o radar.");
      return;
    }

    setSubmitting(true);
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permissão necessária", "Precisamos da sua localização para o check-in.");
      setSubmitting(false);
      return;
    }

    const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });

    // Calcula planned_arrival para advance pin (super+ only)
    let plannedArrival: string | null = null;
    if (isAdvancePin && tierCovers(userTier, "super")) {
      const opt = ADVANCE_TIME_OPTIONS[advanceTimeIndex];
      const arrival = new Date();
      if ("hoursFromNow" in opt) {
        arrival.setTime(Date.now() + opt.hoursFromNow * 3600000);
      } else {
        if ("tomorrow" in opt && opt.tomorrow) arrival.setDate(arrival.getDate() + 1);
        arrival.setHours(opt.fixedHour, 0, 0, 0);
      }
      plannedArrival = arrival.toISOString();
    }

    // Tenta via RPC (migration 049 aplicada) — senão, fallback direto
    let checkinOk = false;
    try {
      const { data, error } = await supabase.rpc("upsert_checkin", {
        p_location_name: locationName.trim(),
        p_lat:           loc.coords.latitude,
        p_lng:           loc.coords.longitude,
        p_intent_tag:    intentTag,
        p_duration_h:    duration,
      });

      if (!error && data?.success) {
        checkinOk = true;
      }
    } catch {
      // RPC não existe — segue para fallback
    }

    // Se é advance pin, atualiza os campos adicionais
    if (checkinOk && plannedArrival) {
      await supabase
        .from("live_checkins")
        .update({ is_advance_pin: true, planned_arrival: plannedArrival })
        .eq("user_id", user!.id);
    }

    // Fallback: insert/upsert direto na tabela
    if (!checkinOk) {
      const expiresAt = plannedArrival
        ? new Date(new Date(plannedArrival).getTime() + 3 * 3600000).toISOString()
        : new Date(Date.now() + duration * 3600000).toISOString();
      const row: Record<string, any> = {
        user_id: user!.id,
        location_name: locationName.trim(),
        lat: loc.coords.latitude,
        lng: loc.coords.longitude,
        expires_at: expiresAt,
        ...(plannedArrival ? { is_advance_pin: true, planned_arrival: plannedArrival } : {}),
      };
      // Adiciona campos da migration 049 se disponíveis
      try {
        const { error: upsertErr } = await supabase
          .from("live_checkins")
          .upsert(
            { ...row, intent_tag: intentTag, duration_h: duration },
            { onConflict: "user_id" }
          );
        if (!upsertErr) {
          checkinOk = true;
        } else if (upsertErr.message?.includes("intent_tag") || upsertErr.message?.includes("duration_h")) {
          // Colunas não existem — tenta sem elas
          const { error: basicErr } = await supabase
            .from("live_checkins")
            .upsert(row, { onConflict: "user_id" });
          if (!basicErr) checkinOk = true;
          else {
            // Sem unique constraint — deleta antigo e insere novo
            await supabase.from("live_checkins").delete().eq("user_id", user!.id);
            const { error: insertErr } = await supabase.from("live_checkins").insert(row);
            checkinOk = !insertErr;
          }
        } else if (upsertErr.code === "23505" || upsertErr.message?.includes("duplicate") || upsertErr.message?.includes("unique")) {
          // Sem unique constraint para onConflict — deleta antigo e insere
          await supabase.from("live_checkins").delete().eq("user_id", user!.id);
          const { error: insertErr } = await supabase
            .from("live_checkins")
            .insert({ ...row, intent_tag: intentTag, duration_h: duration });
          if (!insertErr) checkinOk = true;
          else {
            const { error: basicInsErr } = await supabase.from("live_checkins").insert(row);
            checkinOk = !basicInsErr;
          }
        }
      } catch {
        // Último recurso: insert básico
        await supabase.from("live_checkins").delete().eq("user_id", user!.id);
        const { error: lastErr } = await supabase.from("live_checkins").insert(row);
        checkinOk = !lastErr;
      }
    }

    setSubmitting(false);

    if (!checkinOk) {
      Alert.alert("Erro", "Não foi possível fazer check-in. Tente novamente.");
      return;
    }

    impact("medium");
    setUserCoords({ lat: loc.coords.latitude, lng: loc.coords.longitude });
    setLocationName("");
    setIntentTag(null);
    setDuration(2);
    setIsAdvancePin(false);
    setAdvanceTimeIndex(0);
    snapSheet("closed");
    fetchCheckins();
    fetchHeatmap();
    requestLocationAndCheckHotZone();
  }

  async function handleLeaveRadar() {
    if (!myCheckin) return;
    await supabase.from("live_checkins").delete().eq("id", myCheckin.id);
    setMyCheckin(null);
    fetchCheckins();
  }

  async function handleLike(checkin: Checkin) {
    const { error } = await supabase.from("radar_likes").insert({
      liker_id: user!.id,
      liked_id: checkin.user_id,
      checkin_id: checkin.id,
    });

    if (error) {
      if (error.code === "23505") Alert.alert("Ops", "Você já curtiu essa pessoa.");
      else Alert.alert("Erro", error.message);
      return;
    }

    setLikedIds((prev) => new Set(prev).add(checkin.user_id));
    impact("light");

    const { data: matchData } = await supabase.rpc("like_user", {
      p_liked_id: checkin.user_id,
      p_blind: false,
    });

    if (matchData?.is_match) {
      impact("heavy");
      setMatchModal({
        name: checkin.user.name,
        photoUrl: checkin.main_photo_url,
        matchId: matchData.match_id ?? null,
      });
    } else {
      Alert.alert("Curtida enviada!", `${checkin.user.name} vai saber que alguém a(o) curtiu.`);
    }
  }

  async function handleReveal(checkin: Checkin) {
    const likeResult = await supabase
      .from("radar_likes")
      .insert({ liker_id: user!.id, liked_id: checkin.user_id, checkin_id: checkin.id })
      .select("id")
      .single();

    let finalLikeId = likeResult.data?.id;
    if (!finalLikeId && likeResult.error?.code !== "23505") {
      Alert.alert("Erro", likeResult.error?.message ?? "Erro desconhecido");
      return;
    }
    if (!finalLikeId) {
      const { data } = await supabase
        .from("radar_likes")
        .select("id")
        .eq("liker_id", user!.id)
        .eq("liked_id", checkin.user_id)
        .single();
      finalLikeId = data?.id;
    }

    const { data, error } = await supabase.rpc("reveal_radar_profile", {
      p_liked_user_id: checkin.user_id,
      p_like_id: finalLikeId,
    });

    if (error) { Alert.alert("Erro", error.message); return; }

    if (!data.success) {
      if (data.error === "insufficient_coins") {
        Alert.alert("Coins insuficientes",
          `Você tem ${data.balance} coins. Precisa de ${radarPrices.reveal}.`);
      }
      return;
    }

    setLikedIds((prev) => new Set(prev).add(checkin.user_id));
    fetchCoins();

    const { data: matchData } = await supabase.rpc("like_user", {
      p_liked_id: checkin.user_id,
      p_blind: false,
    });

    if (matchData?.is_match) {
      impact("heavy");
      setMatchModal({
        name: data.profile.name,
        photoUrl: null,
        matchId: matchData.match_id ?? null,
      });
    } else {
      Alert.alert("Perfil revelado!",
        `${data.profile.name}${data.profile.city ? `, ${data.profile.city}` : ""}${data.profile.job_title ? ` - ${data.profile.job_title}` : ""}`);
    }
  }

  async function handleBoost(hours: number) {
    if (!myCheckin) return;
    const { data, error } = await supabase.rpc("boost_radar_checkin", {
      p_checkin_id: myCheckin.id,
      p_hours: hours,
    });

    if (error) { Alert.alert("Erro", error.message); return; }

    if (!data.success) {
      if (data.error === "insufficient_coins")
        Alert.alert("Coins insuficientes", `Você tem ${data.balance} coins.`);
      return;
    }

    setBoostModalVisible(false);
    impact("heavy");
    fetchCoins();
    fetchCheckins();
    Alert.alert("Boost ativado! ⚡", `Você ficará no radar por ${hours} horas.`);
  }

  // Super Boost = boost_radar_checkin por 30min com efeito visual
  async function handleSuperBoost() {
    if (!myCheckin) {
      Alert.alert("Check-in necessário", "Faça um check-in antes de ativar o Super Boost.");
      return;
    }
    if (superBoostMinutesLeft > 0) {
      Alert.alert("Super Boost ativo ⚡",
        `Você está em evidência por mais ${superBoostMinutesLeft}min.`);
      return;
    }

    Alert.alert(
      "Ativar Super Boost ⚡",
      `Apareça em destaque no radar por 30min.\nCusta ${radarPrices.boost4h} coins.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Ativar",
          onPress: async () => {
            const { data, error } = await supabase.rpc("boost_radar_checkin", {
              p_checkin_id: myCheckin.id,
              p_hours: 0.5, // 30min
            });
            if (error || !data?.success) {
              if (data?.error === "insufficient_coins") {
                Alert.alert("Coins insuficientes", `Você tem ${data.balance} coins.`);
              } else {
                Alert.alert("Erro", error?.message ?? "Tente de novo.");
              }
              return;
            }
            impact("heavy");
            fetchCoins();
            const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
            setSuperBoostExpiresAt(expiresAt);
          },
        },
      ]
    );
  }

  // ── Quick Tap "Oi 👋" — Grindr-style wave (re-usa o like underneath)
  // Funciona como uma curtida com hapticfeedback enfatizado + Alert customizado.
  // Pode evoluir para uma RPC dedicada (radar_waves) numa fase futura.
  async function handleQuickTap(item: RadarGridItem) {
    if (likedIds.has(item.user_id)) {
      Alert.alert("Já enviou 👋", `Você já mandou um oi pra ${item.user.name}.`);
      return;
    }
    impact("light");

    const { error } = await supabase.from("radar_likes").insert({
      liker_id: user!.id,
      liked_id: item.user_id,
      checkin_id: item.id,
    });

    if (error && error.code !== "23505") {
      Alert.alert("Erro", error.message);
      return;
    }

    setLikedIds((prev) => new Set(prev).add(item.user_id));
    impact("medium");

    const { data: matchData } = await supabase.rpc("like_user", {
      p_liked_id: item.user_id,
      p_blind: false,
    });

    if (matchData?.is_match) {
      impact("heavy");
      setMatchModal({
        name: item.user.name,
        photoUrl: item.main_photo_url,
        matchId: matchData.match_id ?? null,
      });
    } else {
      Alert.alert("👋 Oi enviado!", `${item.user.name} vai saber que você acenou.`);
    }
  }

  // ── Render ────────────────────────────────────────────────────
  const isSuperBoostActive = superBoostMinutesLeft > 0;

  return (
    <View style={styles.root}>

      {/* ── Fundo: Mapa (Leaflet/native) OU Grid (Grindr-style) ── */}
      <View style={styles.mapContainer}>
        {viewMode === "map" ? (
          <>
            <RadarMap
              center={userCoords}
              users={mapUsers}
              heatmapZones={heatmapZones}
              visibilityRadius={tierCovers(userTier, "max") ? 9999 : 150}
              showDistance={tierCovers(userTier, "max")}
              onUserPress={(userId) => router.push(`/user/${userId}`)}
            />
            {/* Fallback quando não há GPS / mapa não disponível */}
            {!userCoords && (
              <View style={styles.mapFallback}>
                <Ionicons name="radio-outline" size={64} color={COLORS.border} />
              </View>
            )}
          </>
        ) : (
          <ScrollView
            style={styles.gridScroll}
            contentContainerStyle={styles.gridScrollContent}
            showsVerticalScrollIndicator={false}
          >
            <RadarGrid
              items={checkins as RadarGridItem[]}
              currentUserId={user?.id}
              canSeeAllPhotos={!!profile?.is_top_rated || tierCovers(userTier, "max")}
              onUserPress={(userId) => router.push(`/user/${userId}`)}
              onQuickTap={handleQuickTap}
              onReveal={(item) => handleReveal(item as any)}
              revealPriceCoins={radarPrices.reveal}
              isHotZone={isHotZone}
            />
          </ScrollView>
        )}
      </View>

      {/* ── Header flutuante sobre o mapa ── */}
      <View style={styles.header}>
        <View style={styles.headerInner}>
          <View>
            <Text style={styles.title}>Radar</Text>
            <Text style={styles.subtitle}>
              {loading
                ? "Escaneando..."
                : checkins.length === 0
                  ? "Ninguém por perto ainda"
                  : `${checkins.length} ${checkins.length === 1 ? "pessoa" : "pessoas"} detectadas`}
            </Text>
          </View>
          <View style={styles.headerRight}>
            {/* ── Ímã 🧲 — broadcast de atração (Fase 4) ── */}
            <TouchableOpacity
              style={[styles.viewModeToggle, magnetInfo.active && styles.magnetToggleActive]}
              onPress={() => {
                impact("light");
                setMagnetOpen(true);
              }}
              activeOpacity={0.8}
              accessibilityLabel={magnetInfo.active ? "Ímã ativo — ver detalhes" : "Ativar o modo Ímã"}
              accessibilityRole="button"
            >
              <Ionicons
                name="magnet"
                size={15}
                color={magnetInfo.active ? "#0E0E12" : "#FCD34D"}
              />
            </TouchableOpacity>

            {/* ── Toggle Mapa / Grid (Grindr-style) ── */}
            <TouchableOpacity
              style={styles.viewModeToggle}
              onPress={() => {
                impact("light");
                setViewMode((m) => (m === "map" ? "grid" : "map"));
              }}
              activeOpacity={0.8}
              accessibilityLabel={
                viewMode === "map" ? "Mudar para visão em grade" : "Mudar para mapa"
              }
              accessibilityRole="button"
            >
              <Ionicons
                name={viewMode === "map" ? "grid-outline" : "map-outline"}
                size={15}
                color={COLORS.primaryLight}
              />
            </TouchableOpacity>
            {isHotZone && (
              <View style={styles.hotZoneBadge}>
                <Ionicons name="flame" size={12} color="#F97316" />
                <Text style={styles.hotZoneText}>Zona Quente · 2×</Text>
              </View>
            )}
            <View style={styles.coinBadge}>
              <Ionicons name="wallet-outline" size={13} color={COLORS.primaryLight} />
              <Text style={styles.coinText}>{coins}</Text>
            </View>
          </View>
        </View>
      </View>

      {/* ── Loading overlay ── */}
      {loading && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.loadingText}>Escaneando o radar...</Text>
        </View>
      )}

      {/* ── Super Boost FAB ── */}
      <SuperBoostFAB
        active={isSuperBoostActive}
        minutesLeft={superBoostMinutesLeft}
        coins={coins}
        onPress={handleSuperBoost}
      />

      {/* ── Ímã Sheet ── */}
      <MagnetSheet
        visible={magnetOpen}
        active={magnetInfo.active}
        magnetUntil={magnetInfo.magnet_until}
        cost={magnetInfo.cost}
        durationMin={magnetInfo.duration_min}
        activating={magnetActivating}
        onActivate={handleActivateMagnet}
        onClose={() => setMagnetOpen(false)}
      />

      {/* ── Overlay escuro quando sheet aberto ── */}
      {sheetIsOpen && (
        <Animated.View
          style={[styles.overlay, overlayStyle]}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            onPress={() => snapSheet("closed")}
            activeOpacity={1}
          />
        </Animated.View>
      )}

      {/* ── Bottom Sheet ── */}
      <GestureDetector gesture={panGesture}>
        <Animated.View style={[styles.sheet, sheetStyle]}>
          {/* Handle */}
          <View style={styles.sheetHandle} />

          {/* Peek bar — toca para abrir */}
          <TouchableOpacity
            style={styles.sheetPeek}
            onPress={() => snapSheet("open")}
            activeOpacity={0.8}
          >
            <View style={styles.sheetPeekLeft}>
              <Ionicons
                name={myCheckin ? "radio" : "location-outline"}
                size={20}
                color={myCheckin ? COLORS.primary : COLORS.textSecondary}
              />
              <View>
                <Text style={styles.sheetPeekTitle}>
                  {myCheckin
                    ? myCheckin.location_name
                    : checkins.length > 0
                      ? `${checkins.length} ${checkins.length === 1 ? "pessoa" : "pessoas"} por perto`
                      : "Fazer Check-in"}
                </Text>
                {myCheckin && (
                  <Text style={styles.sheetPeekSub}>
                    Expira em {timeRemaining(myCheckin.expires_at)}
                  </Text>
                )}
              </View>
            </View>
            <Ionicons name="chevron-up" size={18} color={COLORS.textSecondary} />
          </TouchableOpacity>

          {/* Sheet content — scrollable */}
          <ScrollView
            style={styles.sheetContent}
            contentContainerStyle={styles.sheetContentInner}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {myCheckin ? (
              /* ── Check-in ativo: ações ── */
              <View style={styles.activeCheckinPanel}>
                <View style={styles.activeCheckinInfo}>
                  {myCheckin.intent_tag && (() => {
                    const cfg = getIntentConfig(myCheckin.intent_tag);
                    return cfg ? (
                      <View style={[styles.activeIntentBadge, { backgroundColor: cfg.color + "22", borderColor: cfg.color }]}>
                        <Ionicons name={cfg.icon as any} size={14} color={cfg.color} />
                        <Text style={[styles.activeIntentText, { color: cfg.color }]}>
                          {cfg.label}
                        </Text>
                      </View>
                    ) : null;
                  })()}
                  <Text style={styles.activeCheckinName} numberOfLines={1}>
                    {myCheckin.location_name}
                  </Text>
                  <Text style={styles.activeCheckinExpiry}>
                    Expira em {timeRemaining(myCheckin.expires_at)}
                  </Text>
                </View>

                <View style={styles.activeCheckinBtns}>
                  <TouchableOpacity
                    style={styles.boostBtn}
                    onPress={() => setBoostModalVisible(true)}
                  >
                    <Ionicons name="time-outline" size={16} color="#B45309" />
                    <Text style={styles.boostBtnText}>Estender</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.leaveBtn}
                    onPress={handleLeaveRadar}
                  >
                    <Ionicons name="exit-outline" size={16} color={COLORS.error} />
                    <Text style={styles.leaveBtnText}>Sair do Radar</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              /* ── Formulário de check-in ── */
              <View style={styles.form}>
                <Text style={styles.formTitle}>Onde você está?</Text>
                <Text style={styles.formHint}>
                  {tierCovers(userTier, "max")
                    ? "Seu check-in aparece para pessoas no raio de 500m."
                    : "Você vê pessoas até 150m. Assine o Max para ver o mapa completo."}
                </Text>

                {/* Campo de localização */}
                <View style={styles.inputWrap}>
                  <Ionicons name="location-outline" size={18} color={COLORS.textDisabled} />
                  <TextInput
                    style={styles.textInput}
                    placeholder="Ex: Smart Fit Botafogo"
                    placeholderTextColor={COLORS.textDisabled}
                    value={locationName}
                    onChangeText={setLocationName}
                    returnKeyType="done"
                    maxLength={60}
                    autoCorrect={false}
                  />
                  {locationName.length > 0 && (
                    <TouchableOpacity onPress={() => setLocationName("")}>
                      <Ionicons name="close-circle" size={18} color={COLORS.textDisabled} />
                    </TouchableOpacity>
                  )}
                </View>

                <IntentTagPicker selected={intentTag} onSelect={setIntentTag} />
                <DurationPicker selected={duration} onSelect={setDuration} />

                {/* ── Advance Pin (Super+ only) ── */}
                {tierCovers(userTier, "super") && (
                  <View style={styles.advancePinSection}>
                    <TouchableOpacity
                      style={[
                        styles.advancePinToggle,
                        isAdvancePin && styles.advancePinToggleActive,
                      ]}
                      onPress={() => {
                        impact("light");
                        setIsAdvancePin(!isAdvancePin);
                      }}
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name="time-outline"
                        size={16}
                        color={isAdvancePin ? "#A78BFA" : COLORS.textSecondary}
                      />
                      <Text
                        style={[
                          styles.advancePinToggleText,
                          isAdvancePin && { color: "#A78BFA" },
                        ]}
                      >
                        Agendar check-in futuro
                      </Text>
                      <View style={styles.superBadge}>
                        <Text style={styles.superBadgeText}>SUPER</Text>
                      </View>
                    </TouchableOpacity>

                    {isAdvancePin && (
                      <View style={styles.advanceTimeRow}>
                        {ADVANCE_TIME_OPTIONS.map((opt, idx) => (
                          <TouchableOpacity
                            key={idx}
                            style={[
                              styles.advanceTimeChip,
                              advanceTimeIndex === idx && styles.advanceTimeChipActive,
                            ]}
                            onPress={() => {
                              impact("light");
                              setAdvanceTimeIndex(idx);
                            }}
                            activeOpacity={0.8}
                          >
                            <Text
                              style={[
                                styles.advanceTimeChipText,
                                advanceTimeIndex === idx && styles.advanceTimeChipTextActive,
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.confirmBtn, submitting && { opacity: 0.6 }]}
                  onPress={handleCheckin}
                  disabled={submitting}
                  activeOpacity={0.85}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="#FFF" />
                  ) : (
                    <>
                      <Ionicons
                        name={isAdvancePin ? "calendar-outline" : "radio"}
                        size={18}
                        color="#FFF"
                      />
                      <Text style={styles.confirmBtnText}>
                        {isAdvancePin ? "Agendar no Radar" : "Aparecer no Radar"}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            )}

            {/* ── Lista de pessoas por perto (dentro do sheet) ── */}
            {!loading && checkins.length > 0 && (
              <View style={styles.nearbySection}>
                <Text style={styles.nearbySectionTitle}>Pessoas por perto</Text>
                {checkins.map((item) => (
                  <RadarUserCard
                    key={item.id}
                    item={item}
                    isMe={item.user_id === user?.id}
                    alreadyLiked={likedIds.has(item.user_id)}
                    canSeePhoto={item.user_id === user?.id || !!profile?.is_top_rated}
                    radarPrices={radarPrices}
                    isHotZone={isHotZone}
                    onPress={() => item.user_id !== user?.id && router.push(`/user/${item.user_id}`)}
                    onLike={() => handleLike(item)}
                    onReveal={() => handleReveal(item)}
                  />
                ))}
              </View>
            )}
          </ScrollView>
        </Animated.View>
      </GestureDetector>

      {/* ── VAMFO Match Modal (premium) ── */}
      <VamfoMatchModal
        visible={!!matchModal}
        otherName={matchModal?.name ?? ""}
        otherPhotoUrl={matchModal?.photoUrl}
        myPhotoUrl={null}
        onSendMessage={() => {
          const id = matchModal?.matchId;
          setMatchModal(null);
          if (id) router.push(`/chat/${id}` as any);
          else router.push("/(tabs)/matches");
        }}
        onClose={() => setMatchModal(null)}
      />

      {/* ── Boost Modal ── */}
      <Modal
        visible={boostModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setBoostModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.sheetHandle} />
            <Text style={styles.modalTitle}>Estender tempo no Radar</Text>
            <Text style={styles.modalHint}>Você tem {coins} coins.</Text>

            {[
              { hours: 4, price: radarPrices.boost4h, label: "4 horas" },
              { hours: 6, price: radarPrices.boost6h, label: "6 horas" },
            ].map((opt) => (
              <TouchableOpacity
                key={opt.hours}
                style={styles.boostOption}
                onPress={() => handleBoost(opt.hours)}
                activeOpacity={0.85}
              >
                <View style={styles.boostOptionLeft}>
                  <Ionicons name="time-outline" size={20} color={COLORS.primary} />
                  <Text style={styles.boostOptionTitle}>{opt.label}</Text>
                </View>
                <Text style={styles.boostOptionPrice}>
                  {opt.price} coins{isHotZone ? " 🔥" : ""}
                </Text>
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              style={styles.modalCancel}
              onPress={() => setBoostModalVisible(false)}
            >
              <Text style={styles.modalCancelText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

// ════════════════════════════════════════════════════════════════
//  STYLES
// ════════════════════════════════════════════════════════════════
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },

  // ── Map background ────────────────────────────────────────────
  mapContainer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 0,
  },
  mapFallback: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: COLORS.background,
    justifyContent: "center",
    alignItems: "center",
  },

  // ── Grid view (Grindr-style cascade) ──────────────────────────
  gridScroll: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  gridScrollContent: {
    // Top safe + header (~ 90px) + padding extra
    paddingTop: 110,
    // Espaço pro peek do bottom sheet (~96px) + Super Boost FAB
    paddingBottom: SHEET_PEEK + SIZES.padding.xxl,
    maxWidth: 1280,
    alignSelf: "center",
    width: "100%",
  },

  // ── View mode toggle (Mapa ⇄ Grid) ────────────────────────────
  viewModeToggle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.primaryGlow,
    borderWidth: 1,
    borderColor: COLORS.primary + "55",
    alignItems: "center",
    justifyContent: "center",
  },
  magnetToggleActive: {
    backgroundColor: "#FCD34D",
    borderColor: "#FCD34D",
    shadowColor: "#FCD34D",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    shadowRadius: 8,
    elevation: 6,
  },

  // ── Header (flutuante sobre o mapa) ───────────────────────────
  header: {
    position: "absolute",
    top: 0, left: 0, right: 0,
    backgroundColor: "rgba(14,14,18,0.82)",
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    alignItems: "center",
    zIndex: 5,
  },
  headerInner: {
    width: "100%", maxWidth: 480,
    paddingHorizontal: SIZES.padding.md,
    paddingVertical: SIZES.padding.md,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  title: {
    fontSize: SIZES.font.xxl,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  headerRight: { flexDirection: "row", alignItems: "center", gap: SIZES.gap.sm },
  hotZoneBadge: {
    flexDirection: "row", alignItems: "center", gap: 4,
    backgroundColor: "rgba(249,115,22,0.12)",
    borderWidth: 1, borderColor: "rgba(249,115,22,0.3)",
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 10, paddingVertical: 5,
  },
  hotZoneText: {
    fontSize: 11, fontWeight: TYPOGRAPHY.weight.bold, color: "#F97316",
  },
  coinBadge: {
    flexDirection: "row", alignItems: "center", gap: 5,
    backgroundColor: COLORS.primaryGlow,
    borderWidth: 1, borderColor: COLORS.primary + "55",
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 10, paddingVertical: 5,
  },
  coinText: {
    fontSize: 12, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.primaryLight,
  },

  // ── Loading ──────────────────────────────────────────────────
  loadingOverlay: {
    position: "absolute",
    top: 80, left: 0, right: 0,
    alignItems: "center",
    zIndex: 5,
  },
  loadingText: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    marginTop: SIZES.gap.md,
    backgroundColor: "rgba(14,14,18,0.7)",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: SIZES.radius.md,
    overflow: "hidden",
  },

  // ── Overlay ───────────────────────────────────────────────────
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#000",
    zIndex: 10,
  },

  // ── Bottom Sheet ──────────────────────────────────────────────
  sheet: {
    position: "absolute",
    left: 0, right: 0,
    bottom: 0,
    height: SHEET_OPEN + SHEET_PEEK,
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: SIZES.radius.xxl,
    borderTopRightRadius: SIZES.radius.xxl,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    zIndex: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.4,
    shadowRadius: 20,
    elevation: 20,
  },
  sheetHandle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: "center",
    marginTop: 10,
    marginBottom: 6,
  },
  sheetPeek: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SIZES.padding.md,
    paddingVertical: SIZES.padding.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  sheetPeekLeft: { flexDirection: "row", alignItems: "center", gap: SIZES.gap.md, flex: 1 },
  sheetPeekTitle: {
    fontSize: SIZES.font.md,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
  },
  sheetPeekSub: {
    fontSize: SIZES.font.xs,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  sheetContent: { flex: 1 },
  sheetContentInner: {
    paddingHorizontal: SIZES.padding.md,
    paddingTop: SIZES.padding.md,
    paddingBottom: SIZES.padding.xxl,
    maxWidth: 480,
    alignSelf: "center",
    width: "100%",
  },

  // Check-in form
  form: { gap: 4 },
  formTitle: {
    fontSize: SIZES.font.xl,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    marginBottom: 4,
  },
  formHint: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    lineHeight: 20,
    marginBottom: SIZES.padding.md,
  },
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.gap.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.md,
    paddingHorizontal: SIZES.padding.md,
    paddingVertical: 14,
    backgroundColor: COLORS.background,
    marginBottom: SIZES.padding.md,
  },
  textInput: {
    flex: 1,
    fontSize: SIZES.font.md,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.medium,
    paddingVertical: 0, // neutraliza padding padrão Android
  },
  confirmBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SIZES.gap.sm,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.md,
    paddingVertical: 16,
    marginTop: SIZES.gap.sm,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 14,
    elevation: 10,
  },
  confirmBtnText: {
    color: "#FFF",
    fontSize: SIZES.font.md,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: 0.3,
  },

  // ── Advance Pin (Super+) ────────────────────────────────────────
  advancePinSection: {
    marginTop: SIZES.gap.sm,
    marginBottom: SIZES.gap.sm,
  },
  advancePinToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.md,
    backgroundColor: COLORS.surface,
  },
  advancePinToggleActive: {
    borderColor: "#A78BFA",
    backgroundColor: "rgba(167,139,250,0.08)",
  },
  advancePinToggleText: {
    flex: 1,
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
  superBadge: {
    backgroundColor: "rgba(167,139,250,0.2)",
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  superBadgeText: {
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#A78BFA",
    letterSpacing: 0.5,
  },
  advanceTimeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SIZES.gap.sm,
    marginTop: SIZES.gap.sm,
  },
  advanceTimeChip: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: COLORS.surface,
  },
  advanceTimeChipActive: {
    borderColor: "#A78BFA",
    backgroundColor: "rgba(167,139,250,0.15)",
  },
  advanceTimeChipText: {
    fontSize: SIZES.font.sm - 1,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
  advanceTimeChipTextActive: {
    color: "#A78BFA",
    fontWeight: TYPOGRAPHY.weight.bold,
  },

  // ── Nearby section (inside sheet) ──────────────────────────────
  nearbySection: {
    marginTop: SIZES.padding.lg,
    gap: SIZES.gap.lg,
  },
  nearbySectionTitle: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    marginBottom: SIZES.gap.xs,
  },

  // Active check-in panel
  activeCheckinPanel: { gap: SIZES.gap.md },
  activeCheckinInfo: {
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.md,
    padding: SIZES.padding.md,
    gap: SIZES.gap.sm,
  },
  activeIntentBadge: {
    flexDirection: "row", alignItems: "center", gap: 5,
    alignSelf: "flex-start",
    borderWidth: 1, borderRadius: SIZES.radius.full,
    paddingHorizontal: 10, paddingVertical: 4,
  },
  activeIntentText: { fontSize: 12, fontWeight: TYPOGRAPHY.weight.bold },
  activeCheckinName: {
    fontSize: SIZES.font.md,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
  },
  activeCheckinExpiry: {
    fontSize: SIZES.font.sm - 1,
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
  activeCheckinBtns: { flexDirection: "row", gap: SIZES.gap.md },
  boostBtn: {
    flex: 1,
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: SIZES.gap.sm,
    backgroundColor: "rgba(255,215,0,0.12)",
    borderWidth: 1, borderColor: "rgba(255,215,0,0.3)",
    borderRadius: SIZES.radius.md,
    paddingVertical: 14,
  },
  boostBtnText: {
    color: "#B45309", fontWeight: TYPOGRAPHY.weight.bold, fontSize: SIZES.font.md,
  },
  leaveBtn: {
    flex: 1,
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: SIZES.gap.sm,
    borderWidth: 1, borderColor: COLORS.error,
    borderRadius: SIZES.radius.md,
    paddingVertical: 14,
  },
  leaveBtnText: {
    color: COLORS.error, fontWeight: TYPOGRAPHY.weight.semiBold, fontSize: SIZES.font.md,
  },

  // ── Boost Modal ───────────────────────────────────────────────
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
    alignItems: "center",
  },
  modalContent: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: SIZES.radius.xxl,
    borderTopRightRadius: SIZES.radius.xxl,
    padding: SIZES.padding.lg,
    paddingBottom: SIZES.padding.xl,
    width: "100%",
    maxWidth: 480,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  modalTitle: {
    fontSize: SIZES.font.xl,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    marginBottom: 4,
  },
  modalHint: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    marginBottom: SIZES.padding.md,
  },
  boostOption: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.md,
    padding: SIZES.padding.md,
    marginBottom: SIZES.gap.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  boostOptionLeft: { flexDirection: "row", alignItems: "center", gap: SIZES.gap.md },
  boostOptionTitle: {
    fontSize: SIZES.font.md, fontWeight: TYPOGRAPHY.weight.semiBold, color: COLORS.text,
  },
  boostOptionPrice: {
    fontSize: SIZES.font.sm, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.primary,
  },
  modalCancel: { padding: SIZES.padding.sm, alignItems: "center", marginTop: 4 },
  modalCancelText: { color: COLORS.textSecondary, fontSize: SIZES.font.sm },
});
