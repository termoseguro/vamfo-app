/**
 * AI Chat Screen — Conversa com Agente de IA
 *
 * Rota: /ai-chat/[personaId]
 * Chamada pelo AIDrawer (bottom sheet "TREINAR LABIA").
 *
 * - Carrega persona info + mensagens existentes
 * - Envia msgs via Edge Function chat-with-ai
 * - Mostra quota (usado/limite), opção "comprar stamina"
 * - Indicador de digitação enquanto IA responde
 * - Visual claramente diferenciado de chat real
 */

import { useEffect, useRef, useState, useCallback } from "react";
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
  Image,
  Dimensions,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS } from "../../lib/theme";

const { width: SCREEN_W } = Dimensions.get("window");
const MAX_W = Math.min(SCREEN_W, 480);

// Persona visual fallbacks
const PERSONA_STYLE: Record<string, { emoji: string; bg: string; accent: string }> = {
  "00000000-0000-0000-0000-000000000a01": { emoji: "\u{1F339}", bg: "#3D1A2A", accent: "#C2697A" },
  "00000000-0000-0000-0000-000000000a02": { emoji: "\u{1F49C}", bg: "#1A1A3D", accent: "#7C3AED" },
  "00000000-0000-0000-0000-000000000a03": { emoji: "\u{1F525}", bg: "#3D2A1A", accent: "#F59E0B" },
};
const DEFAULT_STYLE = { emoji: "\u2728", bg: "#1A1A20", accent: "#7C3AED" };

type AiPersona = {
  user_id: string;
  name: string;
  display_name: string;
  tagline: string;
  personality_tags: string[];
  avatar_url: string | null;
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
};

export default function AIChatScreen() {
  const { personaId } = useLocalSearchParams<{ personaId: string }>();
  const { user } = useAuth();
  const router = useRouter();

  const [persona, setPersona] = useState<AiPersona | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [quota, setQuota] = useState<{ used: number; limit: number } | null>(null);
  const [buyingStamina, setBuyingStamina] = useState(false);

  const flatListRef = useRef<FlatList>(null);
  const visual = PERSONA_STYLE[personaId ?? ""] ?? DEFAULT_STYLE;

  // ── Load persona + existing chat ────────────────────────
  useEffect(() => {
    if (!personaId || !user) return;
    loadData();
  }, [personaId, user]);

  async function loadData() {
    setLoading(true);

    // 1. Load persona info
    const { data: personas } = await supabase.rpc("get_ai_personas_for_feed");
    const found = (personas ?? []).find((p: AiPersona) => p.user_id === personaId);
    if (found) setPersona(found);

    // 2. Find existing chat
    const { data: chatData } = await supabase
      .from("ai_chats")
      .select("id")
      .eq("persona_id", personaId)
      .maybeSingle();

    if (chatData?.id) {
      setChatId(chatData.id);

      // 3. Load existing messages
      const { data: msgs } = await supabase
        .from("ai_messages")
        .select("id, role, content, created_at")
        .eq("chat_id", chatData.id)
        .order("created_at", { ascending: true });

      if (msgs) setMessages(msgs as ChatMessage[]);
    }

    // 4. Load quota
    const { data: quotaData } = await supabase.rpc("check_ai_quota", {
      p_persona_id: personaId,
    });
    if (quotaData) {
      setQuota({ used: quotaData.used ?? 0, limit: quotaData.daily_limit ?? 15 });
    }

    setLoading(false);
  }

  // ── Send message ────────────────────────────────────────
  const handleSend = useCallback(async () => {
    const trimmed = text.trim();
    if (!trimmed || sending || !personaId) return;

    const tempId = `temp-${Date.now()}`;
    const userMsg: ChatMessage = {
      id: tempId,
      role: "user",
      content: trimmed,
      created_at: new Date().toISOString(),
    };

    // Optimistic update
    setMessages((prev) => [...prev, userMsg]);
    setText("");
    setSending(true);

    // Scroll to bottom
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);

    try {
      const session = (await supabase.auth.getSession()).data.session;
      if (!session) {
        Alert.alert("Erro", "Sessao expirada. Faca login novamente.");
        setSending(false);
        return;
      }

      const res = await supabase.functions.invoke("chat-with-ai", {
        body: {
          persona_id: personaId,
          message: trimmed,
          chat_id: chatId,
        },
      });

      if (res.error) {
        throw new Error(res.error.message ?? "Erro ao enviar mensagem");
      }

      const data = res.data;

      if (!data?.success) {
        const errCode = data?.error_code;
        if (errCode === "quota_exceeded") {
          Alert.alert(
            "Limite atingido",
            `Voce usou ${data?.used ?? "?"}/${data?.daily_limit ?? "?"} mensagens hoje.\nUse Vamfo Coins para desbloquear mais!`,
            [
              { text: "Cancelar", style: "cancel" },
              { text: "Comprar Stamina (20 coins)", onPress: handleBuyStamina },
            ]
          );
          // Remove optimistic message
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
          setSending(false);
          return;
        }
        throw new Error(data?.error ?? "Erro desconhecido");
      }

      // Update chat ID if first message
      if (data.chat_id && !chatId) {
        setChatId(data.chat_id);
      }

      // Replace temp user message ID with real one and add AI response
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

      // Update quota
      if (data.usage) {
        setQuota({ used: data.usage.used, limit: data.usage.daily_limit });
      }

      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 150);
    } catch (err: any) {
      Alert.alert("Erro", err.message ?? "Nao foi possivel enviar a mensagem.");
      // Remove optimistic message
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
    } finally {
      setSending(false);
    }
  }, [text, sending, personaId, chatId]);

  // ── Buy stamina ─────────────────────────────────────────
  const handleBuyStamina = useCallback(async () => {
    if (!personaId) return;
    setBuyingStamina(true);
    const { data, error } = await supabase.rpc("buy_ai_stamina", {
      p_persona_id: personaId,
    });
    setBuyingStamina(false);

    if (error || !data?.success) {
      const msg = data?.error === "not_enough_coins"
        ? "Voce nao tem coins suficientes (precisa de 20)."
        : "Erro ao comprar stamina.";
      Alert.alert("Ops", msg);
      return;
    }

    setQuota({ used: data.used ?? 0, limit: data.daily_limit ?? 15 });
    Alert.alert("Pronto!", `+${data.added ?? 10} mensagens desbloqueadas!`);
  }, [personaId]);

  // ── Render message bubble ───────────────────────────────
  const renderMessage = useCallback(
    ({ item }: { item: ChatMessage }) => {
      const isUser = item.role === "user";
      return (
        <View
          style={[
            styles.bubble,
            isUser ? styles.bubbleUser : styles.bubbleAi,
            !isUser && { borderColor: visual.accent + "33" },
          ]}
        >
          {!isUser && (
            <View style={styles.bubbleAiHeader}>
              <View style={[styles.bubbleAiDot, { backgroundColor: visual.accent }]} />
              <Text style={[styles.bubbleAiName, { color: visual.accent }]}>
                {persona?.name ?? "IA"}
              </Text>
            </View>
          )}
          <Text style={[styles.bubbleText, isUser && styles.bubbleTextUser]}>
            {item.content}
          </Text>
          <Text style={[styles.bubbleTime, isUser && styles.bubbleTimeUser]}>
            {formatTime(item.created_at)}
          </Text>
        </View>
      );
    },
    [persona, visual]
  );

  // ── Loading ─────────────────────────────────────────────
  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={visual.accent} />
          <Text style={styles.loadingText}>Carregando conversa...</Text>
        </View>
      </SafeAreaView>
    );
  }

  const quotaExceeded = quota && quota.used >= quota.limit;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 0}
      >
        {/* ── Header ── */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Text style={styles.backText}>{"<"}</Text>
          </TouchableOpacity>

          <View style={styles.headerCenter}>
            {/* Avatar */}
            <View style={[styles.headerAvatar, { backgroundColor: visual.bg }]}>
              {persona?.avatar_url ? (
                <Image source={{ uri: persona.avatar_url }} style={styles.headerAvatarImg} />
              ) : (
                <Text style={styles.headerEmoji}>{visual.emoji}</Text>
              )}
              <View style={[styles.headerAiBadge, { backgroundColor: visual.accent }]}>
                <Text style={styles.headerAiBadgeText}>IA</Text>
              </View>
            </View>

            <View style={styles.headerInfo}>
              <Text style={styles.headerName} numberOfLines={1}>
                {persona?.name ?? "Agente IA"}
              </Text>
              <Text style={[styles.headerTagline, { color: visual.accent }]} numberOfLines={1}>
                {persona?.tagline ?? "Treino de labia"}
              </Text>
            </View>
          </View>

          {/* Quota pill */}
          {quota && (
            <View style={[styles.quotaPill, quotaExceeded && styles.quotaPillExceeded]}>
              <Text style={[styles.quotaText, quotaExceeded && styles.quotaTextExceeded]}>
                {quota.used}/{quota.limit}
              </Text>
            </View>
          )}
        </View>

        {/* ── Disclaimer banner ── */}
        <View style={styles.disclaimer}>
          <Text style={styles.disclaimerText}>
            Isto e um agente de IA para treino. Nenhuma pessoa real esta envolvida.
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
          onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={
            <View style={styles.emptyChat}>
              <View style={[styles.emptyChatAvatar, { backgroundColor: visual.bg }]}>
                <Text style={styles.emptyChatEmoji}>{visual.emoji}</Text>
              </View>
              <Text style={styles.emptyChatTitle}>
                Comece a conversa com {persona?.name ?? "a IA"}!
              </Text>
              <Text style={styles.emptyChatSub}>
                {persona?.display_name ?? "Agente de treino"} — {persona?.tagline ?? "Pratique seu flerte"}
              </Text>
              {persona?.personality_tags && persona.personality_tags.length > 0 && (
                <View style={styles.emptyChatTags}>
                  {persona.personality_tags.map((tag) => (
                    <View key={tag} style={[styles.emptyChatTag, { borderColor: visual.accent + "44" }]}>
                      <Text style={[styles.emptyChatTagText, { color: visual.accent }]}>{tag}</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          }
        />

        {/* ── Typing indicator ── */}
        {sending && (
          <View style={styles.typingRow}>
            <View style={[styles.typingDot, { backgroundColor: visual.accent }]} />
            <View style={[styles.typingDot, styles.typingDot2, { backgroundColor: visual.accent }]} />
            <View style={[styles.typingDot, styles.typingDot3, { backgroundColor: visual.accent }]} />
            <Text style={styles.typingText}>{persona?.name ?? "IA"} esta digitando...</Text>
          </View>
        )}

        {/* ── Quota exceeded banner ── */}
        {quotaExceeded && (
          <View style={styles.quotaBanner}>
            <Text style={styles.quotaBannerText}>
              Limite diario atingido ({quota.used}/{quota.limit})
            </Text>
            <TouchableOpacity
              style={[styles.staminaBtn, { backgroundColor: visual.accent }]}
              onPress={handleBuyStamina}
              disabled={buyingStamina}
            >
              {buyingStamina ? (
                <ActivityIndicator size="small" color="#FFF" />
              ) : (
                <Text style={styles.staminaBtnText}>Comprar Stamina (20 coins)</Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* ── Input bar ── */}
        <View style={styles.inputBar}>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder={quotaExceeded ? "Limite atingido..." : "Diga algo..."}
            placeholderTextColor={COLORS.textDisabled}
            multiline
            maxLength={2000}
            editable={!quotaExceeded && !sending}
          />
          <TouchableOpacity
            style={[
              styles.sendBtn,
              { backgroundColor: visual.accent },
              (!text.trim() || sending || quotaExceeded) && styles.sendBtnDisabled,
            ]}
            onPress={handleSend}
            disabled={!text.trim() || sending || !!quotaExceeded}
          >
            <Text style={styles.sendBtnText}>{sending ? "..." : "\u2191"}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ── Helpers ────────────────────────────────────────────────
function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}`;
  } catch {
    return "";
  }
}

// ── Styles ─────────────────────────────────────────────────
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  loadingText: { color: COLORS.textSecondary, fontSize: 14, marginTop: 12 },

  // ── Header ──────────────────────────────────────────────
  header: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.background,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  backText: { fontSize: 18, color: COLORS.text, fontWeight: "700" },
  headerCenter: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  headerAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
    position: "relative",
  },
  headerAvatarImg: { width: 40, height: 40, borderRadius: 20 },
  headerEmoji: { fontSize: 20 },
  headerAiBadge: {
    position: "absolute",
    bottom: -2,
    right: -4,
    borderRadius: 6,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  headerAiBadgeText: { fontSize: 7, fontWeight: "900", color: "#FFF" },
  headerInfo: { flex: 1 },
  headerName: { fontSize: 15, fontWeight: "800", color: COLORS.text },
  headerTagline: { fontSize: 11, fontWeight: "600" },

  quotaPill: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: COLORS.background,
  },
  quotaPillExceeded: { borderColor: COLORS.error, backgroundColor: COLORS.errorSurface },
  quotaText: { fontSize: 11, fontWeight: "700", color: COLORS.textSecondary },
  quotaTextExceeded: { color: COLORS.error },

  // ── Disclaimer ──────────────────────────────────────────
  disclaimer: {
    backgroundColor: "rgba(124,58,237,0.08)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(124,58,237,0.15)",
    paddingVertical: 6,
    paddingHorizontal: 16,
    alignItems: "center",
  },
  disclaimerText: {
    fontSize: 10,
    color: "#A78BFA",
    fontWeight: "600",
    textAlign: "center",
    letterSpacing: 0.3,
  },

  // ── Messages ────────────────────────────────────────────
  messageList: {
    paddingHorizontal: 12,
    paddingTop: 16,
    paddingBottom: 8,
    flexGrow: 1,
  },
  bubble: {
    maxWidth: "80%",
    borderRadius: 18,
    padding: 12,
    marginBottom: 8,
  },
  bubbleUser: {
    alignSelf: "flex-end",
    backgroundColor: COLORS.primary,
    borderBottomRightRadius: 4,
  },
  bubbleAi: {
    alignSelf: "flex-start",
    backgroundColor: COLORS.surface,
    borderBottomLeftRadius: 4,
    borderWidth: 1,
  },
  bubbleAiHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 4,
  },
  bubbleAiDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  bubbleAiName: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  bubbleText: {
    fontSize: 14,
    color: COLORS.text,
    lineHeight: 20,
  },
  bubbleTextUser: {
    color: "#FFF",
  },
  bubbleTime: {
    fontSize: 9,
    color: COLORS.textDisabled,
    alignSelf: "flex-end",
    marginTop: 4,
  },
  bubbleTimeUser: {
    color: "rgba(255,255,255,0.55)",
  },

  // ── Empty chat ──────────────────────────────────────────
  emptyChat: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingTop: 60,
    paddingHorizontal: 32,
  },
  emptyChatAvatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 16,
  },
  emptyChatEmoji: { fontSize: 36 },
  emptyChatTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: COLORS.text,
    textAlign: "center",
    marginBottom: 8,
  },
  emptyChatSub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: "center",
    marginBottom: 16,
    lineHeight: 20,
  },
  emptyChatTags: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 6,
  },
  emptyChatTag: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  emptyChatTagText: { fontSize: 11, fontWeight: "600" },

  // ── Typing indicator ────────────────────────────────────
  typingRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 6,
    gap: 4,
  },
  typingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    opacity: 0.6,
  },
  typingDot2: { opacity: 0.4 },
  typingDot3: { opacity: 0.25 },
  typingText: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginLeft: 4,
    fontStyle: "italic",
  },

  // ── Quota exceeded banner ───────────────────────────────
  quotaBanner: {
    backgroundColor: COLORS.errorSurface,
    borderTopWidth: 1,
    borderTopColor: COLORS.error + "33",
    paddingVertical: 10,
    paddingHorizontal: 16,
    alignItems: "center",
    gap: 8,
  },
  quotaBannerText: {
    fontSize: 12,
    color: COLORS.error,
    fontWeight: "600",
  },
  staminaBtn: {
    borderRadius: 14,
    paddingHorizontal: 20,
    paddingVertical: 10,
    minWidth: 200,
    alignItems: "center",
  },
  staminaBtnText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#FFF",
  },

  // ── Input bar ───────────────────────────────────────────
  inputBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  input: {
    flex: 1,
    backgroundColor: COLORS.background,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.text,
    maxHeight: 100,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
  },
  sendBtnDisabled: { opacity: 0.4 },
  sendBtnText: { fontSize: 18, fontWeight: "800", color: "#FFF" },
});
