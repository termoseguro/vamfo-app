/**
 * review/[matchId].tsx — Reviews Lulu 2.0
 * ─────────────────────────────────────────────────────────────
 * Tela de avaliação pós-encontro. Evolução da v1 com:
 *  • Nota geral (stars 1-5) — legado mantido
 *  • 4 ratings de categoria (educação, segurança, fidelidade foto, vibe)
 *  • Hashtags positivas e de alerta (pré-programadas)
 *  • Auto-moderação via trigger no backend (nota < 3 → pending)
 *
 * Princípio: tags pré-programadas only. Sem free text (lição Lulu).
 */

import { useEffect, useState } from "react";
import {
  View, Text, TouchableOpacity, StyleSheet,
  SafeAreaView, ScrollView, ActivityIndicator, Alert,
  Dimensions,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

// ─── Hashtags pré-programadas ────────────────────────────────────
const HASHTAGS_POSITIVES = [
  "#Respeitoso", "#BomPapo", "#Pontual", "#Divertido",
  "#FielAsFotos", "#FariaDeNovo", "#OtimaEnergia",
  "#Educado", "#Autentico", "#MeSentiSegura",
  "#Cheiroso", "#GentlemanLady", "#BoaVibe", "#Atencioso",
  "#SurpresaPositiva", "#Criativo",
];

const HASHTAGS_ALERTS = [
  "#DiferenteDasFotos", "#Desrespeitoso", "#AtrasouMuito",
  "#MaHigiene", "#NaoRespeitouLimites", "#FotosAntigas",
  "#SumiuNoDia", "#SemQuimica", "#Constrangedor",
  "#Arrogante", "#NoTelefoneOTempoTodo", "#SurpresaNegativa",
];

// ─── Category labels ─────────────────────────────────────────────
const CATEGORIES = [
  { key: "educacao" as const, label: "Educação e respeito", emoji: "🤝" },
  { key: "seguranca" as const, label: "Segurança e conforto", emoji: "🛡️" },
  { key: "fidelidade" as const, label: "Fidelidade às fotos", emoji: "📷" },
  { key: "vibe" as const, label: "Vibe e energia", emoji: "✨" },
];

type CatKey = "educacao" | "seguranca" | "fidelidade" | "vibe";

const { width: SCREEN_W } = Dimensions.get("window");
const MAX_W = Math.min(SCREEN_W, 480);

// ─── Star labels ─────────────────────────────────────────────────
const STAR_LABELS = ["", "Muito ruim", "Ruim", "Ok", "Bom!", "Incrível! 🔥"];

export default function Review() {
  const { matchId } = useLocalSearchParams<{ matchId: string }>();
  const { user } = useAuth();
  const router = useRouter();

  const [otherName, setOtherName]             = useState("");
  const [loading, setLoading]                 = useState(true);
  const [alreadyReviewed, setAlreadyReviewed] = useState(false);
  const [submitting, setSubmitting]           = useState(false);

  // Overall
  const [stars, setStars] = useState(0);

  // Category ratings
  const [catRatings, setCatRatings] = useState<Record<CatKey, number>>({
    educacao: 0,
    seguranca: 0,
    fidelidade: 0,
    vibe: 0,
  });

  // Hashtags
  const [selectedPositives, setSelectedPositives] = useState<string[]>([]);
  const [selectedAlerts, setSelectedAlerts]       = useState<string[]>([]);

  useEffect(() => {
    if (!matchId || !user) return;
    loadMatchInfo();
  }, [matchId]);

  async function loadMatchInfo() {
    const [matchRes, reviewRes] = await Promise.all([
      supabase
        .from("matches")
        .select(`user1_id, user2_id,
          user1:users!matches_user1_id_fkey(name),
          user2:users!matches_user2_id_fkey(name)`)
        .eq("id", matchId)
        .single(),
      supabase
        .from("reviews")
        .select("id")
        .eq("reviewer_id", user!.id)
        .eq("match_id", matchId)
        .maybeSingle(),
    ]);

    if (matchRes.data) {
      const isUser1 = matchRes.data.user1_id === user!.id;
      const other = isUser1
        ? (Array.isArray(matchRes.data.user2) ? matchRes.data.user2[0] : matchRes.data.user2)
        : (Array.isArray(matchRes.data.user1) ? matchRes.data.user1[0] : matchRes.data.user1);
      setOtherName(other?.name ?? "");
    }

    if (reviewRes.data) {
      setAlreadyReviewed(true);
    }

    setLoading(false);
  }

  function setCatRating(key: CatKey, val: number) {
    setCatRatings((prev) => ({ ...prev, [key]: val }));
  }

  function toggleHashtag(tag: string, type: "positive" | "alert") {
    if (type === "positive") {
      setSelectedPositives((prev) =>
        prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
      );
    } else {
      setSelectedAlerts((prev) =>
        prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
      );
    }
  }

  const allCatsFilled = Object.values(catRatings).every((v) => v > 0);
  const hasAnyHashtag = selectedPositives.length > 0 || selectedAlerts.length > 0;
  const canSubmit = stars > 0 && allCatsFilled && hasAnyHashtag;

  async function handleSubmit() {
    if (!canSubmit) {
      Alert.alert("Avaliação", "Preencha a nota geral, as 4 categorias e pelo menos uma hashtag.");
      return;
    }

    setSubmitting(true);

    // Build legacy tags array from hashtags for backwards compat
    const legacyTags = [...selectedPositives, ...selectedAlerts];

    const { data, error } = await supabase.rpc("submit_review", {
      p_match_id: matchId,
      p_stars: stars,
      p_tags: legacyTags,
      p_rating_educacao: catRatings.educacao,
      p_rating_seguranca: catRatings.seguranca,
      p_rating_fidelidade: catRatings.fidelidade,
      p_rating_vibe: catRatings.vibe,
      p_hashtags_positives: selectedPositives,
      p_hashtags_alerts: selectedAlerts,
    });
    setSubmitting(false);

    if (data?.success) {
      Alert.alert(
        "Obrigado! 🎉",
        "Sua avaliação foi enviada. Ela ajuda a comunidade a ser mais segura.",
        [{ text: "Fechar", onPress: () => router.back() }]
      );
    } else if (data?.error === "already_reviewed" || error?.code === "23505") {
      setAlreadyReviewed(true);
    } else if (data?.error === "no_trato") {
      Alert.alert("Erro", "Você precisa ter fechado O Trato antes de avaliar.");
    } else {
      Alert.alert("Erro", "Não foi possível enviar a avaliação.");
    }
  }

  // ── Loading ────────────────────────────────────────────────
  if (loading) {
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      </SafeAreaView>
    );
  }

  // ── Already reviewed ───────────────────────────────────────
  if (alreadyReviewed) {
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.headerOuter}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
              <Text style={styles.backIcon}>←</Text>
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Avaliar encontro</Text>
            <View style={{ width: 36 }} />
          </View>
        </View>
        <View style={styles.center}>
          <Text style={{ fontSize: 48, marginBottom: 16 }}>✅</Text>
          <Text style={styles.alreadyTitle}>Já avaliado!</Text>
          <Text style={styles.alreadySub}>
            Você já enviou sua avaliação{otherName ? ` para ${otherName}` : ""}.{"\n"}
            Avaliações não podem ser editadas.
          </Text>
          <TouchableOpacity style={styles.alreadyBtn} onPress={() => router.back()}>
            <Text style={styles.alreadyBtnText}>Voltar</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // ── Main form ──────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.headerOuter}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Text style={styles.backIcon}>←</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Avaliar encontro</Text>
          <View style={{ width: 36 }} />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* Nome */}
        <Text style={styles.prompt}>Como foi seu encontro com</Text>
        <Text style={styles.promptName}>{otherName}?</Text>

        {/* ── Nota geral (estrelas) ── */}
        <Text style={styles.sectionTitle}>Nota geral</Text>
        <View style={styles.starsRow}>
          {[1, 2, 3, 4, 5].map((n) => (
            <TouchableOpacity
              key={n}
              onPress={() => setStars(n)}
              style={styles.starBtn}
            >
              <Text style={[styles.star, n <= stars && styles.starActive]}>★</Text>
            </TouchableOpacity>
          ))}
        </View>
        {stars > 0 && <Text style={styles.starsLabel}>{STAR_LABELS[stars]}</Text>}

        {/* ── Category ratings ── */}
        <Text style={styles.sectionTitle}>Categorias</Text>
        <Text style={styles.sectionHint}>Avalie cada aspecto de 1 a 5</Text>

        {CATEGORIES.map((cat) => (
          <View key={cat.key} style={styles.catBlock}>
            <Text style={styles.catLabel}>
              {cat.emoji} {cat.label}
            </Text>
            <View style={styles.catDotsRow}>
              {[1, 2, 3, 4, 5].map((n) => (
                <TouchableOpacity
                  key={n}
                  onPress={() => setCatRating(cat.key, n)}
                  style={styles.catDotBtn}
                >
                  <View
                    style={[
                      styles.catDot,
                      n <= catRatings[cat.key] && styles.catDotActive,
                    ]}
                  />
                </TouchableOpacity>
              ))}
              <Text style={styles.catValue}>
                {catRatings[cat.key] > 0 ? catRatings[cat.key] : "—"}
              </Text>
            </View>
          </View>
        ))}

        {/* ── Hashtags positivas ── */}
        <Text style={[styles.sectionTitle, { marginTop: 28 }]}>
          O que foi bom?
        </Text>
        <Text style={styles.sectionHint}>Selecione quantas quiser</Text>
        <View style={styles.tagsGrid}>
          {HASHTAGS_POSITIVES.map((tag) => {
            const selected = selectedPositives.includes(tag);
            return (
              <TouchableOpacity
                key={tag}
                style={[styles.tag, selected && styles.tagPositive]}
                onPress={() => toggleHashtag(tag, "positive")}
                activeOpacity={0.7}
              >
                <Text style={[styles.tagText, selected && styles.tagTextPositive]}>
                  {tag}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* ── Hashtags de alerta ── */}
        <Text style={styles.sectionTitle}>Algo incomodou?</Text>
        <Text style={styles.sectionHint}>Suas respostas são anônimas</Text>
        <View style={styles.tagsGrid}>
          {HASHTAGS_ALERTS.map((tag) => {
            const selected = selectedAlerts.includes(tag);
            return (
              <TouchableOpacity
                key={tag}
                style={[styles.tag, selected && styles.tagNegative]}
                onPress={() => toggleHashtag(tag, "alert")}
                activeOpacity={0.7}
              >
                <Text style={[styles.tagText, selected && styles.tagTextNegative]}>
                  {tag}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* ── Privacidade ── */}
        <View style={styles.privacyBox}>
          <Text style={styles.privacyText}>
            🔒 Sua avaliação é anônima. Apenas o resumo agregado (média + hashtags)
            aparece no perfil de {otherName}. Avaliações com nota baixa ou alertas
            passam por moderação antes de serem publicadas.
          </Text>
        </View>

        {/* ── Submit ── */}
        <TouchableOpacity
          style={[styles.submitBtn, !canSubmit && styles.submitBtnDisabled]}
          onPress={handleSubmit}
          disabled={!canSubmit || submitting}
        >
          {submitting ? (
            <ActivityIndicator color="#FFF" />
          ) : (
            <Text style={styles.submitText}>Enviar avaliação</Text>
          )}
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── Styles ──────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },

  // Header
  headerOuter: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    alignItems: "center",
  },
  header: {
    width: "100%",
    maxWidth: MAX_W,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  backBtn: { padding: 6, width: 36 },
  backIcon: { fontSize: 24, color: COLORS.text },
  headerTitle: {
    flex: 1,
    textAlign: "center",
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },

  scroll: {
    padding: 24,
    alignItems: "center",
    maxWidth: MAX_W,
    alignSelf: "center",
    width: "100%",
  },

  prompt: { fontSize: 16, color: COLORS.textSecondary, textAlign: "center" },
  promptName: {
    fontSize: 26,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    textAlign: "center",
    marginBottom: 28,
  },

  // Section
  sectionTitle: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    alignSelf: "flex-start",
    marginBottom: 4,
  },
  sectionHint: {
    fontSize: SIZES.font.xs,
    color: COLORS.textSecondary,
    alignSelf: "flex-start",
    marginBottom: 14,
  },

  // Stars
  starsRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 8,
  },
  starBtn: { padding: 4 },
  star: { fontSize: 44, color: COLORS.border },
  starActive: { color: "#FFB300" },
  starsLabel: {
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
    marginBottom: 24,
  },

  // Category ratings
  catBlock: {
    width: "100%",
    marginBottom: 16,
  },
  catLabel: {
    fontSize: SIZES.font.sm,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
    marginBottom: 8,
  },
  catDotsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  catDotBtn: {
    padding: 4,
  },
  catDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.surfaceHigh,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  catDotActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primaryLight,
  },
  catValue: {
    fontSize: SIZES.font.sm,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textSecondary,
    marginLeft: 8,
    minWidth: 16,
    textAlign: "center",
  },

  // Tags
  tagsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    width: "100%",
    marginBottom: 24,
  },
  tag: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: COLORS.surface,
  },
  tagPositive: {
    backgroundColor: COLORS.primaryGlow,
    borderColor: COLORS.primary,
  },
  tagNegative: {
    backgroundColor: COLORS.errorSurface,
    borderColor: COLORS.error + "66",
  },
  tagText: { fontSize: 13, color: COLORS.text },
  tagTextPositive: { color: COLORS.primary, fontWeight: TYPOGRAPHY.weight.semiBold },
  tagTextNegative: { color: COLORS.error, fontWeight: TYPOGRAPHY.weight.semiBold },

  // Privacy
  privacyBox: {
    width: "100%",
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.md,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 24,
  },
  privacyText: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 19 },

  // Submit
  submitBtn: {
    width: "100%",
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.lg,
    padding: 18,
    alignItems: "center",
  },
  submitBtnDisabled: { opacity: 0.4 },
  submitText: { fontSize: 17, fontWeight: TYPOGRAPHY.weight.bold, color: "#FFF" },

  // Already reviewed
  alreadyTitle: {
    fontSize: 18,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    marginBottom: 8,
  },
  alreadySub: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 20,
  },
  alreadyBtn: {
    marginTop: 28,
    paddingHorizontal: 32,
    paddingVertical: 14,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.lg,
  },
  alreadyBtnText: {
    color: "#FFF",
    fontWeight: TYPOGRAPHY.weight.bold,
    fontSize: 15,
  },
});
