import { useEffect, useState } from "react";
import {
  View, Text, TouchableOpacity, StyleSheet,
  SafeAreaView, ScrollView, ActivityIndicator, Alert,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS } from "../../lib/theme";

// ── Tags pré-programadas ──────────────────────────────────────
const POSITIVE_TAGS = [
  "Pontual", "Boa conversa", "Respeitoso/a", "Divertido/a",
  "Exatamente como nas fotos", "Faria de novo", "Ótima energia",
  "Educado/a", "Autêntico/a", "Me senti seguro/a", "Cheiroso/a 😄",
  "Gentleman / Lady", "Boa vibe", "Animado/a", "Parceiro/a de papo",
  "Criativo/a", "Atencioso/a", "Muito gato/gata", "Surpresa positiva",
];

const NEGATIVE_TAGS = [
  "Diferente das fotos", "Desrespeitoso/a", "Atrasou muito",
  "Má higiene", "Mau humor", "Não respeitou limites",
  "Fotos antigas/enganosas", "Sumiu no dia", "Sem química",
  "Sem assunto", "Pediu para ir embora", "Constrangedor/a",
  "Arrogante", "No telemóvel o tempo todo", "Surpresa negativa",
];

export default function Review() {
  const { matchId } = useLocalSearchParams<{ matchId: string }>();
  const { user } = useAuth();
  const router = useRouter();

  const [otherName, setOtherName]       = useState("");
  const [loading, setLoading]           = useState(true);
  const [alreadyReviewed, setAlreadyReviewed] = useState(false);
  const [submitting, setSubmitting]     = useState(false);
  const [stars, setStars]               = useState(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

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

  function toggleTag(tag: string) {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  }

  async function handleSubmit() {
    if (stars === 0) {
      Alert.alert("Avaliação", "Escolha quantas estrelas você dá para esse encontro.");
      return;
    }
    if (selectedTags.length === 0) {
      Alert.alert("Avaliação", "Selecione pelo menos uma tag.");
      return;
    }

    setSubmitting(true);
    const { data, error } = await supabase.rpc("submit_review", {
      p_match_id: matchId,
      p_stars: stars,
      p_tags: selectedTags,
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

  const activeTags = stars >= 4 ? POSITIVE_TAGS : stars > 0 ? NEGATIVE_TAGS : [];

  if (loading) {
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      </SafeAreaView>
    );
  }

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
          <Text style={{ fontSize: 18, fontWeight: "700", color: COLORS.text, marginBottom: 8 }}>
            Já avaliado!
          </Text>
          <Text style={{ fontSize: 14, color: COLORS.textSecondary, textAlign: "center", lineHeight: 20 }}>
            Você já enviou sua avaliação{otherName ? ` para ${otherName}` : ""}.{"\n"}
            Avaliações não podem ser editadas.
          </Text>
          <TouchableOpacity
            style={{ marginTop: 28, paddingHorizontal: 32, paddingVertical: 14, backgroundColor: COLORS.primary, borderRadius: 14 }}
            onPress={() => router.back()}
          >
            <Text style={{ color: "#FFF", fontWeight: "700", fontSize: 15 }}>Voltar</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      {/* Header */}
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

        {/* Estrelas */}
        <View style={styles.starsRow}>
          {[1, 2, 3, 4, 5].map((n) => (
            <TouchableOpacity
              key={n}
              onPress={() => {
                setStars(n);
                setSelectedTags([]); // reset tags when stars change
              }}
              style={styles.starBtn}
            >
              <Text style={[styles.star, n <= stars && styles.starActive]}>
                ★
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {stars > 0 && (
          <Text style={styles.starsLabel}>
            {stars === 1 ? "Muito ruim" :
             stars === 2 ? "Ruim" :
             stars === 3 ? "Ok" :
             stars === 4 ? "Bom!" : "Incrível! 🔥"}
          </Text>
        )}

        {/* Tags */}
        {stars > 0 && (
          <>
            <Text style={styles.tagsTitle}>
              {stars >= 4 ? "O que foi ótimo?" : "O que poderia melhorar?"}
            </Text>
            <Text style={styles.tagsHint}>Selecione quantas quiser</Text>
            <View style={styles.tagsGrid}>
              {activeTags.map((tag) => {
                const selected = selectedTags.includes(tag);
                return (
                  <TouchableOpacity
                    key={tag}
                    style={[styles.tag, selected && (stars >= 4 ? styles.tagPositive : styles.tagNegative)]}
                    onPress={() => toggleTag(tag)}
                    activeOpacity={0.7}
                  >
                    <Text style={[
                      styles.tagText,
                      selected && (stars >= 4 ? styles.tagTextPositive : styles.tagTextNegative),
                    ]}>
                      {tag}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}

        {/* Aviso de privacidade */}
        <View style={styles.privacyBox}>
          <Text style={styles.privacyText}>
            🔒 Sua avaliação é anônima. Apenas o resumo agregado (média + tags) aparece no perfil de {otherName}.
          </Text>
        </View>

        {/* Botão */}
        <TouchableOpacity
          style={[
            styles.submitBtn,
            (stars === 0 || selectedTags.length === 0 || submitting) && styles.submitBtnDisabled,
          ]}
          onPress={handleSubmit}
          disabled={stars === 0 || selectedTags.length === 0 || submitting}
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

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },

  headerOuter: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    alignItems: "center",
  },
  header: {
    width: "100%",
    maxWidth: 480,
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
    fontWeight: "bold",
    color: COLORS.text,
  },

  scroll: {
    padding: 24,
    alignItems: "center",
    maxWidth: 480,
    alignSelf: "center",
    width: "100%",
  },

  prompt: { fontSize: 16, color: COLORS.textSecondary, textAlign: "center" },
  promptName: {
    fontSize: 26,
    fontWeight: "bold",
    color: COLORS.text,
    textAlign: "center",
    marginBottom: 28,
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
    fontWeight: "600",
    color: COLORS.text,
    marginBottom: 28,
  },

  // Tags
  tagsTitle: {
    fontSize: 17,
    fontWeight: "bold",
    color: COLORS.text,
    alignSelf: "flex-start",
    marginBottom: 4,
  },
  tagsHint: {
    fontSize: 13,
    color: COLORS.textSecondary,
    alignSelf: "flex-start",
    marginBottom: 14,
  },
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
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: COLORS.surface,
  },
  tagPositive: { backgroundColor: COLORS.primaryLight, borderColor: COLORS.primary },
  tagNegative: { backgroundColor: "#FFEBEE", borderColor: "#EF9A9A" },
  tagText: { fontSize: 13, color: COLORS.text },
  tagTextPositive: { color: COLORS.primary, fontWeight: "600" },
  tagTextNegative: { color: "#C62828", fontWeight: "600" },

  // Privacy
  privacyBox: {
    width: "100%",
    backgroundColor: COLORS.surface,
    borderRadius: 12,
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
    borderRadius: 14,
    padding: 18,
    alignItems: "center",
  },
  submitBtnDisabled: { opacity: 0.4 },
  submitText: { fontSize: 17, fontWeight: "bold", color: "#FFF" },
});
