/**
 * ComplimentSheet — Elogio premium (Bumble-style)
 *
 * Bottom sheet pra mandar um elogio pré-programado pra alguém.
 * Custa Vamfo Coins. As 8 tags são fixas (princípio Lulu).
 *
 * UX:
 *  • Sheet desliza de baixo
 *  • Preço destacado no CTA
 *  • Saldo de coins no header
 *  • Optional: photo_position pra elogiar foto específica
 *
 * Uso:
 *   <ComplimentSheet
 *     visible={open}
 *     recipientName="Júlia"
 *     recipientId="uuid"
 *     photoPosition={2}     // ou undefined pro perfil geral
 *     myCoinsBalance={120}
 *     onSent={() => refreshCoins()}
 *     onClose={() => setOpen(false)}
 *   />
 */

import { useState, useEffect } from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";

// ─── Tags pré-programadas (case Lulu) ───────────────────────────
const COMPLIMENT_TAGS = [
  { key: "olhos",       label: "Adorei seus olhos",            icon: "eye-outline",         color: "#3B82F6" },
  { key: "sorriso",     label: "Que sorriso lindo",            icon: "happy-outline",       color: "#F59E0B" },
  { key: "estilo",      label: "Estilo impecável",             icon: "shirt-outline",       color: "#A78BFA" },
  { key: "bio",         label: "Sua bio me pegou",             icon: "book-outline",        color: "#22C55E" },
  { key: "energia",     label: "Energia diferente",            icon: "flash-outline",       color: "#EF4444" },
  { key: "autentico",   label: "Curti sua autenticidade",      icon: "leaf-outline",        color: "#10B981" },
  { key: "cheiroso",    label: "Aposto que cheira bem",        icon: "flower-outline",      color: "#EC4899" },
  { key: "inteligente", label: "Parece inteligente",           icon: "bulb-outline",        color: "#FBBF24" },
] as const;

type TagKey = typeof COMPLIMENT_TAGS[number]["key"];

const COST_COINS = 25;

type Props = {
  visible: boolean;
  recipientName: string;
  recipientId: string;
  photoPosition?: number;
  myCoinsBalance: number;
  onSent: (newBalance: number) => void;
  onClose: () => void;
};

export default function ComplimentSheet({
  visible, recipientName, recipientId, photoPosition,
  myCoinsBalance, onSent, onClose,
}: Props) {
  const insets = useSafeAreaInsets();
  const [selectedTag, setSelectedTag] = useState<TagKey | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!visible) {
      setSelectedTag(null);
      setSending(false);
    }
  }, [visible]);

  const canAfford = myCoinsBalance >= COST_COINS;
  const canSend = !!selectedTag && canAfford && !sending;

  async function handleSend() {
    if (!canSend) return;
    setSending(true);

    const { data, error } = await supabase.rpc("send_compliment", {
      p_recipient_id:   recipientId,
      p_message_tag:    selectedTag,
      p_photo_position: photoPosition ?? null,
      p_cost_coins:     COST_COINS,
    });

    setSending(false);

    if (error || !data?.success) {
      if (data?.error === "insufficient_coins") {
        Alert.alert("Coins insuficientes",
          `Você tem ${data.balance ?? 0} coins, precisa de ${COST_COINS}.`);
      } else {
        Alert.alert("Erro", "Não foi possível enviar o elogio. Tente de novo.");
      }
      return;
    }

    onSent(data.new_balance ?? myCoinsBalance - COST_COINS);
    onClose();
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
        />

        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={styles.handle} />

          {/* Header */}
          <View style={styles.header}>
            <View>
              <Text style={styles.eyebrow}>VAMFO COINS · ELOGIO PAGO</Text>
              <Text style={styles.title}>
                Manda um elogio pra{"\n"}
                <Text style={styles.titleAccent}>{recipientName}</Text>
              </Text>
            </View>
            <View style={styles.coinsBadge}>
              <Ionicons name="wallet" size={14} color={COLORS.primaryLight} />
              <Text style={styles.coinsText}>{myCoinsBalance}</Text>
            </View>
          </View>

          {photoPosition && (
            <View style={styles.targetPhotoChip}>
              <Ionicons name="image-outline" size={13} color={COLORS.textSecondary} />
              <Text style={styles.targetPhotoText}>
                Elogiando a foto #{photoPosition}
              </Text>
            </View>
          )}

          <Text style={styles.helperText}>
            Escolhe uma frase pré-programada. Sem free text pra evitar mal-uso.
          </Text>

          {/* Lista de elogios */}
          <ScrollView
            style={styles.tagList}
            showsVerticalScrollIndicator={false}
          >
            {COMPLIMENT_TAGS.map((tag) => {
              const active = selectedTag === tag.key;
              return (
                <TouchableOpacity
                  key={tag.key}
                  style={[
                    styles.tagRow,
                    active && { borderColor: tag.color, backgroundColor: tag.color + "11" },
                  ]}
                  onPress={() => setSelectedTag(tag.key as TagKey)}
                  activeOpacity={0.8}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                >
                  <View style={[styles.tagIcon, { backgroundColor: tag.color + "22", borderColor: tag.color + "55" }]}>
                    <Ionicons name={tag.icon as any} size={18} color={tag.color} />
                  </View>
                  <Text style={[styles.tagText, active && { color: tag.color, fontWeight: TYPOGRAPHY.weight.bold }]}>
                    "{tag.label}"
                  </Text>
                  {active && (
                    <Ionicons name="checkmark-circle" size={20} color={tag.color} />
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* CTA */}
          <TouchableOpacity
            style={[styles.cta, !canSend && styles.ctaDim]}
            onPress={handleSend}
            disabled={!canSend}
            activeOpacity={0.85}
          >
            {sending ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <>
                <Ionicons name="sparkles" size={16} color="#FFF" />
                <Text style={styles.ctaText}>
                  {canAfford
                    ? `Enviar elogio · ${COST_COINS} coins`
                    : `Faltam ${COST_COINS - myCoinsBalance} coins`}
                </Text>
              </>
            )}
          </TouchableOpacity>

          {!canAfford && (
            <TouchableOpacity style={styles.buyCoinsBtn}>
              <Text style={styles.buyCoinsText}>Comprar mais coins →</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: SIZES.padding.lg,
    paddingTop: 8,
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
    maxHeight: "92%",
  },
  handle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: "center",
    marginBottom: 14,
  },

  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 8,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#FFD700",
    letterSpacing: 1.4,
    marginBottom: 6,
  },
  title: {
    fontSize: 22,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    letterSpacing: -0.5,
    lineHeight: 28,
  },
  titleAccent: { color: COLORS.primary },
  coinsBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.primaryGlow,
    borderWidth: 1,
    borderColor: COLORS.primary + "55",
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  coinsText: {
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.primaryLight,
  },

  targetPhotoChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginTop: 12,
  },
  targetPhotoText: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },

  helperText: {
    fontSize: 12,
    color: COLORS.textDisabled,
    marginTop: 12,
    marginBottom: 10,
    fontStyle: "italic",
  },

  tagList: {
    maxHeight: 340,
  },
  tagRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: SIZES.radius.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    marginBottom: 6,
  },
  tagIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  tagText: {
    flex: 1,
    fontSize: 14,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.medium,
    fontStyle: "italic",
  },

  cta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.lg,
    paddingVertical: 16,
    marginTop: 16,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 14,
    elevation: 8,
  },
  ctaDim: { opacity: 0.5 },
  ctaText: {
    color: "#FFF",
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  buyCoinsBtn: {
    paddingVertical: 10,
    alignItems: "center",
  },
  buyCoinsText: {
    color: COLORS.primaryLight,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
});
