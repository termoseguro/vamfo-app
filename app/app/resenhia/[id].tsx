/**
 * ResenhIA — Lounge VIP de Chat com Agente IA
 * Rota: /resenhia/[id]
 *
 * REFATOR FASE 7 (2026-04-11):
 *  • Nome da IA é DINÂMICO: sorteado em runtime baseado em
 *    users.preference (e em chosen_gender quando preference='other').
 *  • Avatar = SilhouetteAvatar (sem rosto, gera mistério).
 *  • Modal de escolha de gênero quando user.preference='other'
 *    e ainda não existe chat (1× por persona, fica persistido
 *    em ai_chats.chosen_gender).
 *  • Persona resolvida (nome + gênero) vem do retorno do
 *    chat-with-ai e fica em estado local pra reuso.
 *
 * Defense-in-depth: gating do plano + redirect pro paywall em
 * 3 momentos (load, send, mid-session).
 */

import { useEffect, useRef, useState, useCallback } from "react";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withTiming,
  withDelay,
  cancelAnimation,
} from "react-native-reanimated";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  StyleSheet,
  SafeAreaView,
  Alert,
  Modal,
  Dimensions,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { GlassView } from "expo-glass-effect";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";
import { PERSONA_VISUAL, DEFAULT_PERSONA_VISUAL } from "../../lib/personaVisuals";
import SilhouetteAvatar, {
  type SilhouetteGender,
} from "../../components/SilhouetteAvatar";
import {
  ChatBubble,
  QuickReplies,
  IceBreakersPanel,
} from "../../components/ResenhiaBubble";
import StaminaSheet from "../../components/StaminaSheet";
import { getIceBreakers, getQuickReplies } from "../../lib/aiSuggestions";

// ─── Haptics (graceful) ──────────────────────────────────────────
let Haptics: any = null;
try { Haptics = require("expo-haptics"); } catch {}
const tap = (s: "light" | "medium" | "heavy" = "light") =>
  Haptics?.impactAsync?.(s).catch(() => {});

// ─── Constants ────────────────────────────────────────────────────────────────

const { width: SCREEN_W } = Dimensions.get("window");
const MAX_W = Math.min(SCREEN_W, 480);

const PERSONA_STYLE = PERSONA_VISUAL;
const DEFAULT_STYLE = DEFAULT_PERSONA_VISUAL;

// Mapping de gender_type → silhueta. 'other' nunca chega aqui
// (é só preferência do user, não identidade da IA).
function genderToSilhouette(g: string | null): SilhouetteGender {
  if (g === "male" || g === "female" || g === "non_binary") return g;
  return null;
}

// ─── Types ────────────────────────────────────────────────────────────────────

type AiPersona = {
  user_id: string;
  slug: string;
  archetype: string;
  tagline: string;
  personality_tags: string[];
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
};

type ResolvedPersona = {
  name: string;
  gender: SilhouetteGender;
};

// ─── Typing Dots (Reanimated) ─────────────────────────────────────────────────

function TypingDot({ delay, accent }: { delay: number; accent: string }) {
  const translateY = useSharedValue(0);

  useEffect(() => {
    translateY.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(-5, { duration: 280 }),
          withTiming(0, { duration: 280 })
        ),
        -1,
        false
      )
    );
    return () => cancelAnimation(translateY);
  }, []);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  return (
    <Animated.View
      style={[styles.typingDot, { backgroundColor: accent }, animStyle]}
    />
  );
}

function TypingIndicator({ name, accent }: { name: string; accent: string }) {
  return (
    <View style={styles.typingRow}>
      <View style={[styles.typingBubble, { borderColor: accent + "33" }]}>
        <TypingDot delay={0} accent={accent} />
        <TypingDot delay={140} accent={accent} />
        <TypingDot delay={280} accent={accent} />
      </View>
      {name ? (
        <Text style={styles.typingLabel}>{name} está na vibe...</Text>
      ) : null}
    </View>
  );
}

// ─── Gender Choice Modal ──────────────────────────────────────────────────────
//
// Aparece quando user.preference='other' (Todos) e ainda não há
// chat criado. Usuário escolhe entre 3 opções (sem free text —
// pre-programado, regra do memory: feedback_ux_innovation).

function GenderChoiceModal({
  visible,
  accent,
  onPick,
  onCancel,
}: {
  visible: boolean;
  accent: string;
  onPick: (gender: "male" | "female" | "non_binary") => void;
  onCancel: () => void;
}) {
  const options: Array<{
    value: "male" | "female" | "non_binary";
    label: string;
    silhouette: SilhouetteGender;
  }> = [
    { value: "male", label: "Homem", silhouette: "male" },
    { value: "female", label: "Mulher", silhouette: "female" },
    { value: "non_binary", label: "Não-binárie", silhouette: "non_binary" },
  ];

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Com quem você quer treinar?</Text>
          <Text style={styles.modalSub}>
            Escolha o gênero da IA para esta conversa.{"\n"}
            Você pode trocar a qualquer momento começando uma nova.
          </Text>

          <View style={styles.modalOptions}>
            {options.map((opt) => (
              <TouchableOpacity
                key={opt.value}
                style={[styles.modalOption, { borderColor: accent + "44" }]}
                onPress={() => onPick(opt.value)}
                activeOpacity={0.8}
              >
                <SilhouetteAvatar
                  gender={opt.silhouette}
                  accent={accent}
                  size={64}
                />
                <Text style={styles.modalOptionLabel}>{opt.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity style={styles.modalCancel} onPress={onCancel}>
            <Text style={styles.modalCancelText}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function ResenhIAScreen() {
  const { id: personaId } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const router = useRouter();

  const [persona, setPersona] = useState<AiPersona | null>(null);
  const [resolved, setResolved] = useState<ResolvedPersona | null>(null);
  const [userPreference, setUserPreference] = useState<string | null>(null);
  const [chosenGender, setChosenGender] = useState<
    "male" | "female" | "non_binary" | null
  >(null);
  const [showGenderModal, setShowGenderModal] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [inputText, setInputText] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [remainingQuota, setRemainingQuota] = useState<{
    remaining: number;
    limit: number;
  } | null>(null);
  const [buyingStamina, setBuyingStamina] = useState(false);
  const [staminaSheetOpen, setStaminaSheetOpen] = useState(false);

  // Sugestões sorteadas por persona (frente B — ResenhIA polish)
  const [iceBreakers, setIceBreakers] = useState<string[]>([]);
  const [quickReplies, setQuickReplies] = useState<string[]>([]);

  const flatListRef = useRef<FlatList>(null);
  const visual = persona ? PERSONA_STYLE[persona.slug] ?? DEFAULT_STYLE : DEFAULT_STYLE;

  // ── Load ─────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!personaId || !user) return;
    loadData();
  }, [personaId, user]);

  async function loadData() {
    setLoading(true);

    // 1. Defense-in-depth: cota + tier gating ANTES de qualquer coisa.
    const { data: quotaData } = await supabase.rpc("check_ai_quota", {
      p_persona_id: personaId,
    });

    if (
      quotaData &&
      quotaData.success === false &&
      quotaData.error === "persona_locked"
    ) {
      const tier = quotaData.required_tier ?? "super";
      const slug = quotaData.slug ?? "";
      router.replace(
        `/paywall?reason=lock&tier=${tier}&feature=ai_persona_${slug}` as any
      );
      return;
    }

    // 2. Carrega persona (arquétipo + tagline + tags) + preferência do user
    const [{ data: personas }, { data: userRow }] = await Promise.all([
      supabase.rpc("get_ai_personas_for_feed"),
      supabase.from("users").select("preference").eq("id", user!.id).single(),
    ]);

    const found = (personas ?? []).find(
      (p: AiPersona) => p.user_id === personaId
    );
    if (found) {
      setPersona(found as AiPersona);
      // Sorteia 3 ice-breakers do bucket da persona
      setIceBreakers(getIceBreakers(found.slug, 3));
    }

    const pref = (userRow as any)?.preference ?? null;
    setUserPreference(pref);

    // 3. Carrega chat existente (se houver) — inclui resolved_name/gender
    const { data: chatData } = await supabase
      .from("ai_chats")
      .select("id, resolved_name, resolved_gender, chosen_gender")
      .eq("persona_id", personaId)
      .maybeSingle();

    if (chatData?.id) {
      setChatId(chatData.id);
      setResolved({
        name: chatData.resolved_name,
        gender: genderToSilhouette(chatData.resolved_gender),
      });
      if (chatData.chosen_gender) {
        setChosenGender(
          chatData.chosen_gender as "male" | "female" | "non_binary"
        );
      }

      const { data: msgs } = await supabase
        .from("ai_messages")
        .select("id, role, content, created_at")
        .eq("chat_id", chatData.id)
        .order("created_at", { ascending: true })
        .limit(200);
      if (msgs) setMessages(msgs as ChatMessage[]);
    } else if (pref === "other") {
      // 4. Sem chat + user "Todos" → precisa escolher gênero antes
      setShowGenderModal(true);
    }

    // 5. Quota
    if (quotaData && quotaData.success !== false) {
      const used = quotaData.used ?? 0;
      const limit = quotaData.daily_limit ?? 15;
      setRemainingQuota({ remaining: limit - used, limit });
    }

    setLoading(false);
  }

  // ── Modal handlers ────────────────────────────────────────────────────────

  const handleGenderPick = useCallback(
    (g: "male" | "female" | "non_binary") => {
      setChosenGender(g);
      setShowGenderModal(false);
    },
    []
  );

  const handleBack = useCallback(() => {
    tap("light");
    if (router.canGoBack()) router.back();
    else router.replace("/resenhia");
  }, [router]);

  const handleGenderCancel = useCallback(() => {
    setShowGenderModal(false);
    handleBack();
  }, [handleBack]);

  // ── Send ──────────────────────────────────────────────────────────────────

  const handleSend = useCallback(async (overrideText?: string) => {
    const trimmed = (overrideText ?? inputText).trim();
    if (!trimmed || sending || !personaId) return;

    // Trava: user='other' precisa ter escolhido antes
    if (userPreference === "other" && !chosenGender && !chatId) {
      setShowGenderModal(true);
      return;
    }

    const tempId = `temp-${Date.now()}`;
    const userMsg: ChatMessage = {
      id: tempId,
      role: "user",
      content: trimmed,
      created_at: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputText("");
    setSending(true);
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);

    try {
      const res = await supabase.functions.invoke("chat-with-ai", {
        body: {
          persona_id: personaId,
          message: trimmed,
          chat_id: chatId,
          // Backend só usa chosen_gender ao criar o chat. Em chats
          // existentes, o resolved_gender persistido manda — então
          // mandar sempre é seguro.
          chosen_gender: chosenGender,
        },
      });

      if (res.error) throw new Error(res.error.message ?? "Erro ao enviar");

      const data = res.data;

      if (!data?.success) {
        if (data?.error_code === "quota_exceeded") {
          // StaminaSheet bonito substitui Alert.alert (frente B)
          if (data.used != null && data.daily_limit != null) {
            setRemainingQuota({ remaining: 0, limit: data.daily_limit });
          }
          setStaminaSheetOpen(true);
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
          setSending(false);
          return;
        }

        if (data?.error_code === "persona_locked") {
          const tier = data?.required_tier ?? "super";
          const slug = data?.slug ?? "";
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
          setSending(false);
          router.replace(
            `/paywall?reason=lock&tier=${tier}&feature=ai_persona_${slug}` as any
          );
          return;
        }

        if (data?.error_code === "gender_choice_required") {
          // Edge case: backend pediu escolha de gênero — abre modal
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
          setSending(false);
          setShowGenderModal(true);
          return;
        }

        throw new Error(data?.error ?? "Erro desconhecido");
      }

      if (data.chat_id && !chatId) setChatId(data.chat_id);

      // Captura persona resolvida (vem na primeira resposta, mas
      // tá presente em todas — backend é idempotente)
      if (data.persona?.resolved_name) {
        setResolved({
          name: data.persona.resolved_name,
          gender: genderToSilhouette(data.persona.resolved_gender ?? null),
        });
      }

      setMessages((prev) => {
        const updated = prev.map((m) =>
          m.id === tempId ? { ...m, id: `user-${Date.now()}` } : m
        );
        if (data.message) {
          updated.push({
            id: data.message.id ?? `ai-${Date.now()}`,
            role: "assistant",
            content: data.message.content,
            created_at: data.message.created_at,
          });
        }
        return updated;
      });

      // Sorteia novas quick replies pra essa rodada (frente B)
      if (persona?.slug) {
        setQuickReplies(getQuickReplies(persona.slug, 3));
      }

      if (data.usage) {
        const { used, daily_limit: limit } = data.usage;
        setRemainingQuota({ remaining: limit - used, limit });
      }

      setTimeout(
        () => flatListRef.current?.scrollToEnd({ animated: true }),
        150
      );
    } catch (err: any) {
      Alert.alert("Ops", err.message ?? "Não foi possível enviar a mensagem.");
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
    } finally {
      setSending(false);
    }
  }, [
    inputText,
    sending,
    personaId,
    chatId,
    chosenGender,
    userPreference,
  ]);

  // ── Buy stamina ───────────────────────────────────────────────────────────

  const handleBuyStamina = useCallback(async () => {
    if (!personaId) return;
    setBuyingStamina(true);
    const { data, error } = await supabase.rpc("buy_ai_stamina", {
      p_persona_id: personaId,
    });
    setBuyingStamina(false);

    if (error || !data?.success) {
      const msg =
        data?.error === "not_enough_coins"
          ? "Você não tem coins suficientes (precisa de 20)."
          : "Erro ao comprar stamina.";
      Alert.alert("Ops", msg);
      return;
    }

    const used = data.used ?? 0;
    const limit = data.daily_limit ?? 15;
    setRemainingQuota({ remaining: limit - used, limit });
    tap("heavy");
    setStaminaSheetOpen(false);
  }, [personaId]);

  // Quick-send: ice-breaker ou quick reply enviam imediatamente
  // sem passar pelo input. Override do handleSend evita race.
  const quickSend = useCallback(
    (text: string) => {
      if (sending || !text.trim()) return;
      tap("light");
      handleSend(text);
    },
    [sending, handleSend]
  );

  // ── Render bubble ─────────────────────────────────────────────────────────

  const aiDisplayName = resolved?.name ?? persona?.archetype ?? "IA";

  const renderMessage = useCallback(
    ({ item, index }: { item: ChatMessage; index: number }) => {
      // Anima slide+fade somente na bubble mais recente — evita re-animar
      // ao scrollar de volta no histórico.
      const isLast = index === messages.length - 1;
      return (
        <ChatBubble
          role={item.role}
          content={item.content}
          time={formatTime(item.created_at)}
          accent={visual.accent}
          aiName={item.role === "assistant" ? aiDisplayName : undefined}
          animate={isLast}
        />
      );
    },
    [visual.accent, aiDisplayName, messages.length]
  );

  // ── Loading ───────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={visual.accent} />
          <Text style={styles.loadingText}>Entrando no lounge...</Text>
        </View>
      </SafeAreaView>
    );
  }

  const quotaExceeded =
    remainingQuota !== null && remainingQuota.remaining <= 0;
  const staminaPct = remainingQuota
    ? Math.max(0, remainingQuota.remaining / remainingQuota.limit)
    : 1;

  // Silhueta a exibir: se já temos resolved → usa o gênero resolvido.
  // Senão (chat novo, user com preference definida) → usa preference.
  // Senão (user 'other' sem escolha) → neutra.
  const headerSilhouette: SilhouetteGender =
    resolved?.gender ??
    (chosenGender ? genderToSilhouette(chosenGender) : null) ??
    (userPreference && userPreference !== "other"
      ? genderToSilhouette(userPreference)
      : null);

  return (
    <SafeAreaView style={styles.safe}>
      {/* ── Lounge atmosphere background ── */}
      <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
        <View
          style={[
            styles.bgGlow,
            { top: -60, left: MAX_W / 2 - 160, backgroundColor: visual.accent },
          ]}
        />
        <View
          style={[styles.bgGlowBottom, { backgroundColor: COLORS.primary }]}
        />
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* ── Header (Frosted Glass, unificado, avatar grande) ── */}
        <GlassView
          colorScheme="dark"
          glassEffectStyle="regular"
          style={[styles.header, { backgroundColor: "rgba(10,10,14,0.88)" }]}
        >
          <View style={styles.headerMain}>
            <TouchableOpacity
              onPress={handleBack}
              style={styles.backBtn}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="Voltar"
            >
              <Text style={styles.backIcon}>←</Text>
            </TouchableOpacity>

            {/* Silhueta com glow ring + online dot pulsante */}
            <View
              style={[
                styles.avatarGlowRing,
                {
                  borderColor: visual.accent,
                  shadowColor: visual.accent,
                },
              ]}
            >
              <SilhouetteAvatar
                gender={headerSilhouette}
                accent={visual.accent}
                size={54}
              />
              <View style={styles.onlineDotOuter}>
                <View style={styles.onlineDotInner} />
              </View>
            </View>

            {/* Name + archetype */}
            <View style={styles.headerInfo}>
              <Text style={styles.headerName} numberOfLines={1}>
                {aiDisplayName}
              </Text>
              <Text
                style={[styles.headerStatus, { color: visual.accent }]}
                numberOfLines={1}
              >
                {persona?.archetype ?? "ResenhIA"}
              </Text>
            </View>

            {/* IA pill */}
            <View
              style={[
                styles.headerIaPill,
                { borderColor: visual.accent + "55" },
              ]}
            >
              <Text style={[styles.headerIaText, { color: visual.accent }]}>
                IA
              </Text>
            </View>
          </View>
        </GlassView>

        {/* ── Disclaimer (legal/ético) ── */}
        <View style={styles.disclaimer}>
          <Text style={styles.disclaimerText}>
            🎭 Agente de IA — nenhuma pessoa real está envolvida nesta conversa
          </Text>
        </View>

        {/* ── Messages ── */}
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.messageList}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() =>
            flatListRef.current?.scrollToEnd({ animated: false })
          }
          ListEmptyComponent={
            <EmptyState
              persona={persona}
              visual={visual}
              silhouette={headerSilhouette}
              displayName={aiDisplayName}
              iceBreakers={iceBreakers}
              onPickIceBreaker={quickSend}
            />
          }
          ListFooterComponent={
            // Quick replies só após a última msg da IA (não no empty state)
            messages.length > 0 &&
            messages[messages.length - 1]?.role === "assistant" &&
            quickReplies.length > 0 &&
            !sending ? (
              <QuickReplies
                key={`qr-${messages[messages.length - 1].id}`}
                options={quickReplies}
                accent={visual.accent}
                onPick={quickSend}
              />
            ) : null
          }
        />

        {/* ── Typing indicator (sem nome — mais limpo) ── */}
        {sending && (
          <TypingIndicator name="" accent={visual.accent} />
        )}

        {/* ── Quota exceeded banner (abre StaminaSheet bonito) ── */}
        {quotaExceeded && (
          <TouchableOpacity
            style={styles.quotaBanner}
            onPress={() => setStaminaSheetOpen(true)}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Text style={styles.quotaBannerText}>
              🪫 Stamina esgotada — toque para recarregar
            </Text>
          </TouchableOpacity>
        )}

        {/* ── Input area ── */}
        <View style={styles.inputArea}>
          {/* Stamina pill compacto (substitui a barra grande) */}
          {remainingQuota !== null && !quotaExceeded && (
            <TouchableOpacity
              style={[
                styles.staminaPill,
                {
                  borderColor:
                    staminaPct > 0.3 ? visual.accent + "55" : COLORS.error + "55",
                  backgroundColor:
                    staminaPct > 0.3 ? visual.accent + "11" : COLORS.errorSurface,
                },
              ]}
              onPress={() => setStaminaSheetOpen(true)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`${remainingQuota.remaining} de ${remainingQuota.limit} mensagens restantes — tocar para recarregar`}
            >
              <Text style={styles.staminaPillIcon}>🔋</Text>
              <Text
                style={[
                  styles.staminaPillText,
                  { color: staminaPct > 0.3 ? visual.accent : COLORS.error },
                ]}
              >
                {remainingQuota.remaining}/{remainingQuota.limit}
              </Text>
            </TouchableOpacity>
          )}

          <View style={styles.inputRow}>
            <TextInput
              style={[
                styles.input,
                {
                  borderColor: quotaExceeded
                    ? COLORS.border
                    : visual.accent + "44",
                },
              ]}
              value={inputText}
              onChangeText={setInputText}
              placeholder={
                quotaExceeded
                  ? "Stamina esgotada..."
                  : "Manda a sua melhor cantada..."
              }
              placeholderTextColor={COLORS.textDisabled}
              multiline
              maxLength={2000}
              editable={!quotaExceeded && !sending}
              onSubmitEditing={Platform.OS !== "web" ? undefined : () => handleSend()}
            />
            <TouchableOpacity
              style={[
                styles.sendBtn,
                { backgroundColor: visual.accent },
                (!inputText.trim() || sending || quotaExceeded) &&
                  styles.sendBtnDisabled,
              ]}
              onPress={() => { tap("medium"); handleSend(); }}
              disabled={!inputText.trim() || sending || quotaExceeded}
              accessibilityRole="button"
              accessibilityLabel="Enviar mensagem"
            >
              {sending ? (
                <ActivityIndicator size="small" color="#FFF" />
              ) : (
                <Text style={styles.sendIcon}>↑</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* ── Gender Choice Modal ── */}
      <GenderChoiceModal
        visible={showGenderModal}
        accent={visual.accent}
        onPick={handleGenderPick}
        onCancel={handleGenderCancel}
      />

      {/* ── Stamina Sheet (substitui Alert.alert da quota) ── */}
      <StaminaSheet
        visible={staminaSheetOpen}
        used={remainingQuota?.limit ?? 15}
        dailyLimit={remainingQuota?.limit ?? 15}
        cost={20}
        accent={visual.accent}
        buying={buyingStamina}
        onBuy={handleBuyStamina}
        onClose={() => setStaminaSheetOpen(false)}
      />
    </SafeAreaView>
  );
}

// ─── Empty State ──────────────────────────────────────────────────────────────

function EmptyState({
  persona,
  visual,
  silhouette,
  displayName,
  iceBreakers,
  onPickIceBreaker,
}: {
  persona: AiPersona | null;
  visual: { bg: string; accent: string };
  silhouette: SilhouetteGender;
  displayName: string;
  iceBreakers: string[];
  onPickIceBreaker: (text: string) => void;
}) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyAvatarWrap}>
        <SilhouetteAvatar gender={silhouette} accent={visual.accent} size={120} />
        <View style={[styles.emptyAiBadge, { backgroundColor: visual.accent }]}>
          <Text style={styles.emptyAiBadgeText}>AI</Text>
        </View>
      </View>
      <Text style={styles.emptyTitle}>{displayName} está aqui!</Text>
      <Text style={styles.emptySubtitle}>
        {persona?.tagline ?? "Seu esquenta começa agora"} ✨
      </Text>
      {persona?.personality_tags && persona.personality_tags.length > 0 && (
        <View style={styles.tagsRow}>
          {persona.personality_tags.map((tag) => (
            <View
              key={tag}
              style={[styles.tag, { borderColor: visual.accent + "55" }]}
            >
              <Text style={[styles.tagText, { color: visual.accent }]}>
                {tag}
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Ice breakers clicáveis — quebra a paralisia inicial (frente B) */}
      {iceBreakers.length > 0 && (
        <IceBreakersPanel
          options={iceBreakers}
          accent={visual.accent}
          onPick={onPickIceBreaker}
        />
      )}
    </View>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return `${d.getHours().toString().padStart(2, "0")}:${d
      .getMinutes()
      .toString()
      .padStart(2, "0")}`;
  } catch {
    return "";
  }
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  flex: { flex: 1 },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: SIZES.gap.md,
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: SIZES.font.sm,
    fontStyle: "italic",
  },

  // ── Lounge background ──────────────────────────────────────────────────────
  bgGlow: {
    position: "absolute",
    width: 360,
    height: 360,
    borderRadius: 180,
    opacity: 0.12,
  },
  bgGlowBottom: {
    position: "absolute",
    bottom: 80,
    right: -80,
    width: 300,
    height: 300,
    borderRadius: 150,
    opacity: 0.10,
  },

  // ── Header ────────────────────────────────────────────────────────────────
  header: {
    alignSelf: "center",
    width: "100%",
    maxWidth: MAX_W,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingBottom: SIZES.padding.sm,
  },
  headerWordmark: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    paddingTop: SIZES.padding.xs,
    paddingBottom: 2,
  },
  wordmarkText: {
    fontSize: SIZES.font.xs,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textDisabled,
    letterSpacing: TYPOGRAPHY.letterSpacing.wider,
    textTransform: "uppercase",
  },
  wordmarkIA: {
    fontSize: SIZES.font.xs,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    letterSpacing: TYPOGRAPHY.letterSpacing.wider,
    textTransform: "uppercase",
  },
  headerMain: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SIZES.padding.md,
    paddingVertical: SIZES.padding.sm,
    gap: SIZES.gap.md,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: SIZES.radius.full,
    backgroundColor: COLORS.surfaceHigh,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  backIcon: {
    fontSize: 16,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.bold,
  },

  avatarGlowRing: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 2,
    padding: 2,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    shadowRadius: 10,
    elevation: SIZES.elevation.md,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  onlineDotOuter: {
    position: "absolute",
    bottom: -2,
    right: -2,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: COLORS.background,
    alignItems: "center",
    justifyContent: "center",
  },
  onlineDotInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#22C55E",
    shadowColor: "#22C55E",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 4,
  },

  headerInfo: { flex: 1 },
  headerName: {
    fontSize: SIZES.font.md,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    letterSpacing: TYPOGRAPHY.letterSpacing.tight,
  },
  headerStatus: {
    fontSize: SIZES.font.xs,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    letterSpacing: TYPOGRAPHY.letterSpacing.wide,
  },

  headerIaPill: {
    borderWidth: 1,
    borderRadius: SIZES.radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: COLORS.background,
  },
  headerIaText: {
    fontSize: SIZES.font.xs,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    letterSpacing: 1.5,
  },

  // ── Disclaimer ────────────────────────────────────────────────────────────
  disclaimer: {
    alignSelf: "center",
    width: "100%",
    maxWidth: MAX_W,
    backgroundColor: "rgba(194, 105, 122, 0.06)",
    borderBottomWidth: 1,
    borderBottomColor: COLORS.primaryGlow,
    paddingVertical: 6,
    paddingHorizontal: SIZES.padding.md,
    alignItems: "center",
  },
  disclaimerText: {
    fontSize: SIZES.font.xs,
    color: COLORS.textDisabled,
    textAlign: "center",
    letterSpacing: 0.2,
    fontStyle: "italic",
  },

  // ── Messages ──────────────────────────────────────────────────────────────
  messageList: {
    paddingHorizontal: SIZES.padding.md,
    paddingTop: SIZES.padding.md,
    paddingBottom: SIZES.padding.sm,
    flexGrow: 1,
    alignSelf: "center",
    width: "100%",
    maxWidth: MAX_W,
  },
  bubbleRow: {
    marginBottom: SIZES.gap.sm,
  },
  bubble: {
    maxWidth: "82%",
    borderRadius: SIZES.radius.lg,
    padding: SIZES.padding.sm + 2,
  },
  bubbleUser: {
    alignSelf: "flex-end",
    backgroundColor: COLORS.surfaceHigh,
    borderBottomRightRadius: SIZES.radius.xs,
  },
  bubbleAi: {
    alignSelf: "flex-start",
    backgroundColor: COLORS.surface,
    borderBottomLeftRadius: SIZES.radius.xs,
    borderLeftWidth: 3,
    borderTopWidth: 0,
    borderRightWidth: 0,
    borderBottomWidth: 0,
  },
  bubbleAiTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.gap.xs,
    marginBottom: 5,
  },
  bubbleAiBadge: {
    borderRadius: SIZES.radius.xs,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  bubbleAiBadgeText: {
    fontSize: 8,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    letterSpacing: 1,
  },
  bubbleAiName: {
    fontSize: SIZES.font.xs,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: 0.3,
  },
  bubbleText: {
    fontSize: SIZES.font.sm,
    color: COLORS.text,
    lineHeight: 20,
  },
  bubbleTextUser: {
    color: COLORS.text,
  },
  bubbleTime: {
    fontSize: 9,
    color: COLORS.textDisabled,
    alignSelf: "flex-end",
    marginTop: SIZES.gap.xs,
  },
  bubbleTimeUser: {
    color: COLORS.textDisabled,
  },

  // ── Typing indicator ──────────────────────────────────────────────────────
  typingRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SIZES.padding.md,
    paddingVertical: SIZES.padding.xs,
    gap: SIZES.gap.sm,
    alignSelf: "center",
    width: "100%",
    maxWidth: MAX_W,
  },
  typingBubble: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 5,
  },
  typingDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  typingLabel: {
    fontSize: SIZES.font.xs,
    color: COLORS.textDisabled,
    fontStyle: "italic",
  },

  // ── Quota exceeded ────────────────────────────────────────────────────────
  quotaBanner: {
    alignSelf: "center",
    width: "100%",
    maxWidth: MAX_W,
    backgroundColor: COLORS.errorSurface,
    borderTopWidth: 1,
    borderTopColor: COLORS.error + "33",
    paddingVertical: SIZES.padding.sm,
    paddingHorizontal: SIZES.padding.md,
    alignItems: "center",
    gap: SIZES.gap.sm,
  },
  quotaBannerText: {
    fontSize: SIZES.font.sm,
    color: COLORS.error,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    textAlign: "center",
  },
  staminaBtn: {
    borderRadius: SIZES.radius.md,
    paddingHorizontal: SIZES.padding.lg,
    paddingVertical: 10,
    minWidth: 220,
    alignItems: "center",
  },
  staminaBtnText: {
    fontSize: SIZES.font.sm,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: "#FFF",
  },

  // ── Input area ────────────────────────────────────────────────────────────
  inputArea: {
    alignSelf: "center",
    width: "100%",
    maxWidth: MAX_W,
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SIZES.padding.xs,
    paddingHorizontal: SIZES.padding.md,
    paddingBottom: Platform.OS === "ios" ? SIZES.padding.md : SIZES.padding.sm,
    gap: SIZES.gap.xs,
  },
  // Pill compacto que substitui a barra inteira (frente A — polish)
  staminaPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 8,
  },
  staminaPillIcon: { fontSize: 10 },
  staminaPillText: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    letterSpacing: 0.3,
  },

  inputRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: SIZES.gap.sm,
  },
  input: {
    flex: 1,
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1,
    paddingHorizontal: SIZES.padding.md,
    paddingVertical: 10,
    fontSize: SIZES.font.sm,
    color: COLORS.text,
    maxHeight: 100,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
  },
  sendBtnDisabled: { opacity: 0.35 },
  sendIcon: {
    fontSize: 18,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: "#FFF",
  },

  // ── Empty state ───────────────────────────────────────────────────────────
  empty: {
    flex: 1,
    alignItems: "center",
    paddingTop: 56,
    paddingHorizontal: SIZES.padding.xl,
    gap: SIZES.gap.md,
  },
  emptyAvatarWrap: {
    position: "relative",
    marginBottom: SIZES.gap.sm,
  },
  emptyAiBadge: {
    position: "absolute",
    bottom: 4,
    right: 4,
    borderRadius: SIZES.radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  emptyAiBadgeText: {
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#FFF",
  },
  emptyTitle: {
    fontSize: SIZES.font.xl,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    textAlign: "center",
  },
  emptySubtitle: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 20,
  },
  tagsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: SIZES.gap.xs,
    marginTop: SIZES.gap.xs,
  },
  tag: {
    borderWidth: 1,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  tagText: {
    fontSize: SIZES.font.xs,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  emptyCta: {
    fontSize: SIZES.font.sm,
    color: COLORS.textDisabled,
    marginTop: SIZES.gap.sm,
    fontStyle: "italic",
  },

  // ── Gender Choice Modal ───────────────────────────────────────────────────
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.85)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: SIZES.padding.lg,
  },
  modalCard: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SIZES.padding.lg,
    alignItems: "center",
    gap: SIZES.gap.md,
  },
  modalTitle: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    textAlign: "center",
  },
  modalSub: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 19,
  },
  modalOptions: {
    flexDirection: "row",
    gap: SIZES.gap.sm,
    marginTop: SIZES.gap.sm,
    flexWrap: "wrap",
    justifyContent: "center",
  },
  modalOption: {
    width: 96,
    paddingVertical: SIZES.padding.sm,
    paddingHorizontal: 4,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    backgroundColor: COLORS.surfaceHigh,
    alignItems: "center",
    gap: 8,
  },
  modalOptionLabel: {
    fontSize: SIZES.font.xs,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    textAlign: "center",
  },
  modalCancel: {
    paddingVertical: SIZES.padding.sm,
    paddingHorizontal: SIZES.padding.lg,
    marginTop: SIZES.gap.sm,
  },
  modalCancelText: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
});
