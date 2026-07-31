import { useEffect, useRef, useState } from "react";
import {
  View, Text, TouchableOpacity, StyleSheet,
  ScrollView, FlatList, Image, ActivityIndicator,
  Dimensions, SafeAreaView, Alert,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { supabase } from "../../lib/supabase";
import { COLORS } from "../../lib/theme";
import ReputationCard from "../../components/ReputationCard";
import ComplimentSheet from "../../components/ComplimentSheet";
import LikeWithCommentModal from "../../components/LikeWithCommentModal";
import VamfoMatchModal from "../../components/VamfoMatchModal";
import ReportBlockSheet from "../../components/ReportBlockSheet";
import { useAuth } from "../../lib/AuthProvider";
import { fetchPremiumTier, tierCovers, type PremiumTier } from "../../lib/premiumAccess";
import { likeUser } from "../../lib/likeUser";
import { Ionicons } from "@expo/vector-icons";

const SCREEN_W = Dimensions.get("window").width;
const PHOTO_H = Math.round(Math.min(SCREEN_W, 480) * 1.2);

// Badge de intenção (looking_for) — "Algo sério" visível e legítimo
// tira a fama de "app só de pegação" sem excluir quem quer casual.
const LOOKING_FOR_META: Record<string, { label: string; icon: string; color: string }> = {
  serious:    { label: "Buscando algo sério", icon: "heart",           color: "#D98898" },
  casual:     { label: "Algo casual",         icon: "flash",           color: "#F5A623" },
  friendship: { label: "Amizades",            icon: "people",          color: "#4B8BF5" },
  not_sure:   { label: "Aberto ao que vier",  icon: "compass",         color: "#4ADE9A" },
};

function calcAge(birthday: string): number | null {
  const today = new Date();
  const birth = new Date(birthday);
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return age > 10 ? age : null;
}

function zodiacEmoji(z: string): string {
  const map: Record<string, string> = {
    "Áries": "♈", "Touro": "♉", "Gêmeos": "♊", "Câncer": "♋",
    "Leão": "♌", "Virgem": "♍", "Libra": "♎", "Escorpião": "♏",
    "Sagitário": "♐", "Capricórnio": "♑", "Aquário": "♒", "Peixes": "♓",
  };
  return map[z] ?? "✨";
}

type UserProfile = {
  id: string;
  name: string;
  bio: string | null;
  birthday: string | null;
  height_cm: number | null;
  city: string | null;
  neighborhood: string | null;
  job_title: string | null;
  education: string | null;
  looking_for: string | null;
  zodiac: string | null;
  smoking: string | null;
  drinking: string | null;
  exercise: string | null;
  pets: string | null;
  kids: string | null;
  languages: string[] | null;
  interests: string[] | null;
  prompt1_question: string | null;
  prompt1_answer: string | null;
  prompt2_question: string | null;
  prompt2_answer: string | null;
  prompt3_question: string | null;
  prompt3_answer: string | null;
  music_track: string | null;
  music_artist: string | null;
  music_artwork_url: string | null;
  aura_score: number;
  is_top_rated: boolean;
  is_verified: boolean;
};

export default function UserProfileScreen() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const router = useRouter();

  const { user } = useAuth();

  const [profile, setProfile]       = useState<UserProfile | null>(null);
  const [photos, setPhotos]         = useState<string[]>([]);
  const [topTags, setTopTags]       = useState<string[]>([]);
  const [reviewCount, setReviewCount] = useState(0);
  const [loading, setLoading]       = useState(true);
  const [currentPhoto, setCurrentPhoto] = useState(0);

  // Compliment state
  const [complimentOpen, setComplimentOpen] = useState(false);
  const [reportOpen, setReportOpen]         = useState(false);
  const [myCoins, setMyCoins]               = useState(0);

  // Premium tier + like-with-comment (Hinge premium)
  const [tier, setTier]               = useState<PremiumTier>("free");
  const [likeCommentOpen, setLikeCommentOpen] = useState(false);
  const [matchModal, setMatchModal] = useState<{ name: string; photoUrl: string | null; matchId: string | null } | null>(null);

  // Fetch coins do user logado + tier premium
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const [{ data: walletData }, fetchedTier] = await Promise.all([
        supabase
          .from("wallet")
          .select("vamfo_coins_balance")
          .eq("user_id", user.id)
          .maybeSingle(),
        fetchPremiumTier(),
      ]);
      if (cancelled) return;
      setMyCoins(walletData?.vamfo_coins_balance ?? 0);
      setTier(fetchedTier);
    })();
    return () => { cancelled = true; };
  }, [user]);

  // Submit do Like-with-comment (Super+)
  // like_user v3 (migration 056) grava o comentário e, no match,
  // entrega como primeira mensagem do chat — uma chamada só.
  async function handleLikeWithComment(comment: string | null) {
    if (!user || !profile) return;

    const { data: matchData, error } = await likeUser(profile.id, { comment });
    if (error) {
      Alert.alert("Erro", error.message);
      return;
    }

    if (matchData?.is_match) {
      setMatchModal({
        name: profile.name,
        photoUrl: photos[0] ?? null,
        matchId: matchData.match_id ?? null,
      });
    }
  }

  useEffect(() => {
    if (!userId) return;
    load();
  }, [userId]);

  async function load() {
    const [profileRes, photosRes, reviewsRes] = await Promise.all([
      supabase
        .from("users")
        .select(`id, name, bio, birthday, height_cm, city, neighborhood,
          job_title, education, looking_for, zodiac, smoking, drinking,
          exercise, pets, kids, languages, interests,
          prompt1_question, prompt1_answer, prompt2_question, prompt2_answer,
          prompt3_question, prompt3_answer,
          music_track, music_artist, music_artwork_url,
          aura_score, is_top_rated, is_verified`)
        .eq("id", userId)
        .single(),
      supabase
        .from("profile_photos")
        .select("photo_path")
        .eq("user_id", userId)
        .order("position"),
      supabase
        .from("reviews")
        .select("tags, stars")
        .eq("reviewed_id", userId),
    ]);

    if (profileRes.data) setProfile(profileRes.data as UserProfile);

    if (photosRes.data?.length) {
      setPhotos(photosRes.data.map((p: any) => {
        const { data: url } = supabase.storage
          .from("profile-photos")
          .getPublicUrl(p.photo_path);
        return url.publicUrl;
      }));
    }

    if (reviewsRes.data?.length) {
      setReviewCount(reviewsRes.data.length);
      const tagCount: Record<string, number> = {};
      reviewsRes.data.forEach((r: any) => {
        if (r.stars >= 4 && Array.isArray(r.tags)) {
          r.tags.forEach((t: string) => { tagCount[t] = (tagCount[t] ?? 0) + 1; });
        }
      });
      setTopTags(
        Object.entries(tagCount)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([tag]) => tag)
      );
    }

    setLoading(false);
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      </SafeAreaView>
    );
  }

  if (!profile) {
    return (
      <SafeAreaView style={styles.root}>
        <TouchableOpacity style={styles.backBtnAlt} onPress={() => router.back()}>
          <Text style={styles.backIconAlt}>‹</Text>
        </TouchableOpacity>
        <View style={styles.center}>
          <Text style={{ color: COLORS.textSecondary, fontSize: 15 }}>Perfil não encontrado.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const age  = profile.birthday ? calcAge(profile.birthday) : null;
  const aura = profile.aura_score > 0 ? Number(profile.aura_score).toFixed(1) : null;

  const infoChips = [
    profile.height_cm   ? `📏 ${profile.height_cm} cm`      : null,
    profile.education   ? `🎓 ${profile.education}`         : null,
    profile.looking_for ? `💫 ${profile.looking_for}`       : null,
    profile.zodiac      ? `${zodiacEmoji(profile.zodiac)} ${profile.zodiac}` : null,
  ].filter(Boolean) as string[];

  const lifeChips = [
    profile.smoking  ? `🚬 ${profile.smoking}`  : null,
    profile.drinking ? `🍷 ${profile.drinking}` : null,
    profile.exercise ? `🏃 ${profile.exercise}` : null,
    profile.pets     ? `🐾 ${profile.pets}`     : null,
    profile.kids     ? `👶 ${profile.kids}`     : null,
  ].filter(Boolean) as string[];

  const photoList = photos.length > 0 ? photos : [null as null];

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView showsVerticalScrollIndicator={false} bounces={false}>

        {/* ── Photo Pager ── */}
        <View style={[styles.photoWrap, { height: PHOTO_H }]}>
          <FlatList
            data={photoList}
            keyExtractor={(_, i) => String(i)}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            scrollEnabled={photoList.length > 1}
            onMomentumScrollEnd={(e) => {
              const idx = Math.round(e.nativeEvent.contentOffset.x / SCREEN_W);
              setCurrentPhoto(idx);
            }}
            renderItem={({ item }) =>
              item ? (
                <Image source={{ uri: item }} style={[styles.photo, { width: SCREEN_W, height: PHOTO_H }]} resizeMode="cover" />
              ) : (
                <View style={[styles.photo, styles.photoEmpty, { width: SCREEN_W, height: PHOTO_H }]}>
                  <Text style={styles.photoLetter}>{profile.name.charAt(0).toUpperCase()}</Text>
                </View>
              )
            }
          />

          {/* Gradient scrim */}
          <View style={styles.scrim} />

          {/* Back button */}
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Text style={styles.backIcon}>‹</Text>
          </TouchableOpacity>

          {/* Botões flutuantes premium (top-right) */}
          {user && profile && user.id !== profile.id && (
            <View style={styles.topActionsCol}>
              {/* Elogio (Bumble) */}
              <TouchableOpacity
                style={styles.complimentBtn}
                onPress={() => setComplimentOpen(true)}
                activeOpacity={0.82}
                accessibilityRole="button"
                accessibilityLabel={`Mandar elogio para ${profile.name}`}
              >
                <Ionicons name="sparkles" size={16} color="#FFD700" />
                <Text style={styles.complimentBtnText}>Elogio</Text>
              </TouchableOpacity>

              {/* Curtir com mensagem (Hinge — Super+) */}
              {tierCovers(tier, "super") && (
                <TouchableOpacity
                  style={styles.likeMsgBtn}
                  onPress={() => setLikeCommentOpen(true)}
                  activeOpacity={0.82}
                  accessibilityRole="button"
                  accessibilityLabel={`Curtir com mensagem ${profile.name}`}
                >
                  <Ionicons name="chatbubble-ellipses" size={16} color="#A78BFA" />
                  <Text style={styles.likeMsgBtnText}>Curtir+</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Dots */}
          {photoList.length > 1 && (
            <View style={styles.dots}>
              {photoList.map((_, i) => (
                <View key={i} style={[styles.dot, i === currentPhoto && styles.dotActive]} />
              ))}
            </View>
          )}

          {/* Name overlay at bottom of photo */}
          <View style={styles.photoBottom}>
            <View style={styles.nameRow}>
              <Text style={styles.nameText} numberOfLines={1}>
                {profile.name}{age ? `, ${age}` : ""}
              </Text>
              {profile.is_verified && (
                <View style={styles.verifiedBadge}>
                  <Text style={styles.verifiedText}>✓</Text>
                </View>
              )}
              {profile.is_top_rated && (
                <View style={styles.topBadge}>
                  <Text style={styles.topBadgeText}>TOP</Text>
                </View>
              )}
            </View>
            {(profile.city || profile.job_title) && (
              <Text style={styles.nameSubText} numberOfLines={1}>
                {[profile.city, profile.job_title].filter(Boolean).join(" · ")}
              </Text>
            )}
          </View>
        </View>

        {/* ── Content ── */}
        <View style={styles.content}>

          {/* Intenção declarada — sinaliza que o app serve a todos os objetivos */}
          {profile.looking_for && LOOKING_FOR_META[profile.looking_for] && (
            <View style={[styles.intentBadge, { borderColor: LOOKING_FOR_META[profile.looking_for].color }]}>
              <Ionicons
                name={LOOKING_FOR_META[profile.looking_for].icon as any}
                size={14}
                color={LOOKING_FOR_META[profile.looking_for].color}
              />
              <Text style={[styles.intentText, { color: LOOKING_FOR_META[profile.looking_for].color }]}>
                {LOOKING_FOR_META[profile.looking_for].label}
              </Text>
            </View>
          )}

          {/* Reputação (Activity Rings + distribuição + tags ≥3) */}
          <View style={{ marginBottom: 16 }}>
            <ReputationCard userId={profile.id} />
          </View>

          {/* Bio */}
          {profile.bio ? (
            <View style={styles.section}>
              <Text style={styles.bioText}>{profile.bio}</Text>
            </View>
          ) : null}

          {/* Sobre */}
          {infoChips.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Sobre</Text>
              <View style={styles.chipsRow}>
                {infoChips.map((c) => (
                  <View key={c} style={styles.chip}><Text style={styles.chipText}>{c}</Text></View>
                ))}
              </View>
            </View>
          )}

          {/* Estilo de vida */}
          {lifeChips.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Estilo de vida</Text>
              <View style={styles.chipsRow}>
                {lifeChips.map((c) => (
                  <View key={c} style={styles.chip}><Text style={styles.chipText}>{c}</Text></View>
                ))}
              </View>
            </View>
          )}

          {/* Interesses */}
          {profile.interests && profile.interests.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Interesses</Text>
              <View style={styles.chipsRow}>
                {profile.interests.map((i) => (
                  <View key={i} style={styles.chipAccent}><Text style={styles.chipAccentText}>{i}</Text></View>
                ))}
              </View>
            </View>
          )}

          {/* Idiomas */}
          {profile.languages && profile.languages.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Idiomas</Text>
              <View style={styles.chipsRow}>
                {profile.languages.map((l) => (
                  <View key={l} style={styles.chip}><Text style={styles.chipText}>🗣 {l}</Text></View>
                ))}
              </View>
            </View>
          )}

          {/* Prompts */}
          {/* Música do perfil (Anthem) */}
          {profile.music_track && (
            <View style={styles.musicCard}>
              {profile.music_artwork_url ? (
                <Image source={{ uri: profile.music_artwork_url }} style={styles.musicArt} />
              ) : (
                <View style={[styles.musicArt, styles.musicArtEmpty]}>
                  <Ionicons name="musical-notes" size={18} color={COLORS.primaryLight} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.musicLabel}>MINHA MÚSICA</Text>
                <Text style={styles.musicTrack} numberOfLines={1}>{profile.music_track}</Text>
                {profile.music_artist && (
                  <Text style={styles.musicArtist} numberOfLines={1}>{profile.music_artist}</Text>
                )}
              </View>
              <Ionicons name="musical-note" size={16} color={COLORS.primary} />
            </View>
          )}

          {profile.prompt1_question && profile.prompt1_answer && (
            <View style={styles.promptCard}>
              <Text style={styles.promptQ}>{profile.prompt1_question}</Text>
              <Text style={styles.promptA}>{profile.prompt1_answer}</Text>
            </View>
          )}
          {profile.prompt2_question && profile.prompt2_answer && (
            <View style={styles.promptCard}>
              <Text style={styles.promptQ}>{profile.prompt2_question}</Text>
              <Text style={styles.promptA}>{profile.prompt2_answer}</Text>
            </View>
          )}
          {profile.prompt3_question && profile.prompt3_answer && (
            <View style={styles.promptCard}>
              <Text style={styles.promptQ}>{profile.prompt3_question}</Text>
              <Text style={styles.promptA}>{profile.prompt3_answer}</Text>
            </View>
          )}

          {/* ── Denunciar / Bloquear (exigência App Store 1.2) ── */}
          {user && profile && user.id !== profile.id && (
            <TouchableOpacity
              style={styles.reportBtn}
              onPress={() => setReportOpen(true)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Denunciar ou bloquear ${profile.name}`}
            >
              <Ionicons name="flag-outline" size={14} color={COLORS.textDisabled} />
              <Text style={styles.reportBtnText}>Denunciar ou bloquear</Text>
            </TouchableOpacity>
          )}

        </View>
        <View style={{ height: 48 }} />
      </ScrollView>

      {/* ── Denunciar / Bloquear ── */}
      {user && profile && (
        <ReportBlockSheet
          visible={reportOpen}
          targetUserId={profile.id}
          targetName={profile.name}
          onClose={() => setReportOpen(false)}
          onBlocked={() => router.back()}
        />
      )}

      {/* ── Compliment Sheet (Bumble) ── */}
      {user && profile && (
        <ComplimentSheet
          visible={complimentOpen}
          recipientName={profile.name}
          recipientId={profile.id}
          photoPosition={currentPhoto + 1}
          myCoinsBalance={myCoins}
          onSent={(newBalance) => setMyCoins(newBalance)}
          onClose={() => setComplimentOpen(false)}
        />
      )}

      {/* ── Like com mensagem (Hinge Super+) ── */}
      {user && profile && (
        <LikeWithCommentModal
          visible={likeCommentOpen}
          targetName={profile.name}
          onSubmit={handleLikeWithComment}
          onClose={() => setLikeCommentOpen(false)}
        />
      )}

      {/* ── Match modal (VAMFO premium) ── */}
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },

  // Photo
  photoWrap: { width: "100%", overflow: "hidden", backgroundColor: COLORS.border },
  photo: {},
  photoEmpty: { backgroundColor: COLORS.primaryLight, justifyContent: "center", alignItems: "center" },
  photoLetter: { fontSize: 72, fontWeight: "800", color: COLORS.primary },

  scrim: {
    position: "absolute", bottom: 0, left: 0, right: 0,
    height: "65%",
    backgroundColor: "rgba(0,0,0,0.52)",
  },

  backBtn: {
    position: "absolute", top: 14, left: 14,
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center", alignItems: "center",
  },
  backIcon: { fontSize: 28, color: "#FFF", lineHeight: 32, marginLeft: -2 },
  backBtnAlt: { position: "absolute", top: 14, left: 14, padding: 8 },
  backIconAlt: { fontSize: 32, color: COLORS.primary },

  // Coluna de ações premium (top-right da foto)
  topActionsCol: {
    position: "absolute", top: 14, right: 14,
    gap: 8,
    alignItems: "flex-end",
  },
  complimentBtn: {
    flexDirection: "row", alignItems: "center", gap: 6,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderWidth: 1, borderColor: "rgba(255,215,0,0.5)",
    borderRadius: 22, paddingHorizontal: 12, paddingVertical: 8,
    shadowColor: "#FFD700",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
  },
  complimentBtnText: {
    color: "#FFD700",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  // Curtir com mensagem (Hinge Super+)
  likeMsgBtn: {
    flexDirection: "row", alignItems: "center", gap: 6,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderWidth: 1, borderColor: "rgba(167,139,250,0.55)",
    borderRadius: 22, paddingHorizontal: 12, paddingVertical: 8,
    shadowColor: "#A78BFA",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
  },
  likeMsgBtnText: {
    color: "#A78BFA",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.4,
  },

  dots: {
    position: "absolute", bottom: 80, left: 0, right: 0,
    flexDirection: "row", justifyContent: "center", gap: 5,
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.4)" },
  dotActive: { backgroundColor: "#FFF", width: 18, borderRadius: 3 },

  photoBottom: {
    position: "absolute", bottom: 0, left: 0, right: 0,
    padding: 20, paddingBottom: 16,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  nameText: { fontSize: 28, fontWeight: "800", color: "#FFF", flexShrink: 1 },
  nameSubText: { fontSize: 14, color: "rgba(255,255,255,0.85)", marginTop: 3, fontWeight: "500" },
  verifiedBadge: {
    width: 26, height: 26, borderRadius: 13,
    backgroundColor: "#1DA1F2",
    justifyContent: "center", alignItems: "center",
  },
  verifiedText: { fontSize: 13, color: "#FFF", fontWeight: "800" },
  topBadge: {
    backgroundColor: "#FFB300", borderRadius: 8,
    paddingHorizontal: 8, paddingVertical: 2,
  },
  topBadgeText: { fontSize: 10, fontWeight: "800", color: "#FFF" },

  // Content
  content: {
    paddingHorizontal: 20,
    paddingTop: 20,
    maxWidth: 480,
    alignSelf: "center",
    width: "100%",
  },

  // Aura
  auraBlock: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 16,
  },
  auraRow: { flexDirection: "row", alignItems: "center", gap: 3, marginBottom: 10 },
  auraStar: { fontSize: 22, color: "#E0E0E0" },
  auraStarOn: { color: "#FFB300" },
  auraScore: { fontSize: 18, fontWeight: "800", color: COLORS.text, marginLeft: 6 },
  auraCount: { fontSize: 13, color: COLORS.textSecondary },
  tagsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tagPill: {
    borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6,
    backgroundColor: COLORS.primaryLight, borderWidth: 1, borderColor: COLORS.primary,
  },
  tagPillText: { fontSize: 12, fontWeight: "600", color: COLORS.primary },

  // Sections
  section: { marginBottom: 20 },
  sectionLabel: {
    fontSize: 13, fontWeight: "700", color: COLORS.textSecondary,
    textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 10,
  },
  bioText: { fontSize: 16, color: COLORS.text, lineHeight: 24 },

  chipsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    borderRadius: 20, paddingHorizontal: 13, paddingVertical: 8,
    backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border,
  },
  chipText: { fontSize: 13, color: COLORS.text },
  chipAccent: {
    borderRadius: 20, paddingHorizontal: 13, paddingVertical: 8,
    backgroundColor: COLORS.primaryLight, borderWidth: 1, borderColor: COLORS.primary,
  },
  chipAccentText: { fontSize: 13, color: COLORS.primary, fontWeight: "600" },

  // Prompts
  reportBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    alignSelf: "center",
    marginTop: 28,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  reportBtnText: {
    fontSize: 12.5,
    color: COLORS.textDisabled,
    fontWeight: "600",
    textDecorationLine: "underline",
  },
  intentBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 14,
  },
  intentText: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  musicCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: COLORS.primarySurface,
    borderWidth: 1,
    borderColor: COLORS.primaryGlow,
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
  },
  musicArt: {
    width: 48,
    height: 48,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceHigh,
  },
  musicArtEmpty: {
    alignItems: "center",
    justifyContent: "center",
  },
  musicLabel: {
    fontSize: 9,
    fontWeight: "800",
    color: COLORS.primaryLight,
    letterSpacing: 1.4,
    marginBottom: 2,
  },
  musicTrack: {
    fontSize: 15,
    fontWeight: "700",
    color: COLORS.text,
  },
  musicArtist: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  promptCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16, padding: 18,
    borderWidth: 1, borderColor: COLORS.border,
    marginBottom: 14,
  },
  promptQ: { fontSize: 12, fontWeight: "700", color: COLORS.primary, marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.4 },
  promptA: { fontSize: 16, color: COLORS.text, lineHeight: 24 },
});
