/**
 * TopPicksRibbon — Top Picks do Dia (Tinder)
 *
 * Banner horizontal scrollable no topo da Pista mostrando 10
 * perfis curados pra hoje. A curadoria vem da RPC get_top_picks
 * (migration 053): ranking por is_top_rated, aura_score, com
 * randomização estável por user/dia.
 *
 * UX:
 *  • Header com eyebrow dourado "TOP PICKS · HOJE"
 *  • Cards pequenos (avatar + nome + rank #1, #2…)
 *  • Tap → abre perfil
 *  • Empty state oculta o ribbon
 */

import { useEffect, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  StyleSheet,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";

type Pick = {
  user_id: string;
  name: string;
  aura_score: number;
  is_top_rated: boolean;
  is_verified: boolean;
  city: string | null;
  job_title: string | null;
  bio: string | null;
  rank: number;
};

type PickWithPhoto = Pick & { photo_url: string | null };

export type TopPicksRibbonProps = {
  onPress: (userId: string) => void;
};

export default function TopPicksRibbon({ onPress }: TopPicksRibbonProps) {
  const [picks, setPicks] = useState<PickWithPhoto[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase.rpc("get_top_picks", { p_limit: 10 });
      if (cancelled) return;
      if (error || !data?.success) {
        setLoaded(true);
        return;
      }
      const rawPicks = (data.picks ?? []) as Pick[];
      if (rawPicks.length === 0) {
        setLoaded(true);
        return;
      }

      // Fetch fotos #1 em paralelo
      const userIds = rawPicks.map((p) => p.user_id);
      const { data: photosData } = await supabase
        .from("profile_photos")
        .select("user_id, photo_path")
        .in("user_id", userIds)
        .eq("position", 1);

      const photoMap: Record<string, string> = {};
      photosData?.forEach((p: any) => {
        const { data: urlData } = supabase.storage
          .from("profile-photos")
          .getPublicUrl(p.photo_path);
        photoMap[p.user_id] = urlData.publicUrl;
      });

      setPicks(
        rawPicks.map((p) => ({
          ...p,
          photo_url: photoMap[p.user_id] ?? null,
        }))
      );
      setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, []);

  if (!loaded || picks.length === 0) return null;

  return (
    <View style={styles.root}>
      <View style={styles.headerRow}>
        <View style={styles.eyebrowWrap}>
          <Ionicons name="sparkles" size={12} color="#FFD700" />
          <Text style={styles.eyebrow}>TOP PICKS · HOJE</Text>
        </View>
        <Text style={styles.subLabel}>{picks.length} perfis curados</Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {picks.map((pick) => (
          <PickCard key={pick.user_id} pick={pick} onPress={() => onPress(pick.user_id)} />
        ))}
      </ScrollView>
    </View>
  );
}

function PickCard({ pick, onPress }: { pick: PickWithPhoto; onPress: () => void }) {
  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={`${pick.name}, top pick número ${pick.rank}`}
    >
      <View style={styles.photoWrap}>
        {pick.photo_url ? (
          <Image source={{ uri: pick.photo_url }} style={styles.photo} />
        ) : (
          <View style={[styles.photo, styles.photoEmpty]}>
            <Ionicons name="person" size={28} color={COLORS.textDisabled} />
          </View>
        )}

        {/* Glow dourado pra top rated */}
        {pick.is_top_rated && <View style={styles.topRatedGlow} />}

        {/* Rank badge */}
        <View style={styles.rankBadge}>
          <Text style={styles.rankText}>#{pick.rank}</Text>
        </View>

        {/* Verified bottom-right */}
        {pick.is_verified && (
          <View style={styles.verifiedBadge}>
            <Ionicons name="checkmark" size={10} color="#FFF" />
          </View>
        )}
      </View>

      <Text style={styles.name} numberOfLines={1}>
        {pick.name}
      </Text>
      {pick.aura_score > 0 && (
        <View style={styles.auraRow}>
          <Ionicons name="star" size={9} color="#FFD700" />
          <Text style={styles.auraText}>{Number(pick.aura_score).toFixed(1)}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const CARD_W = 92;
const PHOTO_S = 72;

const styles = StyleSheet.create({
  root: {
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SIZES.padding.md,
    marginBottom: 8,
  },
  eyebrowWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#FFD700",
    letterSpacing: 1.6,
  },
  subLabel: {
    fontSize: 11,
    color: COLORS.textDisabled,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
  scrollContent: {
    paddingHorizontal: SIZES.padding.md,
    gap: 10,
  },

  card: {
    width: CARD_W,
    alignItems: "center",
    gap: 6,
  },
  photoWrap: {
    width: PHOTO_S,
    height: PHOTO_S,
    position: "relative",
  },
  photo: {
    width: PHOTO_S,
    height: PHOTO_S,
    borderRadius: PHOTO_S / 2,
    borderWidth: 2,
    borderColor: "#FFD700",
    backgroundColor: COLORS.surfaceHigh,
  },
  photoEmpty: {
    alignItems: "center",
    justifyContent: "center",
    borderColor: COLORS.border,
  },
  topRatedGlow: {
    position: "absolute",
    top: -4,
    left: -4,
    right: -4,
    bottom: -4,
    borderRadius: (PHOTO_S + 8) / 2,
    borderWidth: 1,
    borderColor: "rgba(255,215,0,0.4)",
    shadowColor: "#FFD700",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 8,
  },
  rankBadge: {
    position: "absolute",
    top: -4,
    left: -4,
    backgroundColor: "#FFD700",
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1.5,
    borderColor: COLORS.background,
  },
  rankText: {
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#0E0E12",
    letterSpacing: 0.3,
  },
  verifiedBadge: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: COLORS.background,
  },

  name: {
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    textAlign: "center",
    letterSpacing: -0.2,
  },
  auraRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  auraText: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: "#FFD700",
  },
});
