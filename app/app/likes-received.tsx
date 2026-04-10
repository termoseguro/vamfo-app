/**
 * VAMFO — Quem me Curtiu
 * app/likes-received.tsx
 *
 * Tela exclusiva de planos pagos. Mostra a lista de pessoas que ja
 * deram LIKE no usuario logado e ainda nao viraram match.
 *
 * Tier gating:
 *   • free  → LockedState (sem acesso, CTA pro paywall)
 *   • super → lista BORRADA (silhuetas, nomes parciais) → upsell pra Max
 *   • max   → lista nitida e completa
 *
 * O backend (get_likes_received) valida o tier de novo — esta UI e
 * apenas a primeira camada de UX. Se algum usuario fizer bypass do
 * front, a RPC ainda retorna vazio.
 */

import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Image,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { Stack, useRouter } from "expo-router";
import { useAuth } from "../lib/AuthProvider";
import { supabase } from "../lib/supabase";
import { useRevenueCat } from "../hooks/useRevenueCat";
import {
  checkPremiumAccess,
  fetchPremiumTier,
  type PremiumTier,
} from "../lib/premiumAccess";
import LockedState from "../components/LockedState";
import PressableScale from "../components/PressableScale";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";

/* ─────────────────────────── tipos ─────────────────────────── */

type Like = {
  user_id:     string;
  name:        string;
  age:         number | null;
  city:        string | null;
  photo_path:  string | null;
  is_verified: boolean;
  is_blurred:  boolean;
  liked_at:    string;
};

type LikeWithUrl = Like & { photo_url: string | null };

/* ─────────────────────────── tela ──────────────────────────── */

export default function LikesReceived() {
  const router = useRouter();
  const { user } = useAuth();
  const rc = useRevenueCat();

  // Tier vindo do backend (fallback do RC pra ambientes web)
  const [backendTier, setBackendTier] = useState<PremiumTier>("free");
  const [tierLoading, setTierLoading] = useState(true);

  const [likes,      setLikes]      = useState<LikeWithUrl[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  /* ── tier resolution ── */
  useEffect(() => {
    let mounted = true;
    fetchPremiumTier().then((t) => {
      if (mounted) {
        setBackendTier(t);
        setTierLoading(false);
      }
    });
    return () => { mounted = false; };
  }, [user?.id]);

  // RC tem precedencia se disponivel; senao, backend
  const tier: PremiumTier = rc.customerInfo?.tier ?? backendTier;
  const canSeeFull    = tier === "max";
  const canSeePartial = tier === "super" || tier === "max";

  /* ── load likes ── */
  const load = useCallback(async () => {
    if (!canSeePartial) { setLoading(false); return; }
    setLoading(true);
    const { data, error } = await supabase.rpc("get_likes_received", { p_limit: 50 });
    if (error || !data) {
      setLikes([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    // Resolve URLs publicas das fotos (so quando photo_path != null)
    const enriched: LikeWithUrl[] = (data as Like[]).map((l) => {
      if (!l.photo_path) return { ...l, photo_url: null };
      const { data: urlData } = supabase.storage
        .from("profile-photos")
        .getPublicUrl(l.photo_path);
      return { ...l, photo_url: urlData?.publicUrl ?? null };
    });
    setLikes(enriched);
    setLoading(false);
    setRefreshing(false);
  }, [canSeePartial]);

  useEffect(() => {
    if (!tierLoading) load();
  }, [load, tierLoading]);

  /* ── states ── */
  if (tierLoading) {
    return (
      <View style={styles.loadingRoot}>
        <ActivityIndicator color={COLORS.primary} size="large" />
      </View>
    );
  }

  // Free → bloqueio total
  if (tier === "free") {
    return (
      <>
        <Stack.Screen options={{ title: "Quem me Curtiu", headerShown: false }} />
        <LockedState
          icon="💖"
          title="Quem me Curtiu"
          description="Veja quem ja te deu like e de match com quem voce quiser, sem ficar deslizando por horas."
          requiredTier="super"
          benefits={[
            "Lista borrada de quem te curtiu (Super)",
            "Lista nitida e completa (Max)",
            "Filtros por idade, distancia e tags",
            "Sem perder ninguem que mostrou interesse",
          ]}
          paywallParams={{ feature: "who-liked" }}
        />
      </>
    );
  }

  // Super (parcial) → lista borrada com banner pra Max
  // Max (completa) → lista nitida
  return (
    <View style={styles.root}>
      <Stack.Screen options={{ title: "Quem me Curtiu", headerShown: false }} />

      {/* ── header ── */}
      <View style={styles.header}>
        <PressableScale style={styles.backBtn} onPress={() => router.back()}>
          <Text style={styles.backText}>← Voltar</Text>
        </PressableScale>
        <Text style={styles.title}>Quem me Curtiu</Text>
        <Text style={styles.subtitle}>
          {canSeeFull
            ? `${likes.length} ${likes.length === 1 ? "pessoa" : "pessoas"} curtiu voce`
            : "Pessoas curtiram voce — assine Max para ver claramente"}
        </Text>
      </View>

      {/* ── upsell para Max (so quando o tier e Super) ── */}
      {!canSeeFull && (
        <PressableScale
          style={styles.upsellBanner}
          onPress={() => router.push("/paywall?reason=lock&tier=max&feature=who-liked-full" as any)}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.upsellTitle}>Veja todos os rostos</Text>
            <Text style={styles.upsellText}>
              Upgrade para o Max e descubra quem ja se interessou por voce.
            </Text>
          </View>
          <Text style={styles.upsellArrow}>→</Text>
        </PressableScale>
      )}

      {/* ── lista ── */}
      {loading ? (
        <View style={styles.loadingRoot}>
          <ActivityIndicator color={COLORS.primary} />
        </View>
      ) : likes.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyIcon}>💫</Text>
          <Text style={styles.emptyTitle}>Sem novas curtidas ainda</Text>
          <Text style={styles.emptyText}>
            Continue dando like na Pista — quando alguem curtir voce de volta,
            aparece aqui antes de virar match.
          </Text>
        </View>
      ) : (
        <FlatList
          data={likes}
          keyExtractor={(l) => l.user_id}
          numColumns={2}
          contentContainerStyle={styles.gridContent}
          columnWrapperStyle={styles.gridRow}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); load(); }}
              tintColor={COLORS.primary}
            />
          }
          renderItem={({ item }) => (
            <LikeCard
              like={item}
              blurred={!canSeeFull}
              onPress={() => {
                if (canSeeFull) router.push(`/user/${item.user_id}` as any);
                else router.push("/paywall?reason=lock&tier=max&feature=who-liked-full" as any);
              }}
            />
          )}
        />
      )}
    </View>
  );
}

/* ─────────────────────────── card ─────────────────────────── */

function LikeCard({
  like,
  blurred,
  onPress,
}: {
  like:    LikeWithUrl;
  blurred: boolean;
  onPress: () => void;
}) {
  return (
    <PressableScale style={styles.card} onPress={onPress}>
      <View style={styles.cardPhotoWrap}>
        {like.photo_url ? (
          <Image
            source={{ uri: like.photo_url }}
            style={[styles.cardPhoto, blurred && styles.cardPhotoBlurred]}
            blurRadius={blurred ? 24 : 0}
          />
        ) : (
          <View style={[styles.cardPhoto, styles.cardPhotoEmpty]}>
            <Text style={styles.cardPhotoEmptyIcon}>{blurred ? "🔒" : "👤"}</Text>
          </View>
        )}
        {blurred && (
          <View style={styles.cardLockedOverlay}>
            <Text style={styles.cardLockedIcon}>🔒</Text>
          </View>
        )}
      </View>
      <View style={styles.cardInfo}>
        <Text style={styles.cardName} numberOfLines={1}>
          {blurred ? "Curtida secreta" : like.name}
          {!blurred && like.age != null && (
            <Text style={styles.cardAge}>, {like.age}</Text>
          )}
        </Text>
        {!blurred && like.city && (
          <Text style={styles.cardCity} numberOfLines={1}>{like.city}</Text>
        )}
      </View>
    </PressableScale>
  );
}

/* ─────────────────────────── styles ───────────────────────── */

const CARD_GAP = 12;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  loadingRoot: {
    flex: 1, backgroundColor: COLORS.background,
    alignItems: "center", justifyContent: "center",
  },

  header: {
    paddingTop: 56,
    paddingHorizontal: 24,
    paddingBottom: 16,
  },
  backBtn: {
    paddingVertical: 4,
    paddingHorizontal: 4,
    alignSelf: "flex-start",
    marginBottom: 12,
  },
  backText: { color: COLORS.primary, fontSize: 14, fontWeight: "700" },
  title: {
    fontSize: 26, fontWeight: "800",
    color: COLORS.text,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 13, color: COLORS.textSecondary,
    marginTop: 4,
  },

  upsellBanner: {
    marginHorizontal: 24,
    marginBottom: 16,
    padding: 16,
    backgroundColor: "rgba(252, 211, 77, 0.10)",
    borderRadius: SIZES.radius.xl,
    borderWidth: 1,
    borderColor: "#FCD34D",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  upsellTitle: {
    fontSize: 14, fontWeight: "800",
    color: "#FCD34D",
    marginBottom: 2,
  },
  upsellText: {
    fontSize: 12, color: COLORS.text,
    lineHeight: 17,
  },
  upsellArrow: {
    fontSize: 22, color: "#FCD34D", fontWeight: "800",
  },

  gridContent: {
    paddingHorizontal: 24 - CARD_GAP / 2,
    paddingBottom: 32,
  },
  gridRow: {
    gap: CARD_GAP,
    paddingHorizontal: CARD_GAP / 2,
  },

  card: {
    flex: 1,
    marginBottom: CARD_GAP,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1, borderColor: COLORS.border,
    overflow: "hidden",
  },
  cardPhotoWrap: {
    width: "100%",
    aspectRatio: 0.85,
    position: "relative",
  },
  cardPhoto: {
    width: "100%", height: "100%",
  },
  cardPhotoBlurred: {
    opacity: 0.85,
  },
  cardPhotoEmpty: {
    backgroundColor: COLORS.surfaceHigh,
    alignItems: "center",
    justifyContent: "center",
  },
  cardPhotoEmptyIcon: {
    fontSize: 36,
    color: COLORS.textDisabled,
  },
  cardLockedOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(14, 14, 18, 0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  cardLockedIcon: {
    fontSize: 32,
  },
  cardInfo: {
    padding: 12,
  },
  cardName: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.text,
  },
  cardAge: {
    fontSize: 13,
    color: COLORS.textSecondary,
    fontWeight: "500",
  },
  cardCity: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 2,
  },

  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  emptyIcon: {
    fontSize: 48,
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: COLORS.text,
    marginBottom: 8,
    textAlign: "center",
  },
  emptyText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 19,
  },
});
