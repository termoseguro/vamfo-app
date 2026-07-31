/**
 * VAMFO — Matches (Tinder-Style)
 * app/(tabs)/matches.tsx
 *
 * Layout premium:
 *  • Story row horizontal no topo — fotos redondas com ring
 *    neon para novos matches (< 3 dias). Badge "NEW" < 24h.
 *  • Grid 2 colunas abaixo — conversas ativas com scrim,
 *    phase pills, unread dots e aura badges.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  Image,
  ActivityIndicator,
  Dimensions,
  Platform,
  Animated,
  Easing,
  Alert,
  Share,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

// Base do link de segurança (Share My Date). No app nativo o link
// precisa apontar para a web — é lá que a amiga sem conta abre.
const SHARE_BASE_URL =
  process.env.EXPO_PUBLIC_WEB_URL ??
  (Platform.OS === "web" && typeof window !== "undefined"
    ? window.location.origin
    : "https://vamfo.app");

// ─── Layout constants ─────────────────────────────────────────
const CARD_GAP = 10;
const CARD_PADDING = 16;
const SCREEN_W = Dimensions.get("window").width;
const CONTENT_W = Math.min(SCREEN_W, 480);
const CARD_W = (CONTENT_W - CARD_PADDING * 2 - CARD_GAP) / 2;
const CARD_H = CARD_W * 1.45;

// Story row avatar
const AVATAR_SIZE = 68;
const RING_SIZE = AVATAR_SIZE + 8;

// Matches < 3 dias → story row; < 24h → badge "NEW"
const NEW_MATCH_MS = 3 * 86400000;
const FRESH_MATCH_MS = 86400000;

// ─── Types ────────────────────────────────────────────────────
type JourneyPhase = "conversa" | "trato" | "date" | "avaliar";

type MatchItem = {
  match_id: string;
  user_id: string;
  name: string;
  city: string | null;
  aura_score: number;
  photo_url: string | null;
  matched_at: string;
  date_confirmed_at: string | null;
  phase: JourneyPhase;
  stars_given: number | null;
  unread: number;
  blind_mode: boolean;
};

const PHASE_LABEL: Record<JourneyPhase, string> = {
  conversa: "Conversa",
  trato:    "Trato fechado",
  date:     "Avaliado",
  avaliar:  "Avaliar!",
};

const PHASE_ICON: Record<JourneyPhase, { name: keyof typeof Ionicons.glyphMap; color: string }> = {
  conversa: { name: "chatbubble",        color: "rgba(255,255,255,0.7)" },
  trato:    { name: "document-text",     color: COLORS.primaryLight },
  date:     { name: "checkmark-circle",  color: "#4ADE9A" },
  avaliar:  { name: "star",             color: "#FBBF24" },
};

const PHASE_COLOR: Record<JourneyPhase, string> = {
  conversa: "rgba(0,0,0,0.5)",
  trato:    COLORS.primary,
  date:     "#2E7D32",
  avaliar:  "#F57F17",
};

// ─── Card scrim ───────────────────────────────────────────────
function CardScrim() {
  if (Platform.OS === "web") {
    return (
      <View
        pointerEvents="none"
        style={[
          styles.cardOverlay,
          {
            background:
              "linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.5) 35%, transparent 65%)",
          } as any,
        ]}
      />
    );
  }
  return (
    <>
      <View pointerEvents="none" style={[styles.cardOverlay, { height: "58%", opacity: 0.06 }]} />
      <View pointerEvents="none" style={[styles.cardOverlay, { height: "46%", opacity: 0.12 }]} />
      <View pointerEvents="none" style={[styles.cardOverlay, { height: "36%", opacity: 0.20 }]} />
      <View pointerEvents="none" style={[styles.cardOverlay, { height: "26%", opacity: 0.28 }]} />
      <View pointerEvents="none" style={[styles.cardOverlay, { height: "16%", opacity: 0.35 }]} />
    </>
  );
}

// ─────────────────────────────────────────────────────────────
//  MATCH RING — story-style avatar for new matches
// ─────────────────────────────────────────────────────────────
function MatchRing({
  item,
  onPress,
}: {
  item: MatchItem;
  onPress: () => void;
}) {
  const isFresh = Date.now() - new Date(item.matched_at).getTime() < FRESH_MATCH_MS;
  const hasUnread = item.unread > 0;

  // Pulse animation for unread matches
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!hasUnread) return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1.08,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [hasUnread]);

  return (
    <TouchableOpacity style={styles.ringCard} onPress={onPress} activeOpacity={0.8}>
      <Animated.View
        style={[
          styles.ringOuter,
          hasUnread && { transform: [{ scale: pulse }] },
        ]}
      >
        {/* Ring — primary for unread, subtle border otherwise */}
        <View
          style={[
            styles.ringBorder,
            hasUnread
              ? styles.ringBorderActive
              : styles.ringBorderDefault,
          ]}
        >
          {item.photo_url ? (
            <Image
              source={{ uri: item.photo_url }}
              style={styles.ringAvatar}
            />
          ) : (
            <View style={[styles.ringAvatar, styles.ringAvatarEmpty]}>
              <Text style={styles.ringAvatarLetter}>
                {item.name.charAt(0).toUpperCase()}
              </Text>
            </View>
          )}
        </View>

        {/* NEW badge */}
        {isFresh && (
          <View style={styles.newBadge}>
            <Text style={styles.newBadgeText}>NEW</Text>
          </View>
        )}

        {/* Unread count */}
        {hasUnread && (
          <View style={styles.ringUnread}>
            <Text style={styles.ringUnreadText}>
              {item.unread > 9 ? "9+" : item.unread}
            </Text>
          </View>
        )}
      </Animated.View>

      <Text style={styles.ringName} numberOfLines={1}>
        {item.name.split(" ")[0]}
      </Text>
    </TouchableOpacity>
  );
}

// ════════════════════════════════════════════════════════════════
//  MAIN COMPONENT
// ════════════════════════════════════════════════════════════════
export default function Matches() {
  const { user } = useAuth();
  const router = useRouter();
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [loading, setLoading] = useState(true);

  async function fetchMatches() {
    if (!user) return;
    setLoading(true);

    const { data, error } = await supabase
      .from("matches")
      .select(`
        id, user1_id, user2_id, created_at, date_confirmed_at, blind_mode,
        user1:users!matches_user1_id_fkey(id, name, city, aura_score),
        user2:users!matches_user2_id_fkey(id, name, city, aura_score)
      `)
      .eq("status", "vamfo")
      .or(`user1_id.eq.${user.id},user2_id.eq.${user.id}`)
      .order("created_at", { ascending: false });

    if (error || !data) {
      setMatches([]);
      setLoading(false);
      return;
    }

    const otherUsers = data.map((m: any) => {
      const other = m.user1_id === user.id
        ? (Array.isArray(m.user2) ? m.user2[0] : m.user2)
        : (Array.isArray(m.user1) ? m.user1[0] : m.user1);
      return {
        match_id: m.id,
        user_id: other.id,
        name: other.name,
        city: other.city,
        aura_score: other.aura_score,
        photo_url: null as string | null,
        matched_at: m.created_at,
        date_confirmed_at: m.date_confirmed_at ?? null,
        phase: "conversa" as JourneyPhase,
        stars_given: null as number | null,
        unread: 0,
        blind_mode: !!(m.blind_mode),
      };
    });

    const matchIds = otherUsers.map((u) => u.match_id);

    const [photosRes, tratoRes, reviewsRes, unreadRes] = await Promise.all([
      otherUsers.length > 0
        ? supabase
            .from("profile_photos")
            .select("user_id, photo_path")
            .in("user_id", otherUsers.map((u) => u.user_id))
            .eq("position", 1)
        : Promise.resolve({ data: [] }),
      matchIds.length > 0
        ? supabase
            .from("o_trato_logs")
            .select("match_id, status")
            .in("match_id", matchIds)
            .in("status", ["pending", "accepted", "revoked"])
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [] }),
      matchIds.length > 0
        ? supabase
            .from("reviews")
            .select("match_id, stars")
            .eq("reviewer_id", user.id)
            .in("match_id", matchIds)
        : Promise.resolve({ data: [] }),
      supabase.rpc("get_unread_per_match"),
    ]);

    const photoMap: Record<string, string> = {};
    photosRes.data?.forEach((p: any) => {
      const { data: u } = supabase.storage
        .from("profile-photos")
        .getPublicUrl(p.photo_path);
      photoMap[p.user_id] = u.publicUrl;
    });

    const tratoMap: Record<string, string> = {};
    (tratoRes.data ?? []).forEach((t: any) => {
      if (!tratoMap[t.match_id]) tratoMap[t.match_id] = t.status;
    });

    const reviewMap: Record<string, number> = {};
    (reviewsRes.data ?? []).forEach((r: any) => {
      reviewMap[r.match_id] = r.stars;
    });

    const unreadMap: Record<string, number> = {};
    (unreadRes.data ?? []).forEach((r: any) => {
      unreadMap[r.match_id] = Number(r.unread_count);
    });

    otherUsers.forEach((u) => {
      u.photo_url = photoMap[u.user_id] ?? null;
      u.unread = unreadMap[u.match_id] ?? 0;
      const trato = tratoMap[u.match_id];
      const dateConfirmed = !!u.date_confirmed_at;
      const reviewed = u.match_id in reviewMap;
      if (dateConfirmed && !reviewed)       u.phase = "avaliar";
      else if (dateConfirmed && reviewed)   { u.phase = "date"; u.stars_given = reviewMap[u.match_id]; }
      else if (trato === "accepted")        u.phase = "trato";
      else                                  u.phase = "conversa";
    });

    // Unread first, then by match date
    otherUsers.sort((a, b) => (b.unread > 0 ? 1 : 0) - (a.unread > 0 ? 1 : 0));
    setMatches(otherUsers);
    setLoading(false);
  }

  useFocusEffect(useCallback(() => { fetchMatches(); }, []));

  // ── Derived data ──────────────────────────────────────────────
  const now = Date.now();
  const newMatches = matches.filter(
    (m) => now - new Date(m.matched_at).getTime() < NEW_MATCH_MS
  );
  const numMatches = matches.length;

  function formatDate(dateStr: string) {
    const diff = Date.now() - new Date(dateStr).getTime();
    const days = Math.floor(diff / 86400000);
    if (days === 0) return "hoje";
    if (days === 1) return "ontem";
    if (days < 7) return `${days}d atrás`;
    return new Date(dateStr).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
  }

  function navigateToMatch(item: MatchItem) {
    if (item.phase === "avaliar") {
      router.push(`/review/${item.match_id}`);
    } else {
      router.push(`/chat/${item.match_id}`);
    }
  }

  // ── Share My Date (migration 063) ───────────────────────────
  // Gera um link de segurança com nome, local e horário do Trato.
  // Privacidade: só primeiro nome, sem foto — e expira 24h depois.
  const [sharingId, setSharingId] = useState<string | null>(null);

  async function handleShareDate(item: MatchItem) {
    if (sharingId) return;
    setSharingId(item.match_id);
    const { data, error } = await supabase.rpc("create_date_share", {
      p_match_id: item.match_id,
    });
    setSharingId(null);

    if (error || !data?.success) {
      Alert.alert(
        "Ainda não dá",
        data?.error === "no_accepted_trato"
          ? "Feche O Trato com data e local antes de avisar alguém."
          : "Não foi possível gerar o link agora."
      );
      return;
    }

    const url = `${SHARE_BASE_URL}/d/${data.token}`;
    const when = data.payload?.scheduled_time
      ? new Date(data.payload.scheduled_time).toLocaleString("pt-BR", {
          day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
        })
      : "em breve";

    try {
      await Share.share({
        message:
          `Vou encontrar ${data.payload?.meeting_with ?? "alguém"} ${when !== "em breve" ? `em ${when}` : ""}. ` +
          `Detalhes do encontro (expira em 24h): ${url}`,
      });
    } catch {
      Alert.alert("Link do encontro", url);
    }
  }

  // ── Render card ───────────────────────────────────────────────
  function renderCard({ item }: { item: MatchItem }) {
    const phaseIcon = PHASE_ICON[item.phase];
    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.88}
        onPress={() => navigateToMatch(item)}
      >
        {/* Photo */}
        {item.photo_url ? (
          <Image source={{ uri: item.photo_url }} style={styles.cardPhoto} resizeMode="cover" />
        ) : (
          <View style={[styles.cardPhoto, styles.cardPhotoEmpty]}>
            <Text style={styles.cardPhotoLetter}>{item.name.charAt(0).toUpperCase()}</Text>
          </View>
        )}

        <CardScrim />

        {/* Phase badge — top right (now with icon) */}
        <View style={[
          styles.phasePill,
          { backgroundColor: item.blind_mode && item.phase === "conversa" ? "#1A1A2E" : PHASE_COLOR[item.phase] },
        ]}>
          {item.blind_mode && item.phase === "conversa" ? (
            <Ionicons name="eye-off" size={10} color="#A78BFA" />
          ) : (
            <Ionicons name={phaseIcon.name} size={10} color={phaseIcon.color} />
          )}
          <Text style={styles.phasePillText}>
            {item.blind_mode && item.phase === "conversa" ? "Às Cegas" : PHASE_LABEL[item.phase]}
          </Text>
        </View>

        {/* Unread dot */}
        {item.unread > 0 && (
          <View style={styles.unreadDot}>
            <Text style={styles.unreadDotText}>
              {item.unread > 9 ? "9+" : item.unread}
            </Text>
          </View>
        )}

        {/* Aura badge — top left */}
        {item.aura_score > 0 && (
          <View style={styles.auraPill}>
            <Ionicons name="star" size={9} color="#FFD700" />
            <Text style={styles.auraPillText}>{Number(item.aura_score).toFixed(1)}</Text>
          </View>
        )}

        {/* Bottom info */}
        <View style={styles.cardBottom}>
          <Text style={styles.cardName} numberOfLines={1}>
            {item.name.split(" ")[0]}
          </Text>
          {item.city && (
            <Text style={styles.cardCity} numberOfLines={1}>{item.city}</Text>
          )}
          <Text style={styles.cardDate}>Match {formatDate(item.matched_at)}</Text>

          {/* Share My Date — Trato fechado = encontro marcado */}
          {item.phase === "trato" && (
            <TouchableOpacity
              style={styles.shareDateBtn}
              onPress={(e) => { e.stopPropagation?.(); handleShareDate(item); }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Compartilhar detalhes do encontro com alguém de confiança"
            >
              <Ionicons name="shield-checkmark" size={12} color="#4ADE9A" />
              <Text style={styles.shareDateText}>Avisar alguém</Text>
            </TouchableOpacity>
          )}
        </View>
      </TouchableOpacity>
    );
  }

  // ── Render ────────────────────────────────────────────────────
  return (
    <View style={styles.root}>
      {/* Header — dark, premium */}
      <View style={styles.header}>
        <View style={styles.headerInner}>
          <View>
            <Text style={styles.title}>Matches</Text>
            <Text style={styles.subtitle}>
              {numMatches === 0
                ? "Ainda nenhum match"
                : `${numMatches} ${numMatches === 1 ? "match" : "matches"}`}
            </Text>
          </View>
          <Ionicons name="heart" size={22} color={COLORS.primary} />
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : matches.length === 0 ? (
        <View style={styles.center}>
          <View style={styles.emptyIconCircle}>
            <Ionicons name="heart-dislike-outline" size={36} color={COLORS.primary} />
          </View>
          <Text style={styles.emptyTitle}>A pista ainda não reagiu</Text>
          <Text style={styles.emptyText}>
            Vai curtir mais perfis em A Pista.{"\n"}Quando alguém curtir de volta, aparece aqui!
          </Text>
        </View>
      ) : (
        <FlatList
          data={matches}
          keyExtractor={(item) => item.match_id}
          renderItem={renderCard}
          numColumns={2}
          contentContainerStyle={styles.grid}
          columnWrapperStyle={styles.row}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            newMatches.length > 0 ? (
              <View style={styles.storySection}>
                <Text style={styles.sectionLabel}>NOVOS MATCHES</Text>
                <FlatList
                  horizontal
                  data={newMatches}
                  keyExtractor={(item) => `ring_${item.match_id}`}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.storyList}
                  renderItem={({ item }) => (
                    <MatchRing
                      item={item}
                      onPress={() => navigateToMatch(item)}
                    />
                  )}
                />
                <View style={styles.storySeparator} />
                <Text style={styles.sectionLabel}>CONVERSAS</Text>
              </View>
            ) : null
          }
        />
      )}
    </View>
  );
}

// ════════════════════════════════════════════════════════════════
//  STYLES
// ════════════════════════════════════════════════════════════════
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },

  // ── Header ────────────────────────────────────────────────────
  header: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingTop: 12,
    paddingBottom: 16,
    alignItems: "center",
  },
  headerInner: {
    width: "100%",
    maxWidth: 480,
    paddingHorizontal: 24,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  title: {
    fontSize: 28,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 2,
    fontWeight: TYPOGRAPHY.weight.medium,
  },

  // ── Story row ─────────────────────────────────────────────────
  storySection: {
    marginBottom: 8,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textSecondary,
    letterSpacing: 1.5,
    paddingHorizontal: 4,
    marginBottom: 12,
  },
  storyList: {
    paddingRight: 16,
    gap: 14,
  },
  storySeparator: {
    height: 1,
    backgroundColor: COLORS.border,
    marginTop: 16,
    marginBottom: 16,
  },

  // ── Match ring (story avatar) ─────────────────────────────────
  ringCard: {
    alignItems: "center",
    width: RING_SIZE + 4,
  },
  ringOuter: {
    width: RING_SIZE,
    height: RING_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  ringBorder: {
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  ringBorderActive: {
    borderWidth: 2.5,
    borderColor: COLORS.primary,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 10,
    elevation: 6,
  },
  ringBorderDefault: {
    borderWidth: 2,
    borderColor: COLORS.border,
  },
  ringAvatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
  },
  ringAvatarEmpty: {
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: COLORS.surfaceHigh,
  },
  ringAvatarLetter: {
    fontSize: 24,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.primaryLight,
  },
  newBadge: {
    position: "absolute",
    bottom: 0,
    alignSelf: "center",
    backgroundColor: COLORS.primary,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.7,
    shadowRadius: 6,
    elevation: 4,
  },
  newBadgeText: {
    fontSize: 8,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#FFF",
    letterSpacing: 1,
  },
  ringUnread: {
    position: "absolute",
    top: 0,
    right: 0,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: COLORS.error,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 4,
    borderWidth: 2,
    borderColor: COLORS.background,
    shadowColor: COLORS.error,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    shadowRadius: 6,
    elevation: 4,
  },
  ringUnreadText: {
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#FFF",
  },
  ringName: {
    fontSize: 11,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    marginTop: 6,
    textAlign: "center",
    maxWidth: RING_SIZE,
  },

  // ── Empty state ───────────────────────────────────────────────
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 20,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 21,
  },

  // ── Grid ──────────────────────────────────────────────────────
  grid: {
    paddingHorizontal: CARD_PADDING,
    paddingTop: 16,
    paddingBottom: 24,
    alignSelf: "center",
    width: "100%",
    maxWidth: 480,
  },
  row: { gap: CARD_GAP, marginBottom: CARD_GAP },

  // ── Card ──────────────────────────────────────────────────────
  card: {
    width: CARD_W,
    height: CARD_H,
    borderRadius: SIZES.radius.lg,
    overflow: "hidden",
    backgroundColor: COLORS.surfaceHigh,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 10,
  },
  cardPhoto: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  cardPhotoEmpty: {
    backgroundColor: COLORS.surfaceHigh,
    justifyContent: "center",
    alignItems: "center",
  },
  cardPhotoLetter: {
    fontSize: 48,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.primaryLight,
  },

  // Gradient overlay
  cardOverlay: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: "55%",
    backgroundColor: "#000",
  },

  // Phase pill — top right
  phasePill: {
    position: "absolute",
    top: 10,
    right: 10,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
    elevation: 4,
  },
  phasePillText: {
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#FFF",
    letterSpacing: 0.2,
  },

  // Unread dot
  unreadDot: {
    position: "absolute",
    bottom: 48,
    right: 10,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: COLORS.error,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 5,
    borderWidth: 2,
    borderColor: COLORS.background,
    shadowColor: COLORS.error,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    shadowRadius: 8,
    elevation: 6,
  },
  unreadDotText: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#FFF",
  },

  // Aura pill — top left
  auraPill: {
    position: "absolute",
    top: 10,
    left: 10,
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 4,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderWidth: 1,
    borderColor: "rgba(255,215,0,0.2)",
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  auraPillText: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#FFD700",
    letterSpacing: 0.3,
  },

  // Bottom info
  cardBottom: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    padding: 12,
    paddingTop: 20,
  },
  cardName: {
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#FFF",
    letterSpacing: -0.3,
    textShadowColor: "rgba(0,0,0,0.7)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  cardCity: {
    fontSize: 11,
    color: "rgba(255,255,255,0.85)",
    fontWeight: TYPOGRAPHY.weight.medium,
    marginTop: 2,
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  shareDateBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    marginTop: 7,
    backgroundColor: "rgba(74, 222, 154, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(74, 222, 154, 0.45)",
    borderRadius: SIZES.radius.full,
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  shareDateText: {
    fontSize: 10,
    color: "#4ADE9A",
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  cardDate: {
    fontSize: 10,
    color: "rgba(255,255,255,0.6)",
    fontWeight: TYPOGRAPHY.weight.medium,
    marginTop: 3,
    textShadowColor: "rgba(0,0,0,0.5)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
});
