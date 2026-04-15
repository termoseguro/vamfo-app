import { useCallback, useState } from "react";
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
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS } from "../../lib/theme";

const CARD_GAP = 10;
const CARD_PADDING = 16;
const SCREEN_W = Dimensions.get("window").width;
// Capped at 480 (maxWidth), then 2 columns
const CONTENT_W = Math.min(SCREEN_W, 480);
const CARD_W = (CONTENT_W - CARD_PADDING * 2 - CARD_GAP) / 2;
const CARD_H = CARD_W * 1.45;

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
  conversa: "💬 Em conversa",
  trato:    "📋 Trato fechado",
  date:     "✅ Avaliado",
  avaliar:  "⭐ Avaliar!",
};

const PHASE_COLOR: Record<JourneyPhase, string> = {
  conversa: "rgba(0,0,0,0.45)",
  trato:    COLORS.primary,
  date:     "#2E7D32",
  avaliar:  "#F57F17",
};

// ── Card scrim (gradient bottom → top for text legibility) ──
function CardScrim() {
  if (Platform.OS === "web") {
    return (
      <View
        pointerEvents="none"
        style={[
          styles.cardOverlay,
          {
            background:
              "linear-gradient(to top, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.45) 40%, transparent 70%)",
          } as any,
        ]}
      />
    );
  }
  // Native: 5 stacked layers for a smooth gradient
  return (
    <>
      <View pointerEvents="none" style={[styles.cardOverlay, { height: "60%", opacity: 0.06 }]} />
      <View pointerEvents="none" style={[styles.cardOverlay, { height: "48%", opacity: 0.12 }]} />
      <View pointerEvents="none" style={[styles.cardOverlay, { height: "36%", opacity: 0.20 }]} />
      <View pointerEvents="none" style={[styles.cardOverlay, { height: "26%", opacity: 0.28 }]} />
      <View pointerEvents="none" style={[styles.cardOverlay, { height: "16%", opacity: 0.35 }]} />
    </>
  );
}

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

    // Não lidos primeiro, depois por data de match
    otherUsers.sort((a, b) => (b.unread > 0 ? 1 : 0) - (a.unread > 0 ? 1 : 0));
    setMatches(otherUsers);
    setLoading(false);
  }

  useFocusEffect(useCallback(() => { fetchMatches(); }, []));

  function formatDate(dateStr: string) {
    const diff = Date.now() - new Date(dateStr).getTime();
    const days = Math.floor(diff / 86400000);
    if (days === 0) return "hoje";
    if (days === 1) return "ontem";
    if (days < 7) return `${days}d atrás`;
    return new Date(dateStr).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
  }

  function renderCard({ item }: { item: MatchItem }) {
    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.88}
        onPress={() =>
          item.phase === "avaliar"
            ? router.push(`/review/${item.match_id}`)
            : router.push(`/chat/${item.match_id}`)
        }
      >
        {/* Photo */}
        {item.photo_url ? (
          <Image source={{ uri: item.photo_url }} style={styles.cardPhoto} resizeMode="cover" />
        ) : (
          <View style={[styles.cardPhoto, styles.cardPhotoEmpty]}>
            <Text style={styles.cardPhotoLetter}>{item.name.charAt(0).toUpperCase()}</Text>
          </View>
        )}

        {/* Gradient overlay — multi-layer scrim */}
        <CardScrim />

        {/* Phase badge — top right */}
        <View style={[
          styles.phasePill,
          { backgroundColor: item.blind_mode && item.phase === "conversa" ? "#1A1A2E" : PHASE_COLOR[item.phase] },
        ]}>
          <Text style={styles.phasePillText}>
            {item.blind_mode && item.phase === "conversa" ? "🙈 Às Cegas" : PHASE_LABEL[item.phase]}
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
            <Text style={styles.auraPillText}>★ {Number(item.aura_score).toFixed(1)}</Text>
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
        </View>
      </TouchableOpacity>
    );
  }

  const numMatches = matches.length;

  return (
    <View style={styles.root}>
      {/* Header */}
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
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : matches.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.emptyEmoji}>💔</Text>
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
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },

  header: {
    backgroundColor: COLORS.primary,
    paddingTop: 12,
    paddingBottom: 20,
    alignItems: "center",
  },
  headerInner: {
    width: "100%", maxWidth: 480,
    paddingHorizontal: 24,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
  },
  title: { fontSize: 30, fontWeight: "800", color: "#FFF", letterSpacing: -0.5 },
  subtitle: { fontSize: 13, color: "rgba(255,255,255,0.75)", marginTop: 2 },

  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
  emptyEmoji: { fontSize: 52, marginBottom: 14 },
  emptyTitle: { fontSize: 20, fontWeight: "700", color: COLORS.text, marginBottom: 8 },
  emptyText: {
    fontSize: 14, color: COLORS.textSecondary,
    textAlign: "center", lineHeight: 21,
  },

  // Grid
  grid: {
    paddingHorizontal: CARD_PADDING,
    paddingTop: 16,
    paddingBottom: 24,
    alignSelf: "center",
    width: "100%",
    maxWidth: 480,
  },
  row: { gap: CARD_GAP, marginBottom: CARD_GAP },

  // Card
  card: {
    width: CARD_W,
    height: CARD_H,
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: COLORS.border,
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
    top: 0, left: 0, right: 0, bottom: 0,
  },
  cardPhotoEmpty: {
    backgroundColor: COLORS.primaryLight,
    justifyContent: "center",
    alignItems: "center",
  },
  cardPhotoLetter: {
    fontSize: 52, fontWeight: "800", color: COLORS.primary,
  },

  // Gradient overlay — base style for scrim layers
  cardOverlay: {
    position: "absolute",
    bottom: 0, left: 0, right: 0,
    height: "55%",
    backgroundColor: "#000",
  },

  // Phase pill — top right
  phasePill: {
    position: "absolute",
    top: 10, right: 10,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
    elevation: 4,
  },
  phasePillText: {
    fontSize: 9, fontWeight: "800",
    color: "#FFF",
    letterSpacing: 0.2,
  },

  unreadDot: {
    position: "absolute",
    bottom: 48, right: 10,
    minWidth: 22, height: 22, borderRadius: 11,
    backgroundColor: "#E53935",
    justifyContent: "center", alignItems: "center",
    paddingHorizontal: 5,
    borderWidth: 2, borderColor: "#FFF",
    shadowColor: "#E53935",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    shadowRadius: 8,
    elevation: 6,
  },
  unreadDotText: { fontSize: 10, fontWeight: "800", color: "#FFF" },

  // Aura pill — top left
  auraPill: {
    position: "absolute",
    top: 10, left: 10,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: "rgba(0,0,0,0.5)",
    borderWidth: 1,
    borderColor: "rgba(255,215,0,0.25)",
    shadowColor: "#FFD700",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 3,
  },
  auraPillText: {
    fontSize: 10, fontWeight: "800", color: "#FFD700",
    letterSpacing: 0.3,
  },

  // Bottom info
  cardBottom: {
    position: "absolute",
    bottom: 0, left: 0, right: 0,
    padding: 12,
    paddingTop: 20,
    backgroundColor: "transparent",
  },
  cardName: {
    fontSize: 17, fontWeight: "800", color: "#FFF",
    letterSpacing: -0.3,
    textShadowColor: "rgba(0,0,0,0.7)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  cardCity: {
    fontSize: 11, color: "rgba(255,255,255,0.85)",
    marginTop: 2,
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  cardDate: {
    fontSize: 10, color: "rgba(255,255,255,0.65)",
    marginTop: 3,
    textShadowColor: "rgba(0,0,0,0.5)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
});
