/**
 * simulator.tsx — Tutorial Test Drive
 * ─────────────────────────────────────────────────────────────
 * 3 passos interativos que ensinam como o VAMFO funciona antes
 * de liberar a Pista. Ao concluir, chama complete_tutorial()
 * e redireciona para (tabs).
 *
 * Passo A: Swipe simulado (deslize o card mock)
 * Passo B: Match + O Trato (entenda a segurança)
 * Passo C: Review + slogan + "Aceito" CTA
 */

import { useState, useRef, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  Dimensions,
  Platform,
  Animated,
  PanResponder,
  SafeAreaView,
  Alert,
  ActivityIndicator,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../lib/AuthProvider";
import { supabase } from "../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";
import PressableScale from "../components/PressableScale";

// ─── Constants ───────────────────────────────────────────────────
const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get("window");
const MAX_W = Math.min(SCREEN_W, 480);
const CARD_W = Math.min(SCREEN_W - 64, 340);
const CARD_H = Math.round(CARD_W * 1.35);
const SWIPE_THRESHOLD = 100;

const TOTAL_STEPS = 3;

// ─── Haptics ─────────────────────────────────────────────────────
let Haptics: any = null;
try { Haptics = require("expo-haptics"); } catch (_) {}
const lightImpact = () => Haptics?.impactAsync?.("light").catch(() => {});
const successNotif = () => Haptics?.notificationAsync?.("success").catch(() => {});

// ─── Main ────────────────────────────────────────────────────────
export default function SimulatorScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { refreshProfile } = useAuth();
  const [step, setStep] = useState(0);
  const [finishing, setFinishing] = useState(false);

  const next = useCallback(() => {
    lightImpact();
    setStep((s) => Math.min(s + 1, TOTAL_STEPS - 1));
  }, []);

  const finish = useCallback(async () => {
    setFinishing(true);
    const { data, error } = await supabase.rpc("complete_tutorial");
    if (error || !data?.success) {
      Alert.alert("Erro", "Não foi possível concluir o tutorial. Tente novamente.");
      setFinishing(false);
      return;
    }
    successNotif();
    await refreshProfile();
    router.replace("/(tabs)");
  }, [refreshProfile, router]);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
        {/* ── Progress bar ── */}
        <View style={styles.progressRow}>
          {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
            <View
              key={i}
              style={[
                styles.progressDot,
                i <= step && styles.progressDotActive,
              ]}
            />
          ))}
        </View>

        {/* ── Step content ── */}
        {step === 0 && <StepSwipe onDone={next} />}
        {step === 1 && <StepTrato onNext={next} />}
        {step === 2 && <StepReview onFinish={finish} finishing={finishing} />}
      </View>
    </SafeAreaView>
  );
}

// ═══════════════════════════════════════════════════════════════════
//  STEP A — Swipe simulado
// ═══════════════════════════════════════════════════════════════════

function StepSwipe({ onDone }: { onDone: () => void }) {
  const pan = useRef(new Animated.ValueXY()).current;
  const [swiped, setSwiped] = useState(false);

  const panResponder = useRef(
    PanResponder.create({
      // Web: captura o gesto antes que o browser interprete como text selection
      onStartShouldSetPanResponder: () => Platform.OS === "web",
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8,
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 8,
      onPanResponderMove: Animated.event([null, { dx: pan.x, dy: pan.y }], {
        useNativeDriver: false,
      }),
      onPanResponderRelease: (_, g) => {
        if (g.dx > SWIPE_THRESHOLD) {
          // Swiped right = VAMFO
          Animated.timing(pan, {
            toValue: { x: SCREEN_W + 100, y: g.dy },
            duration: 280,
            useNativeDriver: false,
          }).start(() => {
            setSwiped(true);
            lightImpact();
          });
        } else if (g.dx < -SWIPE_THRESHOLD) {
          // Swiped left = NOPE
          Animated.timing(pan, {
            toValue: { x: -SCREEN_W - 100, y: g.dy },
            duration: 280,
            useNativeDriver: false,
          }).start(() => {
            setSwiped(true);
            lightImpact();
          });
        } else {
          Animated.spring(pan, {
            toValue: { x: 0, y: 0 },
            useNativeDriver: false,
          }).start();
        }
      },
    })
  ).current;

  const rotate = pan.x.interpolate({
    inputRange: [-SCREEN_W, 0, SCREEN_W],
    outputRange: ["-12deg", "0deg", "12deg"],
    extrapolate: "clamp",
  });

  const stampOpacity = pan.x.interpolate({
    inputRange: [0, SWIPE_THRESHOLD],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });

  const nopeOpacity = pan.x.interpolate({
    inputRange: [-SWIPE_THRESHOLD, 0],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });

  return (
    <View style={styles.stepContainer}>
      <Text style={styles.stepTitle}>Bem-vindo(a) ao VAMFO</Text>
      <Text style={styles.stepSubtitle}>
        Na <Text style={styles.accent}>Pista</Text>, você desliza perfis.{"\n"}
        Direita = curtir, esquerda = passar.
      </Text>

      <View style={styles.cardStage}>
        {!swiped ? (
          <Animated.View
            {...panResponder.panHandlers}
            style={[
              styles.mockCard,
              {
                transform: [
                  { translateX: pan.x },
                  { translateY: pan.y },
                  { rotate },
                ],
              },
            ]}
          >
            {/* VAMFO stamp */}
            <Animated.View style={[styles.stamp, styles.stampVamfo, { opacity: stampOpacity }]}>
              <Text style={styles.stampText}>VAMFO</Text>
            </Animated.View>
            {/* NOPE stamp */}
            <Animated.View style={[styles.stamp, styles.stampNope, { opacity: nopeOpacity }]}>
              <Text style={[styles.stampText, { color: COLORS.error }]}>NOPE</Text>
            </Animated.View>

            <View style={styles.mockAvatar}>
              <Text style={styles.mockAvatarText}>?</Text>
            </View>
            <Text style={styles.mockName}>Perfil Exemplo</Text>
            <Text style={styles.mockAge}>25 anos · São Paulo</Text>
            <Text style={styles.mockHint}>
              Deslize para o lado {"\u2192"}
            </Text>
          </Animated.View>
        ) : (
          <View style={styles.swipedFeedback}>
            <Text style={styles.swipedEmoji}>
              {"\u2714\uFE0F"}
            </Text>
            <Text style={styles.swipedText}>Isso! Você pegou a ideia.</Text>
            <PressableScale style={styles.nextBtn} onPress={onDone}>
              <Text style={styles.nextBtnText}>Continuar</Text>
            </PressableScale>
          </View>
        )}
      </View>

      {!swiped && (
        <Text style={styles.stepHint}>
          Arraste o card para qualquer lado
        </Text>
      )}
    </View>
  );
}

// ═══════════════════════════════════════════════════════════════════
//  STEP B — Match + O Trato
// ═══════════════════════════════════════════════════════════════════

function StepTrato({ onNext }: { onNext: () => void }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <View style={styles.stepContainer}>
      <Text style={styles.stepTitle}>Deu Match? Hora do Trato.</Text>
      <Text style={styles.stepSubtitle}>
        No VAMFO, antes de marcar um encontro, os dois assinam{" "}
        <Text style={styles.accent}>O Trato</Text> — um compromisso de
        respeito mútuo com validade legal.
      </Text>

      {/* Mock Trato card */}
      <View style={styles.tratoMockCard}>
        <View style={styles.tratoIconRow}>
          <Text style={styles.tratoShield}>🛡️</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.tratoTitle}>O Trato</Text>
            <Text style={styles.tratoSub}>
              Compromisso de respeito e segurança
            </Text>
          </View>
        </View>

        <View style={styles.tratoDivider} />

        <View style={styles.tratoPoints}>
          <Text style={styles.tratoPoint}>
            <Text style={styles.tratoCheck}>✓</Text> Respeito mútuo e consentimento
          </Text>
          <Text style={styles.tratoPoint}>
            <Text style={styles.tratoCheck}>✓</Text> Fotos fiéis à realidade
          </Text>
          <Text style={styles.tratoPoint}>
            <Text style={styles.tratoCheck}>✓</Text> Biometria ou declaração para aceitar
          </Text>
        </View>

        {expanded && (
          <View style={styles.tratoExpanded}>
            <Text style={styles.tratoExpandedText}>
              O Trato gera um comprovante com validade legal (LGPD Art. 7).
              Se alguém desrespeitar, a outra parte tem evidência documentada.
              Isso protege você e cria um ambiente mais seguro para todos.
            </Text>
          </View>
        )}

        <PressableScale
          style={styles.tratoExpandBtn}
          onPress={() => setExpanded((e) => !e)}
        >
          <Text style={styles.tratoExpandBtnText}>
            {expanded ? "Fechar" : "Saber mais"}
          </Text>
        </PressableScale>
      </View>

      <PressableScale style={styles.nextBtn} onPress={onNext}>
        <Text style={styles.nextBtnText}>Entendi, continuar</Text>
      </PressableScale>
    </View>
  );
}

// ═══════════════════════════════════════════════════════════════════
//  STEP C — Review + slogan + "Aceito"
// ═══════════════════════════════════════════════════════════════════

function StepReview({
  onFinish,
  finishing,
}: {
  onFinish: () => void;
  finishing: boolean;
}) {
  return (
    <View style={styles.stepContainer}>
      <Text style={styles.stepTitle}>Avalie e seja avaliado(a)</Text>
      <Text style={styles.stepSubtitle}>
        Depois do encontro, ambos avaliam a experiência.{"\n"}
        Isso constrói a <Text style={styles.accent}>reputação</Text> de cada um.
      </Text>

      {/* Mock review card */}
      <View style={styles.reviewMockCard}>
        <Text style={styles.reviewMockTitle}>Como foi o encontro?</Text>

        {/* Mock stars */}
        <View style={styles.mockStarsRow}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Text
              key={n}
              style={[styles.mockStar, n <= 4 && styles.mockStarActive]}
            >
              ★
            </Text>
          ))}
        </View>

        {/* Mock category ratings */}
        <View style={styles.reviewCategories}>
          {[
            { label: "Educação", value: 5 },
            { label: "Segurança", value: 4 },
            { label: "Fidelidade Foto", value: 4 },
            { label: "Vibe", value: 5 },
          ].map((cat) => (
            <View key={cat.label} style={styles.catRow}>
              <Text style={styles.catLabel}>{cat.label}</Text>
              <View style={styles.catDots}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <View
                    key={n}
                    style={[
                      styles.catDot,
                      n <= cat.value && styles.catDotActive,
                    ]}
                  />
                ))}
              </View>
            </View>
          ))}
        </View>

        {/* Mock tags */}
        <View style={styles.mockTagsRow}>
          {["#Respeitoso", "#BomPapo", "#CheirosoDemais"].map((tag) => (
            <View key={tag} style={styles.mockTag}>
              <Text style={styles.mockTagText}>{tag}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Slogan */}
      <View style={styles.sloganBox}>
        <Text style={styles.sloganText}>
          "Encontrar com segurança.{"\n"}Avaliar com consciência.{"\n"}Evoluir junto."
        </Text>
      </View>

      {/* CTA */}
      <PressableScale
        style={[styles.acceptBtn, finishing && { opacity: 0.6 }]}
        onPress={onFinish}
        disabled={finishing}
      >
        {finishing ? (
          <ActivityIndicator color="#FFF" />
        ) : (
          <Text style={styles.acceptBtnText}>Aceito — entrar na Pista</Text>
        )}
      </PressableScale>

      <Text style={styles.legalFooter}>
        Ao prosseguir, você concorda em respeitar os princípios de
        convivência do VAMFO.
      </Text>
    </View>
  );
}

// ═══════════════════════════════════════════════════════════════════
//  Styles
// ═══════════════════════════════════════════════════════════════════

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  container: {
    flex: 1,
    alignItems: "center",
    paddingHorizontal: SIZES.padding.md,
  },

  // ── Progress ──────────────────────────────────────────────
  progressRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: SIZES.padding.lg,
    marginTop: 8,
  },
  progressDot: {
    width: 32,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
  },
  progressDotActive: {
    backgroundColor: COLORS.primary,
  },

  // ── Step container ────────────────────────────────────────
  stepContainer: {
    flex: 1,
    width: "100%",
    maxWidth: MAX_W,
    alignItems: "center",
    paddingHorizontal: SIZES.padding.sm,
  },
  stepTitle: {
    fontSize: SIZES.font.xxl,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    textAlign: "center",
    letterSpacing: TYPOGRAPHY.letterSpacing.tight,
    marginBottom: 8,
  },
  stepSubtitle: {
    fontSize: SIZES.font.md,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 22,
    marginBottom: SIZES.padding.lg,
    paddingHorizontal: 8,
  },
  accent: {
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  stepHint: {
    fontSize: SIZES.font.sm,
    color: COLORS.textDisabled,
    fontStyle: "italic",
    marginTop: SIZES.padding.md,
  },

  // ── Step A: Swipe card ────────────────────────────────────
  cardStage: {
    width: CARD_W,
    height: CARD_H,
    alignItems: "center",
    justifyContent: "center",
  },
  mockCard: {
    width: CARD_W,
    height: CARD_H,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    padding: SIZES.padding.lg,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: SIZES.elevation.lg,
    // Web: impede text selection ao arrastar e mostra cursor de drag
    ...(Platform.OS === "web" ? { userSelect: "none" as any, cursor: "grab" as any } : {}),
  },
  stamp: {
    position: "absolute",
    top: 24,
    borderWidth: 3,
    borderRadius: SIZES.radius.md,
    paddingHorizontal: 16,
    paddingVertical: 6,
    transform: [{ rotate: "-18deg" }],
  },
  stampVamfo: {
    left: 16,
    borderColor: COLORS.success,
  },
  stampNope: {
    right: 16,
    borderColor: COLORS.error,
    transform: [{ rotate: "18deg" }],
  },
  stampText: {
    fontSize: SIZES.font.xl,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.success,
    letterSpacing: 2,
  },
  mockAvatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.surfaceHigh,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SIZES.padding.md,
    borderWidth: 2,
    borderColor: COLORS.border,
  },
  mockAvatarText: {
    fontSize: 32,
    color: COLORS.textDisabled,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  mockName: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    marginBottom: 4,
  },
  mockAge: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    marginBottom: SIZES.padding.md,
  },
  mockHint: {
    fontSize: SIZES.font.sm,
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },

  // Swiped feedback
  swipedFeedback: {
    alignItems: "center",
    gap: SIZES.gap.md,
  },
  swipedEmoji: {
    fontSize: 48,
  },
  swipedText: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    textAlign: "center",
  },

  // ── Step B: Trato ─────────────────────────────────────────
  tratoMockCard: {
    width: "100%",
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1.5,
    borderColor: COLORS.primary + "55",
    padding: SIZES.padding.lg,
    marginBottom: SIZES.padding.lg,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: SIZES.elevation.md,
  },
  tratoIconRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.gap.md,
    marginBottom: SIZES.gap.md,
  },
  tratoShield: {
    fontSize: 36,
  },
  tratoTitle: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
  },
  tratoSub: {
    fontSize: SIZES.font.xs,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  tratoDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginBottom: SIZES.gap.md,
  },
  tratoPoints: {
    gap: 10,
  },
  tratoPoint: {
    fontSize: SIZES.font.sm,
    color: COLORS.text,
    lineHeight: 20,
  },
  tratoCheck: {
    color: COLORS.success,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  tratoExpanded: {
    marginTop: SIZES.gap.md,
    backgroundColor: COLORS.primaryGlow,
    borderRadius: SIZES.radius.md,
    padding: SIZES.padding.md,
  },
  tratoExpandedText: {
    fontSize: SIZES.font.xs,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  tratoExpandBtn: {
    marginTop: SIZES.gap.md,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: SIZES.radius.full,
    backgroundColor: COLORS.primaryGlow,
    borderWidth: 1,
    borderColor: COLORS.primary + "33",
  },
  tratoExpandBtnText: {
    fontSize: SIZES.font.xs,
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },

  // ── Step C: Review ────────────────────────────────────────
  reviewMockCard: {
    width: "100%",
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SIZES.padding.lg,
    marginBottom: SIZES.padding.md,
    alignItems: "center",
  },
  reviewMockTitle: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    marginBottom: SIZES.gap.md,
  },
  mockStarsRow: {
    flexDirection: "row",
    gap: 6,
    marginBottom: SIZES.padding.md,
  },
  mockStar: {
    fontSize: 28,
    color: COLORS.border,
  },
  mockStarActive: {
    color: "#FFB300",
  },
  reviewCategories: {
    width: "100%",
    gap: 10,
    marginBottom: SIZES.padding.md,
  },
  catRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  catLabel: {
    fontSize: SIZES.font.xs,
    color: COLORS.textSecondary,
    flex: 1,
  },
  catDots: {
    flexDirection: "row",
    gap: 4,
  },
  catDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.border,
  },
  catDotActive: {
    backgroundColor: COLORS.primary,
  },
  mockTagsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  mockTag: {
    backgroundColor: COLORS.primaryGlow,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: COLORS.primary + "33",
  },
  mockTagText: {
    fontSize: SIZES.font.xs,
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },

  // Slogan
  sloganBox: {
    marginBottom: SIZES.padding.lg,
    paddingHorizontal: SIZES.padding.md,
  },
  sloganText: {
    fontSize: SIZES.font.md,
    color: COLORS.textSecondary,
    textAlign: "center",
    fontStyle: "italic",
    lineHeight: 24,
  },

  // CTA
  acceptBtn: {
    width: "100%",
    maxWidth: 320,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.lg,
    paddingVertical: 18,
    alignItems: "center",
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: SIZES.elevation.md,
  },
  acceptBtnText: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#FFF",
    letterSpacing: 0.3,
  },
  legalFooter: {
    fontSize: SIZES.font.xs,
    color: COLORS.textDisabled,
    textAlign: "center",
    marginTop: SIZES.padding.md,
    paddingHorizontal: SIZES.padding.lg,
    fontStyle: "italic",
    lineHeight: 16,
  },

  // ── Shared buttons ────────────────────────────────────────
  nextBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.lg,
    paddingVertical: 16,
    paddingHorizontal: 40,
    alignItems: "center",
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: SIZES.elevation.md,
  },
  nextBtnText: {
    fontSize: SIZES.font.md,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#FFF",
  },
});
