import { useEffect, useRef, useState } from "react";
import {
  View, Text, TouchableOpacity, StyleSheet,
  ScrollView, FlatList, Image, ActivityIndicator,
  Dimensions, SafeAreaView,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { supabase } from "../../lib/supabase";
import { COLORS } from "../../lib/theme";

const SCREEN_W = Dimensions.get("window").width;
const PHOTO_H = Math.round(Math.min(SCREEN_W, 480) * 1.2);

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
  aura_score: number;
  is_top_rated: boolean;
  is_verified: boolean;
};

export default function UserProfileScreen() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const router = useRouter();

  const [profile, setProfile]       = useState<UserProfile | null>(null);
  const [photos, setPhotos]         = useState<string[]>([]);
  const [topTags, setTopTags]       = useState<string[]>([]);
  const [reviewCount, setReviewCount] = useState(0);
  const [loading, setLoading]       = useState(true);
  const [currentPhoto, setCurrentPhoto] = useState(0);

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

          {/* Aura + Top Tags */}
          {aura && (
            <View style={styles.auraBlock}>
              <View style={styles.auraRow}>
                {[1,2,3,4,5].map((n) => (
                  <Text key={n} style={[styles.auraStar, n <= Math.round(parseFloat(aura)) && styles.auraStarOn]}>★</Text>
                ))}
                <Text style={styles.auraScore}>{aura}</Text>
                <Text style={styles.auraCount}>
                  · {reviewCount} {reviewCount === 1 ? "avaliação" : "avaliações"}
                </Text>
              </View>
              {topTags.length > 0 && (
                <View style={styles.tagsRow}>
                  {topTags.map((tag) => (
                    <View key={tag} style={styles.tagPill}>
                      <Text style={styles.tagPillText}>{tag}</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}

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

        </View>
        <View style={{ height: 48 }} />
      </ScrollView>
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
  promptCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16, padding: 18,
    borderWidth: 1, borderColor: COLORS.border,
    marginBottom: 14,
  },
  promptQ: { fontSize: 12, fontWeight: "700", color: COLORS.primary, marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.4 },
  promptA: { fontSize: 16, color: COLORS.text, lineHeight: 24 },
});
