/**
 * app/crushtime.tsx — CrushTime 💘
 *
 * Minigame diário (estilo Happn): 4 perfis, 1 deles te curtiu.
 * Adivinhou → match instantâneo. Errou → volta amanhã (e o Super
 * mostra a lista inteira — upsell natural do likes-received).
 *
 * Anti-cheat: o servidor nunca envia quem é o liker; o palpite é
 * validado na RPC submit_crushtime_guess (migration 058).
 */

import { useEffect, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
  useWindowDimensions,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import { supabase } from "../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY, FONTS, GRADIENTS, SCRIM_LOCATIONS } from "../lib/theme";
import VamfoMatchModal from "../components/VamfoMatchModal";
import PressableScale from "../components/PressableScale";

type CardProfile = {
  id: string;
  name: string;
  birthday: string | null;
  city: string | null;
  photo_path: string | null;
  photo_url?: string | null;
};

type Phase = "loading" | "unavailable" | "played" | "picking" | "lost";

function calcAge(birthday: string | null): number | null {
  if (!birthday) return null;
  const b = new Date(birthday);
  const n = new Date();
  let age = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) age--;
  return age;
}

export default function CrushTime() {
  const router = useRouter();
  const { width } = useWindowDimensions();

  const [phase, setPhase]         = useState<Phase>("loading");
  const [wonToday, setWonToday]   = useState<boolean | null>(null);
  const [reason, setReason]       = useState<string>("");
  const [profiles, setProfiles]   = useState<CardProfile[]>([]);
  const [selected, setSelected]   = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [matchModal, setMatchModal] = useState<{ name: string; photoUrl: string | null; matchId: string | null } | null>(null);
  const [myPhotoUrl, setMyPhotoUrl] = useState<string | null>(null);

  const CARD_W = Math.min((width - 48 - 12) / 2, 200);

  useEffect(() => {
    load();
    // Minha foto pro modal de match
    supabase.auth.getUser().then(({ data }) => {
      const uid = data.user?.id;
      if (!uid) return;
      supabase.from("profile_photos").select("photo_path")
        .eq("user_id", uid).eq("position", 1).maybeSingle()
        .then(({ data: p }) => {
          if (p?.photo_path) {
            const { data: u } = supabase.storage.from("profile-photos").getPublicUrl(p.photo_path);
            setMyPhotoUrl(u.publicUrl);
          }
        });
    });
  }, []);

  async function load() {
    const { data, error } = await supabase.rpc("get_crushtime_round");
    if (error || !data?.success) {
      setPhase("unavailable");
      setReason("Não deu para carregar. Tenta de novo mais tarde.");
      return;
    }
    if (!data.available) {
      setPhase("unavailable");
      setReason(
        data.reason === "no_pending_likes"
          ? "Nenhuma curtida pendente por enquanto. Continua na Pista que logo aparece alguém 👀"
          : "Ainda não tem gente suficiente na sua região para jogar. Volta logo!"
      );
      return;
    }

    const cards: CardProfile[] = (data.profiles ?? []).map((p: any) => {
      let url: string | null = null;
      if (p.photo_path) {
        const { data: u } = supabase.storage.from("profile-photos").getPublicUrl(p.photo_path);
        url = u.publicUrl;
      }
      return { ...p, photo_url: url };
    });
    setProfiles(cards);

    if (data.played) {
      setWonToday(data.won ?? null);
      setPhase("played");
    } else {
      setPhase("picking");
    }
  }

  async function handleConfirm() {
    if (!selected || submitting) return;
    setSubmitting(true);
    if (Platform.OS !== "web") {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }

    const { data, error } = await supabase.rpc("submit_crushtime_guess", { p_guess: selected });
    setSubmitting(false);

    if (error || !data?.success) {
      setReason("Não deu para enviar o palpite. Tenta de novo.");
      setPhase("unavailable");
      return;
    }

    if (data.won) {
      let photoUrl: string | null = null;
      if (data.liker_photo) {
        const { data: u } = supabase.storage.from("profile-photos").getPublicUrl(data.liker_photo);
        photoUrl = u.publicUrl;
      }
      setMatchModal({
        name: data.liker_name ?? "Alguém",
        photoUrl,
        matchId: data.match_id ?? null,
      });
    } else {
      setPhase("lost");
    }
  }

  // ── Render ──────────────────────────────────────────────────
  return (
    <View style={s.root}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.closeBtn} hitSlop={8}>
          <Ionicons name="close" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>CrushTime</Text>
        <View style={s.closeBtn} />
      </View>

      {phase === "loading" && (
        <View style={s.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      )}

      {phase === "unavailable" && (
        <View style={s.center}>
          <Text style={s.bigEmoji}>🕵️</Text>
          <Text style={s.stateTitle}>Sem rodada agora</Text>
          <Text style={s.stateText}>{reason}</Text>
          <TouchableOpacity style={s.ghostBtn} onPress={() => router.back()}>
            <Text style={s.ghostBtnText}>Voltar</Text>
          </TouchableOpacity>
        </View>
      )}

      {phase === "played" && (
        <View style={s.center}>
          <Text style={s.bigEmoji}>{wonToday ? "🎯" : "🙈"}</Text>
          <Text style={s.stateTitle}>
            {wonToday ? "Você acertou hoje!" : "Hoje não rolou"}
          </Text>
          <Text style={s.stateText}>
            {wonToday
              ? "O match de hoje já está nas suas conversas. Amanhã tem mais."
              : "Seu palpite de hoje já foi. Uma nova rodada abre amanhã."}
          </Text>
          <TouchableOpacity
            style={s.upsellBtn}
            onPress={() => router.push("/likes-received" as any)}
          >
            <Ionicons name="eye" size={16} color="#0E0E12" />
            <Text style={s.upsellBtnText}>Ver quem me curtiu agora</Text>
          </TouchableOpacity>
        </View>
      )}

      {(phase === "picking" || phase === "lost") && (
        <View style={s.gameWrap}>
          {phase === "picking" ? (
            <>
              <Text style={s.gameTitle}>
                Uma dessas pessoas{"\n"}
                <Text style={s.gameTitleAccent}>te curtiu.</Text>
              </Text>
              <Text style={s.gameSub}>Confia no seu faro — um palpite por dia.</Text>
            </>
          ) : (
            <>
              <Text style={s.gameTitle}>
                Não foi{" "}
                <Text style={s.gameTitleAccent}>dessa vez 🙈</Text>
              </Text>
              <Text style={s.gameSub}>
                A pessoa continua na sua lista de curtidas. Volta amanhã — ou espia agora.
              </Text>
            </>
          )}

          {/* Grid 2×2 */}
          <View style={s.grid}>
            {profiles.map((p) => {
              const age = calcAge(p.birthday);
              const isSel = selected === p.id;
              return (
                <TouchableOpacity
                  key={p.id}
                  style={[
                    s.card,
                    { width: CARD_W, height: CARD_W * 1.25 },
                    isSel && s.cardSelected,
                    phase === "lost" && s.cardDim,
                  ]}
                  onPress={() => {
                    if (phase !== "picking") return;
                    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
                    setSelected(p.id);
                  }}
                  activeOpacity={0.8}
                  disabled={phase === "lost"}
                >
                  {p.photo_url ? (
                    <Image source={{ uri: p.photo_url }} style={StyleSheet.absoluteFillObject} contentFit="cover" transition={150} />
                  ) : (
                    <View style={[StyleSheet.absoluteFillObject, s.cardEmpty]}>
                      <Ionicons name="person" size={40} color={COLORS.textDisabled} />
                    </View>
                  )}
                  <LinearGradient
                    colors={GRADIENTS.scrim}
                    locations={SCRIM_LOCATIONS}
                    style={s.cardScrim}
                    pointerEvents="none"
                  />
                  <View style={s.cardInfo}>
                    <Text style={s.cardName} numberOfLines={1}>
                      {p.name}{age !== null ? `, ${age}` : ""}
                    </Text>
                    {p.city ? <Text style={s.cardCity} numberOfLines={1}>{p.city}</Text> : null}
                  </View>
                  {isSel && (
                    <View style={s.selRing} pointerEvents="none">
                      <View style={s.selHeart}>
                        <Ionicons name="heart" size={16} color="#FFF" />
                      </View>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>

          {/* CTA */}
          {phase === "picking" ? (
            <PressableScale
              onPress={handleConfirm}
              disabled={!selected || submitting}
              style={[s.cta, (!selected || submitting) && { opacity: 0.4 }]}
              scaleTo={0.95}
              haptic="medium"
            >
              {submitting ? (
                <ActivityIndicator color="#FFF" size="small" />
              ) : (
                <Text style={s.ctaText}>
                  {selected ? "É essa pessoa! 💘" : "Escolha alguém"}
                </Text>
              )}
            </PressableScale>
          ) : (
            <TouchableOpacity
              style={s.upsellBtn}
              onPress={() => router.push("/paywall?reason=crushtime" as any)}
            >
              <Ionicons name="eye" size={16} color="#0E0E12" />
              <Text style={s.upsellBtnText}>Ver quem me curtiu com o Super</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Match! */}
      <VamfoMatchModal
        visible={!!matchModal}
        otherName={matchModal?.name ?? ""}
        otherPhotoUrl={matchModal?.photoUrl}
        myPhotoUrl={myPhotoUrl}
        onSendMessage={() => {
          const id = matchModal?.matchId;
          setMatchModal(null);
          if (id) router.replace(`/chat/${id}` as any);
          else router.replace("/(tabs)/matches");
        }}
        onClose={() => {
          setMatchModal(null);
          router.back();
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SIZES.padding.md,
    paddingTop: Platform.OS === "ios" ? 54 : 24,
    height: Platform.OS === "ios" ? 96 : 68,
  },
  closeBtn: { width: 40, height: 40, justifyContent: "center", alignItems: "center" },
  headerTitle: {
    fontSize: 16,
    fontFamily: FONTS.displayBold,
    color: COLORS.text,
    letterSpacing: 0.3,
  },

  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 40,
  },
  bigEmoji: { fontSize: 56, marginBottom: 16 },
  stateTitle: {
    fontSize: 24,
    fontFamily: FONTS.displayBold,
    color: COLORS.text,
    marginBottom: 8,
    textAlign: "center",
  },
  stateText: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 21,
    marginBottom: 28,
  },
  ghostBtn: { paddingVertical: 12, paddingHorizontal: 24 },
  ghostBtnText: { color: COLORS.textSecondary, fontSize: 14, fontWeight: TYPOGRAPHY.weight.medium },

  gameWrap: {
    flex: 1,
    alignItems: "center",
    paddingHorizontal: SIZES.padding.lg,
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
  },
  gameTitle: {
    fontSize: 30,
    fontFamily: FONTS.displayBold,
    color: COLORS.text,
    textAlign: "center",
    lineHeight: 38,
    marginTop: 8,
  },
  gameTitleAccent: { color: COLORS.primaryLight },
  gameSub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 8,
    marginBottom: 20,
    textAlign: "center",
  },

  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    justifyContent: "center",
  },
  card: {
    borderRadius: SIZES.radius.lg,
    overflow: "hidden",
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: "transparent",
  },
  cardSelected: {
    borderColor: COLORS.primary,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 12,
    elevation: 8,
  },
  cardDim: { opacity: 0.45 },
  cardEmpty: { alignItems: "center", justifyContent: "center" },
  cardScrim: {
    position: "absolute",
    left: 0, right: 0, bottom: 0,
    height: "55%",
  },
  cardInfo: {
    position: "absolute",
    left: 10, right: 10, bottom: 10,
  },
  cardName: {
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: "#FFF",
  },
  cardCity: {
    fontSize: 11,
    color: "rgba(255,255,255,0.75)",
    marginTop: 1,
  },
  selRing: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  selHeart: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 14,
    elevation: 10,
  },

  cta: {
    marginTop: 24,
    width: "100%",
    height: SIZES.component.buttonLg,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.xl,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 16,
    elevation: 9,
  },
  ctaText: {
    color: "#FFF",
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: 0.2,
  },
  upsellBtn: {
    marginTop: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#FCD34D",
    borderRadius: SIZES.radius.xl,
    paddingVertical: 14,
    paddingHorizontal: 22,
  },
  upsellBtnText: {
    color: "#0E0E12",
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weight.extraBold,
  },
});
