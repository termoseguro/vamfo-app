/**
 * review/[matchId].tsx — Aura v3 (quiz estilo Lulu)
 * ─────────────────────────────────────────────────────────────
 * A MUDANÇA DA v3: a pessoa NUNCA dá nota. Ela responde um quiz de
 * múltipla escolha e o SERVIDOR calcula as estrelas (migration 063).
 * No Lulu isso derrubava a crueldade das avaliações — a nota vinha
 * do algoritmo, não do dedo com raiva.
 *
 *  Passo 1 — Contexto (1º encontro / já saímos) → calibra o quiz
 *  Passo 2 — Quiz (perguntas vêm do servidor, SEM os pesos)
 *  Passo 3 — Hashtags (alerta exige ≥1 positiva — regra Lulu)
 *  Passo 4 — Resumo + envio
 *
 *  Princípio: tags pré-programadas only. Sem free text (LULU lesson).
 */

import { useCallback, useEffect, useState } from "react";
import {
  View, Text, TouchableOpacity, StyleSheet,
  SafeAreaView, ScrollView, ActivityIndicator, Alert,
  Dimensions, Platform,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  withDelay,
  withSequence,
} from "react-native-reanimated";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

// ─── Haptics (graceful) ──────────────────────────────────────────
let Haptics: any = null;
try { Haptics = require("expo-haptics"); } catch {}
const tap = (s: "light" | "medium" | "heavy" = "light") =>
  Haptics?.impactAsync?.(s).catch(() => {});

// ─── Hashtags pré-programadas (princípio Lulu) ───────────────────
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

// ─── Categorias ──────────────────────────────────────────────────
const CATEGORIES = [
  { key: "educacao"   as const, label: "Educação e respeito",  emoji: "🤝", color: "#3B82F6" },
  { key: "seguranca"  as const, label: "Segurança e conforto", emoji: "🛡️", color: "#22C55E" },
  { key: "fidelidade" as const, label: "Fidelidade às fotos",  emoji: "📷", color: "#F59E0B" },
  { key: "vibe"       as const, label: "Vibe e energia",       emoji: "✨", color: "#C2697A" },
];

type CatKey = typeof CATEGORIES[number]["key"];

// ─── Quiz (servidor — get_review_quiz) ───────────────────────────
type QuizQuestion = {
  id: string;
  sort: string;
  question: string;
  options: { id: string; label: string }[];
};

const CONTEXT_OPTIONS = [
  {
    value: "first_date" as const,
    icon: "sparkles" as const,
    title: "Foi o primeiro encontro",
    desc: "Vou perguntar sobre pontualidade e se a pessoa batia com as fotos.",
  },
  {
    value: "recurring" as const,
    icon: "repeat" as const,
    title: "A gente já tinha saído",
    desc: "Aí o papo é outro: como foi comparado com as outras vezes.",
  },
];

// ─── Emoji slider (nota geral) ───────────────────────────────────
const STAR_EMOJIS = ["", "😢", "😕", "😐", "🙂", "🤩"];
const STAR_LABELS = ["Toca uma estrela...", "Foi ruim mesmo", "Meio fraco", "Foi ok", "Foi bom!", "Bombou! 🔥"];
const STAR_COLORS = ["#5A5A6E", "#E05C6C", "#F5A623", "#FFD700", "#4ADE9A", "#C2697A"];

const { width: SCREEN_W } = Dimensions.get("window");
const MAX_W = Math.min(SCREEN_W, 480);

const TOTAL_STEPS = 4;
const DRAFT_KEY = (matchId: string) => `vamfo-review-draft-${matchId}`;

// ════════════════════════════════════════════════════════════════
//  MAIN
// ════════════════════════════════════════════════════════════════
export default function Review() {
  const { matchId } = useLocalSearchParams<{ matchId: string }>();
  const { user } = useAuth();
  const router = useRouter();

  // ── State ───────────────────────────────────────────────────
  const [otherName, setOtherName]           = useState("");
  const [loading, setLoading]               = useState(true);
  const [alreadyReviewed, setAlreadyReviewed] = useState(false);
  const [submitting, setSubmitting]         = useState(false);
  const [done, setDone]                     = useState(false);

  const [step, setStep] = useState(0); // 0..3

  // ── Aura v3: contexto + quiz vindo do servidor ──────────────
  const [context, setContext]   = useState<"first_date" | "recurring" | null>(null);
  const [quiz, setQuiz]         = useState<QuizQuestion[]>([]);
  const [quizLoading, setQuizLoading] = useState(false);
  const [answers, setAnswers]   = useState<Record<string, string>>({});
  const [selectedPositives, setSelectedPositives] = useState<string[]>([]);
  const [selectedAlerts, setSelectedAlerts]       = useState<string[]>([]);

  // ── Boot: carrega match + rascunho ──────────────────────────
  useEffect(() => {
    if (!matchId || !user) return;
    (async () => {
      const [matchRes, reviewRes, draftRaw] = await Promise.all([
        supabase.from("matches")
          .select(`user1_id, user2_id,
            user1:users!matches_user1_id_fkey(name),
            user2:users!matches_user2_id_fkey(name)`)
          .eq("id", matchId).single(),
        supabase.from("reviews")
          .select("id").eq("reviewer_id", user.id).eq("match_id", matchId)
          .maybeSingle(),
        AsyncStorage.getItem(DRAFT_KEY(matchId)).catch(() => null),
      ]);

      if (matchRes.data) {
        const isU1 = matchRes.data.user1_id === user.id;
        const other = isU1
          ? (Array.isArray(matchRes.data.user2) ? matchRes.data.user2[0] : matchRes.data.user2)
          : (Array.isArray(matchRes.data.user1) ? matchRes.data.user1[0] : matchRes.data.user1);
        setOtherName(other?.name ?? "");
      }
      if (reviewRes.data) setAlreadyReviewed(true);

      // Restaura rascunho
      if (draftRaw) {
        try {
          const d = JSON.parse(draftRaw);
          if (d.context) setContext(d.context);
          if (d.answers) setAnswers(d.answers);
          if (d.selectedPositives) setSelectedPositives(d.selectedPositives);
          if (d.selectedAlerts) setSelectedAlerts(d.selectedAlerts);
        } catch {}
      }
      setLoading(false);
    })();
  }, [matchId, user]);

  // ── Carrega o quiz quando o contexto é escolhido ────────────
  useEffect(() => {
    if (!context) return;
    setQuizLoading(true);
    supabase.rpc("get_review_quiz", { p_context: context }).then(
      ({ data }) => {
        setQuiz(Array.isArray(data) ? (data as QuizQuestion[]) : []);
        setQuizLoading(false);
      },
      () => setQuizLoading(false)
    );
  }, [context]);

  // ── Auto-save rascunho ──────────────────────────────────────
  useEffect(() => {
    if (loading || alreadyReviewed || done || !matchId) return;
    AsyncStorage.setItem(
      DRAFT_KEY(matchId),
      JSON.stringify({ context, answers, selectedPositives, selectedAlerts })
    ).catch(() => {});
  }, [context, answers, selectedPositives, selectedAlerts, loading, alreadyReviewed, done, matchId]);

  // ── Step gating ─────────────────────────────────────────────
  const quizComplete = quiz.length > 0 && quiz.every((q) => !!answers[q.id]);

  // Regra Lulu: crítica só acompanhada de reconhecimento
  const needsPositive = selectedAlerts.length > 0 && selectedPositives.length === 0;

  const canAdvance = useCallback(() => {
    if (step === 0) return context !== null;
    if (step === 1) return quizComplete;
    if (step === 2) return !needsPositive;
    return true;
  }, [step, context, quizComplete, needsPositive]);

  // ── Actions ─────────────────────────────────────────────────
  const goNext = () => {
    if (!canAdvance()) return;
    tap("light");
    if (step < TOTAL_STEPS - 1) setStep((s) => s + 1);
  };
  const goBack = () => {
    tap("light");
    if (step > 0) setStep((s) => s - 1);
  };

  async function handleSubmit() {
    if (submitting) return;
    setSubmitting(true);
    tap("medium");

    // v3: mandamos as RESPOSTAS. As estrelas são calculadas no servidor.
    const { data, error } = await supabase.rpc("submit_review_quiz", {
      p_match_id:  matchId,
      p_context:   context ?? "first_date",
      p_answers:   answers,
      p_positives: selectedPositives,
      p_alerts:    selectedAlerts,
    });

    setSubmitting(false);

    if (data?.success) {
      tap("heavy");
      // Limpa rascunho
      AsyncStorage.removeItem(DRAFT_KEY(matchId)).catch(() => {});
      setDone(true);
    } else if (data?.error === "already_reviewed" || error?.code === "23505") {
      setAlreadyReviewed(true);
    } else if (data?.error === "no_trato") {
      Alert.alert("Erro", "Você precisa ter fechado O Trato antes de avaliar.");
    } else if (data?.error === "positive_tag_required") {
      Alert.alert(
        "Falta um ponto positivo",
        "Quando você marca um alerta, escolha também algo que funcionou. Avaliação justa tem os dois lados."
      );
      setStep(2);
    } else if (data?.error === "incomplete_quiz") {
      Alert.alert("Quase lá", "Responde todas as perguntas antes de enviar.");
      setStep(1);
    } else {
      Alert.alert("Erro", "Não foi possível enviar a avaliação.");
    }
  }

  // ── Render ──────────────────────────────────────────────────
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
        <Header onBack={() => router.back()} step={step} totalSteps={TOTAL_STEPS} hideProgress />
        <View style={styles.center}>
          <Text style={{ fontSize: 56, marginBottom: 16 }}>✅</Text>
          <Text style={styles.alreadyTitle}>Já avaliado!</Text>
          <Text style={styles.alreadySub}>
            Você já enviou sua avaliação{otherName ? ` para ${otherName}` : ""}.{"\n"}
            Avaliações não podem ser editadas.
          </Text>
          <TouchableOpacity style={styles.primaryBtn} onPress={() => router.back()}>
            <Text style={styles.primaryBtnText}>Voltar</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (done) {
    return <DoneScreen otherName={otherName} onClose={() => router.back()} />;
  }

  return (
    <SafeAreaView style={styles.root}>
      <Header onBack={step > 0 ? goBack : () => router.back()} step={step} totalSteps={TOTAL_STEPS} />

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {step === 0 && (
          <StepContext
            otherName={otherName}
            context={context}
            onPick={(c) => { tap("light"); setContext(c); }}
          />
        )}
        {step === 1 && (
          <StepQuiz
            quiz={quiz}
            loading={quizLoading}
            answers={answers}
            onAnswer={(qid, oid) => {
              tap("light");
              setAnswers((p) => ({ ...p, [qid]: oid }));
            }}
          />
        )}
        {step === 2 && (
          <StepHashtags
            selectedPositives={selectedPositives}
            selectedAlerts={selectedAlerts}
            showAlerts
            needsPositive={needsPositive}
            togglePositive={(t) => {
              tap("light");
              setSelectedPositives((p) => p.includes(t) ? p.filter((x) => x !== t) : [...p, t]);
            }}
            toggleAlert={(t) => {
              tap("light");
              setSelectedAlerts((p) => p.includes(t) ? p.filter((x) => x !== t) : [...p, t]);
            }}
          />
        )}
        {step === 3 && (
          <StepReview
            quiz={quiz}
            answers={answers}
            selectedPositives={selectedPositives}
            selectedAlerts={selectedAlerts}
            otherName={otherName}
          />
        )}
      </ScrollView>

      {/* Footer com CTA */}
      <View style={styles.footer}>
        {step < TOTAL_STEPS - 1 ? (
          <TouchableOpacity
            style={[styles.primaryBtn, !canAdvance() && styles.primaryBtnDim]}
            onPress={goNext}
            disabled={!canAdvance()}
            activeOpacity={0.85}
          >
            <Text style={styles.primaryBtnText}>Próximo</Text>
            <Ionicons name="arrow-forward" size={16} color="#FFF" />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[styles.primaryBtn, submitting && styles.primaryBtnDim]}
            onPress={handleSubmit}
            disabled={submitting}
            activeOpacity={0.85}
          >
            {submitting ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={18} color="#FFF" />
                <Text style={styles.primaryBtnText}>Enviar avaliação</Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </View>
    </SafeAreaView>
  );
}

// ════════════════════════════════════════════════════════════════
//  HEADER + PROGRESS
// ════════════════════════════════════════════════════════════════
function Header({
  onBack, step, totalSteps, hideProgress,
}: { onBack: () => void; step: number; totalSteps: number; hideProgress?: boolean }) {
  return (
    <View style={styles.headerOuter}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Avaliar encontro</Text>
        <View style={{ width: 36 }} />
      </View>
      {!hideProgress && (
        <View style={styles.progressRow}>
          {Array.from({ length: totalSteps }).map((_, i) => (
            <View
              key={i}
              style={[
                styles.progressDot,
                i === step && styles.progressDotActive,
                i < step && styles.progressDotDone,
              ]}
            />
          ))}
        </View>
      )}
    </View>
  );
}

// ════════════════════════════════════════════════════════════════
//  STEP 1 — CONTEXTO (calibra o quiz, como no Lulu)
// ════════════════════════════════════════════════════════════════
function StepContext({
  otherName, context, onPick,
}: {
  otherName: string;
  context: "first_date" | "recurring" | null;
  onPick: (c: "first_date" | "recurring") => void;
}) {
  return (
    <View style={styles.step}>
      <Text style={styles.stepEyebrow}>PASSO 1 DE 4</Text>
      <Text style={styles.stepTitle}>
        Rolou o encontro com{"\n"}{otherName || "essa pessoa"}
      </Text>
      <Text style={styles.stepSub}>
        Antes de tudo: era a primeira vez? As perguntas mudam.
      </Text>

      {CONTEXT_OPTIONS.map((opt) => {
        const active = context === opt.value;
        return (
          <TouchableOpacity
            key={opt.value}
            style={[styles.ctxCard, active && styles.ctxCardActive]}
            onPress={() => onPick(opt.value)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={opt.title}
          >
            <View style={[styles.ctxIcon, active && styles.ctxIconActive]}>
              <Ionicons
                name={opt.icon}
                size={18}
                color={active ? "#FFF" : COLORS.textSecondary}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.ctxTitle, active && { color: COLORS.primaryLight }]}>
                {opt.title}
              </Text>
              <Text style={styles.ctxDesc}>{opt.desc}</Text>
            </View>
            {active && (
              <Ionicons name="checkmark-circle" size={20} color={COLORS.primary} />
            )}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// ════════════════════════════════════════════════════════════════
//  STEP 2 — QUIZ (a nota sai daqui, calculada no servidor)
// ════════════════════════════════════════════════════════════════
function StepQuiz({
  quiz, loading, answers, onAnswer,
}: {
  quiz: QuizQuestion[];
  loading: boolean;
  answers: Record<string, string>;
  onAnswer: (questionId: string, optionId: string) => void;
}) {
  if (loading) {
    return (
      <View style={[styles.step, { alignItems: "center", paddingTop: 60 }]}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <View style={styles.step}>
      <Text style={styles.stepEyebrow}>PASSO 2 DE 4</Text>
      <Text style={styles.stepTitle}>Me conta como foi</Text>
      <Text style={styles.stepSub}>
        Você não dá nota — responde e a gente calcula. Ninguém sabe quanto
        cada resposta vale, então dá pra ser honesto sem medo.
      </Text>

      {quiz.map((q, qi) => (
        <View key={q.id} style={styles.quizBlock}>
          <Text style={styles.quizQuestion}>
            {qi + 1}. {q.question}
          </Text>
          {q.options.map((opt) => {
            const active = answers[q.id] === opt.id;
            return (
              <TouchableOpacity
                key={opt.id}
                style={[styles.quizOption, active && styles.quizOptionActive]}
                onPress={() => onAnswer(q.id, opt.id)}
                activeOpacity={0.78}
                accessibilityRole="button"
                accessibilityLabel={opt.label}
              >
                <View style={[styles.quizRadio, active && styles.quizRadioActive]}>
                  {active && <View style={styles.quizRadioDot} />}
                </View>
                <Text style={[styles.quizOptionText, active && styles.quizOptionTextActive]}>
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ))}
    </View>
  );
}

// ════════════════════════════════════════════════════════════════
//  STEP 3 — HASHTAGS
// ════════════════════════════════════════════════════════════════
function StepHashtags({
  selectedPositives, selectedAlerts, showAlerts, needsPositive, togglePositive, toggleAlert,
}: {
  selectedPositives: string[];
  selectedAlerts: string[];
  showAlerts: boolean;
  needsPositive: boolean;
  togglePositive: (t: string) => void;
  toggleAlert: (t: string) => void;
}) {
  return (
    <View style={styles.step}>
      <Text style={styles.stepEyebrow}>PASSO 3 DE 4</Text>
      <Text style={styles.stepTitle}>O que rolou de bom?</Text>
      <Text style={styles.stepSub}>Opcional. Sem free text — só tags da galera.</Text>

      {/* Regra Lulu: crítica só acompanhada de reconhecimento */}
      {needsPositive && (
        <View style={styles.needsPositiveBox}>
          <Ionicons name="information-circle" size={16} color={COLORS.warning} />
          <Text style={styles.needsPositiveText}>
            Você marcou um alerta. Escolhe também pelo menos uma coisa que
            funcionou — avaliação justa mostra os dois lados.
          </Text>
        </View>
      )}

      <View style={styles.tagsGrid}>
        {HASHTAGS_POSITIVES.map((tag) => {
          const sel = selectedPositives.includes(tag);
          return (
            <TouchableOpacity
              key={tag}
              style={[styles.tag, sel && styles.tagPositive]}
              onPress={() => togglePositive(tag)}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={[styles.tagText, sel && styles.tagTextPositive]}>{tag}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {showAlerts && (
        <>
          <Text style={[styles.alertTitle, { marginTop: 28 }]}>Algo te incomodou?</Text>
          <Text style={styles.stepSub}>Sua resposta é anônima e passa por moderação.</Text>
          <View style={styles.tagsGrid}>
            {HASHTAGS_ALERTS.map((tag) => {
              const sel = selectedAlerts.includes(tag);
              return (
                <TouchableOpacity
                  key={tag}
                  style={[styles.tag, sel && styles.tagNegative]}
                  onPress={() => toggleAlert(tag)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <Text style={[styles.tagText, sel && styles.tagTextNegative]}>{tag}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </>
      )}
    </View>
  );
}

// ════════════════════════════════════════════════════════════════
//  STEP 4 — REVIEW (resumo antes de enviar)
// ════════════════════════════════════════════════════════════════
function StepReview({
  quiz, answers, selectedPositives, selectedAlerts, otherName,
}: {
  quiz: QuizQuestion[];
  answers: Record<string, string>;
  selectedPositives: string[];
  selectedAlerts: string[];
  otherName: string;
}) {
  return (
    <View style={styles.step}>
      <Text style={styles.stepEyebrow}>PASSO 4 DE 4</Text>
      <Text style={styles.stepTitle}>Confere antes de enviar</Text>
      <Text style={styles.stepSub}>
        Você está avaliando seu encontro com {otherName || "essa pessoa"}.
      </Text>

      <View style={styles.summaryCard}>
        {quiz.map((q) => {
          const chosen = q.options.find((o) => o.id === answers[q.id]);
          return (
            <View key={q.id} style={styles.summaryQaRow}>
              <Text style={styles.summaryQuestion}>{q.question}</Text>
              <Text style={styles.summaryAnswer}>{chosen?.label ?? "—"}</Text>
            </View>
          );
        })}

        {selectedPositives.length > 0 && (
          <>
            <View style={styles.summaryDivider} />
            <Text style={styles.summarySubtitle}>Pontos positivos</Text>
            <View style={styles.summaryTagsRow}>
              {selectedPositives.map((t) => (
                <View key={t} style={[styles.summaryTag, styles.summaryTagPos]}>
                  <Text style={styles.summaryTagText}>{t}</Text>
                </View>
              ))}
            </View>
          </>
        )}

        {selectedAlerts.length > 0 && (
          <>
            <View style={styles.summaryDivider} />
            <Text style={styles.summarySubtitle}>Pontos de atenção</Text>
            <View style={styles.summaryTagsRow}>
              {selectedAlerts.map((t) => (
                <View key={t} style={[styles.summaryTag, styles.summaryTagAlert]}>
                  <Text style={[styles.summaryTagText, { color: COLORS.error }]}>{t}</Text>
                </View>
              ))}
            </View>
          </>
        )}
      </View>

      <View style={styles.algoBox}>
        <Ionicons name="calculator-outline" size={15} color={COLORS.primaryLight} />
        <Text style={styles.algoText}>
          A nota é calculada pelo VAMFO a partir das suas respostas — você
          nunca dá estrelas na mão. Segurança pesa mais que o resto.
        </Text>
      </View>

      <View style={styles.privacyBox}>
        <Ionicons name="lock-closed" size={14} color={COLORS.textSecondary} />
        <Text style={styles.privacyText}>
          Sua avaliação é anônima. Apenas o resumo agregado (médias + hashtags com 3+ concordando)
          aparece no perfil. Notas baixas ou tags de alerta passam por moderação antes de serem
          publicadas.
        </Text>
      </View>

      <View style={styles.rewardBox}>
        <Text style={styles.rewardEmoji}>✨</Text>
        <Text style={styles.rewardText}>
          Você vai ganhar <Text style={styles.rewardHighlight}>+10 Aura</Text> por
          contribuir com a comunidade.
        </Text>
      </View>
    </View>
  );
}

// ════════════════════════════════════════════════════════════════
//  DONE SCREEN (com animação)
// ════════════════════════════════════════════════════════════════
function DoneScreen({ otherName, onClose }: { otherName: string; onClose: () => void }) {
  const checkScale = useSharedValue(0);
  const titleOp = useSharedValue(0);
  const rewardOp = useSharedValue(0);
  const ringRot = useSharedValue(0);

  useEffect(() => {
    checkScale.value = withSpring(1, { damping: 8, stiffness: 120 });
    titleOp.value = withDelay(300, withTiming(1, { duration: 400 }));
    rewardOp.value = withDelay(600, withSequence(
      withTiming(1, { duration: 400 }),
      withTiming(1, { duration: 100 }),
    ));
    ringRot.value = withTiming(360, { duration: 1200 });
  }, []); // eslint-disable-line

  const checkStyle = useAnimatedStyle(() => ({
    transform: [{ scale: checkScale.value }],
  }));
  const titleStyle = useAnimatedStyle(() => ({
    opacity: titleOp.value,
    transform: [{ translateY: (1 - titleOp.value) * 8 }],
  }));
  const rewardStyle = useAnimatedStyle(() => ({
    opacity: rewardOp.value,
    transform: [{ translateY: (1 - rewardOp.value) * 12 }, { scale: 0.95 + rewardOp.value * 0.05 }],
  }));
  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${ringRot.value}deg` }],
  }));

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.center}>
        {/* Check animado */}
        <View style={{ width: 140, height: 140, alignItems: "center", justifyContent: "center" }}>
          <Animated.View style={[styles.doneRing, ringStyle]} />
          <Animated.View style={[styles.doneCheck, checkStyle]}>
            <Ionicons name="checkmark" size={64} color="#FFF" />
          </Animated.View>
        </View>

        <Animated.View style={titleStyle}>
          <Text style={styles.doneTitle}>Valeu!</Text>
          <Text style={styles.doneSub}>
            Sua avaliação{otherName ? ` de ${otherName}` : ""} foi enviada.{"\n"}
            Isso ajuda a comunidade a ser mais segura.
          </Text>
        </Animated.View>

        <Animated.View style={[styles.doneReward, rewardStyle]}>
          <Text style={{ fontSize: 24 }}>✨</Text>
          <Text style={styles.doneRewardText}>+10 Aura</Text>
        </Animated.View>

        <TouchableOpacity style={[styles.primaryBtn, { marginTop: 28 }]} onPress={onClose}>
          <Text style={styles.primaryBtnText}>Voltar</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

// ════════════════════════════════════════════════════════════════
//  STYLES
// ════════════════════════════════════════════════════════════════
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },

  // ── Header ──────────────────────────────────────────────────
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
  headerTitle: {
    flex: 1,
    textAlign: "center",
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },

  progressRow: {
    width: "100%",
    maxWidth: MAX_W,
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  progressDot: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
  },
  progressDotActive: {
    backgroundColor: COLORS.primary,
  },
  progressDotDone: {
    backgroundColor: COLORS.success,
  },

  // ── Scroll content ─────────────────────────────────────────
  scroll: {
    paddingHorizontal: 24,
    paddingTop: 32,
    paddingBottom: 32,
    maxWidth: MAX_W,
    alignSelf: "center",
    width: "100%",
  },

  // ── Step generic ───────────────────────────────────────────
  step: {
    gap: 0,
  },
  stepEyebrow: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.primary,
    letterSpacing: 1.4,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  stepTitle: {
    fontSize: 28,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    letterSpacing: -0.6,
    lineHeight: 34,
    marginBottom: 8,
  },
  stepSub: {
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 20,
    marginBottom: 24,
  },

  // ── Step 1: Emoji ──────────────────────────────────────────
  emojiRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    marginVertical: 16,
  },
  emojiBtn: {
    flex: 1,
    aspectRatio: 1,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  emoji: {
    fontSize: 30,
    opacity: 0.7,
  },
  emojiActive: {
    fontSize: 38,
    opacity: 1,
  },
  emojiLabelBox: {
    minHeight: 32,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  emojiLabel: {
    fontSize: 18,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: -0.3,
  },

  // ── Step 2: Categories ─────────────────────────────────────
  catBlock: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
  },
  catHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 10,
  },
  catEmoji: { fontSize: 22 },
  catLabel: {
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
  },
  catValueText: {
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weight.bold,
    marginTop: 1,
  },
  pillsRow: {
    flexDirection: "row",
    gap: 6,
  },
  ratingPill: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    alignItems: "center",
    justifyContent: "center",
  },
  ratingPillText: {
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textSecondary,
  },

  // ── Step 3: Hashtags ───────────────────────────────────────
  tagsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 8,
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

  alertTitle: {
    fontSize: 18,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    marginBottom: 4,
  },
  noAlertsBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.successSurface,
    borderWidth: 1,
    borderColor: COLORS.success + "33",
    borderRadius: 12,
    padding: 14,
    marginTop: 28,
  },
  noAlertsText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.success,
    fontWeight: TYPOGRAPHY.weight.medium,
    lineHeight: 18,
  },

  // ── Step 4: Resumo ──────────────────────────────────────────
  summaryCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 6,
  },
  summaryLabel: {
    fontSize: 13,
    color: COLORS.textSecondary,
    flex: 1,
  },
  summaryValue: {
    fontSize: 14,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  summaryDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.border,
    marginVertical: 8,
  },
  summarySubtitle: {
    fontSize: 11,
    color: COLORS.textDisabled,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    fontWeight: TYPOGRAPHY.weight.bold,
    marginBottom: 8,
    marginTop: 2,
  },
  summaryTagsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 4 },
  summaryTag: {
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
  },
  summaryTagPos: { backgroundColor: COLORS.primaryGlow, borderColor: COLORS.primary + "44" },
  summaryTagAlert: { backgroundColor: COLORS.errorSurface, borderColor: COLORS.error + "44" },
  summaryTagText: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.primary,
  },

  // ── Contexto (passo 1) ────────────────────────────────────
  ctxCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.lg,
    padding: 14,
    marginBottom: 10,
  },
  ctxCardActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primarySurface,
  },
  ctxIcon: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: COLORS.surfaceHigh,
    alignItems: "center", justifyContent: "center",
  },
  ctxIconActive: { backgroundColor: COLORS.primary },
  ctxTitle: {
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },
  ctxDesc: {
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
    marginTop: 2,
  },

  // ── Quiz (passo 2) ────────────────────────────────────────
  quizBlock: { marginBottom: 22 },
  quizQuestion: {
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    marginBottom: 10,
    lineHeight: 21,
  },
  quizOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: SIZES.radius.md,
    paddingHorizontal: 13,
    paddingVertical: 11,
    marginBottom: 7,
  },
  quizOptionActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primarySurface,
  },
  quizRadio: {
    width: 19, height: 19, borderRadius: 10,
    borderWidth: 1.5, borderColor: COLORS.border,
    alignItems: "center", justifyContent: "center",
  },
  quizRadioActive: { borderColor: COLORS.primary },
  quizRadioDot: {
    width: 9, height: 9, borderRadius: 5,
    backgroundColor: COLORS.primary,
  },
  quizOptionText: {
    flex: 1,
    fontSize: 14,
    color: COLORS.textSecondary,
  },
  quizOptionTextActive: {
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },

  // ── Aviso da regra Lulu (passo 3) ─────────────────────────
  needsPositiveBox: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: COLORS.warningSurface,
    borderWidth: 1,
    borderColor: COLORS.warning + "55",
    borderRadius: SIZES.radius.md,
    padding: 12,
    marginBottom: 14,
  },
  needsPositiveText: {
    flex: 1,
    fontSize: 12,
    color: COLORS.warning,
    lineHeight: 17,
  },

  // ── Resumo (passo 4) ──────────────────────────────────────
  summaryQaRow: { marginBottom: 12 },
  summaryQuestion: {
    fontSize: 11.5,
    color: COLORS.textDisabled,
    marginBottom: 3,
  },
  summaryAnswer: {
    fontSize: 14,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  algoBox: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: COLORS.primarySurface,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.primaryGlow,
    marginBottom: 10,
  },
  algoText: {
    flex: 1,
    fontSize: 11.5,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },

  privacyBox: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: COLORS.background,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 12,
  },
  privacyText: {
    flex: 1,
    fontSize: 11,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },
  rewardBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.primaryGlow,
    borderWidth: 1,
    borderColor: COLORS.primary + "44",
    borderRadius: 12,
    padding: 14,
  },
  rewardEmoji: { fontSize: 22 },
  rewardText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.text,
    lineHeight: 19,
  },
  rewardHighlight: {
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.extraBold,
  },

  // ── Footer (CTA fixo) ───────────────────────────────────────
  footer: {
    paddingHorizontal: 24,
    paddingVertical: 16,
    paddingBottom: Platform.OS === "ios" ? 24 : 16,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: "center",
  },

  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 16,
    paddingHorizontal: 32,
    width: "100%",
    maxWidth: MAX_W - 48,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 6,
  },
  primaryBtnDim: { opacity: 0.4 },
  primaryBtnText: {
    color: "#FFF",
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: 0.2,
  },

  // ── Already reviewed / Done ──────────────────────────────────
  alreadyTitle: {
    fontSize: 22,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    marginBottom: 12,
    letterSpacing: -0.4,
  },
  alreadySub: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 21,
    marginBottom: 28,
  },

  // ── Done screen ──────────────────────────────────────────────
  doneRing: {
    position: "absolute",
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 3,
    borderColor: COLORS.success + "55",
    borderTopColor: COLORS.success,
    borderRightColor: COLORS.success,
  },
  doneCheck: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: COLORS.success,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.success,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.5,
    shadowRadius: 18,
    elevation: 10,
  },
  doneTitle: {
    fontSize: 36,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    textAlign: "center",
    letterSpacing: -0.8,
    marginTop: 28,
  },
  doneSub: {
    fontSize: 15,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 22,
    marginTop: 8,
    paddingHorizontal: 16,
  },
  doneReward: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.primaryGlow,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 20,
    paddingVertical: 12,
    marginTop: 24,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 12,
  },
  doneRewardText: {
    color: COLORS.primaryLight,
    fontSize: 20,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    letterSpacing: -0.3,
  },
});
