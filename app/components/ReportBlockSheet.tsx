/**
 * ReportBlockSheet — Denunciar e Bloquear
 * ─────────────────────────────────────────────────────────────
 * Exigência da App Store (Guideline 1.2, apps com conteúdo de
 * usuário): todo app precisa de um caminho claro para denunciar
 * conteúdo abusivo E bloquear a pessoa.
 *
 * Motivos são pré-programados (regra do projeto: sem free text
 * exposto). O campo de detalhe é opcional e vai APENAS para a
 * moderação — nunca é público.
 *
 * Backend: submit_user_report (025) e block_user (066).
 */

import { useState } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
  Alert,
  KeyboardAvoidingView,
  ScrollView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { supabase } from "../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY, FONTS } from "../lib/theme";

const REASONS: { value: string; label: string; icon: any }[] = [
  { value: "fake_profile",         label: "Perfil falso ou roubado",        icon: "person-remove-outline" },
  { value: "harassment",           label: "Assédio ou desrespeito",         icon: "warning-outline" },
  { value: "inappropriate_photos", label: "Fotos impróprias",               icon: "image-outline" },
  { value: "scam",                 label: "Golpe ou pedido de dinheiro",    icon: "cash-outline" },
  { value: "underage",             label: "Parece ser menor de idade",      icon: "alert-circle-outline" },
  { value: "other",                label: "Outro motivo",                   icon: "ellipsis-horizontal" },
];

type Props = {
  visible: boolean;
  targetUserId: string;
  targetName: string;
  onClose: () => void;
  /** Chamado após bloquear — o caller normalmente sai da tela */
  onBlocked?: () => void;
};

export default function ReportBlockSheet({
  visible, targetUserId, targetName, onClose, onBlocked,
}: Props) {
  const insets = useSafeAreaInsets();
  const [reason, setReason]   = useState<string | null>(null);
  const [detail, setDetail]   = useState("");
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [sending, setSending] = useState(false);

  function reset() {
    setReason(null);
    setDetail("");
    setAlsoBlock(true);
    setSending(false);
  }

  async function handleSubmit() {
    if (!reason || sending) return;
    setSending(true);

    const { error } = await supabase.rpc("submit_user_report", {
      p_reported_id: targetUserId,
      p_reason: reason,
      p_detail: detail.trim() || null,
    });

    if (error) {
      setSending(false);
      Alert.alert("Ops", "Não foi possível enviar a denúncia. Tenta de novo.");
      return;
    }

    if (alsoBlock) {
      await supabase.rpc("block_user", { p_user_id: targetUserId });
    }

    setSending(false);
    if (Platform.OS !== "web") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }

    reset();
    onClose();
    Alert.alert(
      "Denúncia enviada",
      alsoBlock
        ? `Nossa equipe vai analisar. ${targetName} foi bloqueado(a) e não aparece mais para você.`
        : "Nossa equipe vai analisar. Obrigado por cuidar da comunidade."
    );
    if (alsoBlock) onBlocked?.();
  }

  async function handleBlockOnly() {
    if (sending) return;
    Alert.alert(
      `Bloquear ${targetName}?`,
      "Vocês não vão mais se ver no app. A pessoa não é avisada disso.",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Bloquear",
          style: "destructive",
          onPress: async () => {
            setSending(true);
            const { error } = await supabase.rpc("block_user", { p_user_id: targetUserId });
            setSending(false);
            if (error) {
              Alert.alert("Ops", "Não foi possível bloquear agora.");
              return;
            }
            reset();
            onClose();
            onBlocked?.();
          },
        },
      ]
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={s.root}
      >
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />

        <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={s.handle} />

          <Text style={s.title}>Denunciar {targetName}</Text>
          <Text style={s.sub}>
            Sua denúncia é anônima — a pessoa nunca sabe quem denunciou.
          </Text>

          <ScrollView style={s.list} keyboardShouldPersistTaps="handled">
            {REASONS.map((r) => {
              const active = reason === r.value;
              return (
                <TouchableOpacity
                  key={r.value}
                  style={[s.reason, active && s.reasonActive]}
                  onPress={() => {
                    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
                    setReason(r.value);
                  }}
                  activeOpacity={0.78}
                >
                  <Ionicons
                    name={r.icon}
                    size={17}
                    color={active ? COLORS.error : COLORS.textSecondary}
                  />
                  <Text style={[s.reasonText, active && s.reasonTextActive]}>{r.label}</Text>
                  {active && <Ionicons name="checkmark-circle" size={18} color={COLORS.error} />}
                </TouchableOpacity>
              );
            })}

            {reason && (
              <>
                <Text style={s.detailLabel}>Quer contar mais? (opcional)</Text>
                <TextInput
                  style={s.detailInput}
                  placeholder="O que aconteceu..."
                  placeholderTextColor={COLORS.textDisabled}
                  value={detail}
                  onChangeText={(t) => t.length <= 500 && setDetail(t)}
                  multiline
                  maxLength={500}
                />
                <Text style={s.detailHint}>
                  Vai só para a equipe de moderação. Nunca aparece no perfil de ninguém.
                </Text>

                <TouchableOpacity
                  style={s.blockToggle}
                  onPress={() => setAlsoBlock((v) => !v)}
                  activeOpacity={0.8}
                >
                  <View style={[s.checkbox, alsoBlock && s.checkboxOn]}>
                    {alsoBlock && <Ionicons name="checkmark" size={13} color="#FFF" />}
                  </View>
                  <Text style={s.blockToggleText}>
                    Bloquear também — não quero mais ver essa pessoa
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </ScrollView>

          <TouchableOpacity
            style={[s.cta, (!reason || sending) && { opacity: 0.45 }]}
            onPress={handleSubmit}
            disabled={!reason || sending}
            activeOpacity={0.85}
          >
            {sending ? (
              <ActivityIndicator color="#FFF" size="small" />
            ) : (
              <>
                <Ionicons name="flag" size={16} color="#FFF" />
                <Text style={s.ctaText}>Enviar denúncia</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity style={s.blockOnlyBtn} onPress={handleBlockOnly} disabled={sending}>
            <Text style={s.blockOnlyText}>Só bloquear, sem denunciar</Text>
          </TouchableOpacity>

          <TouchableOpacity style={s.cancelBtn} onPress={onClose} disabled={sending}>
            <Text style={s.cancelText}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.6)" },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: SIZES.padding.lg,
    paddingTop: 8,
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
    maxHeight: "88%",
  },
  handle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: "center",
    marginBottom: 16,
  },
  title: {
    fontSize: 22,
    fontFamily: FONTS.displayBold,
    color: COLORS.text,
    marginBottom: 5,
  },
  sub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 19,
    marginBottom: 14,
  },
  list: { flexGrow: 0 },
  reason: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: SIZES.radius.md,
    paddingHorizontal: 13,
    paddingVertical: 13,
    marginBottom: 8,
  },
  reasonActive: {
    borderColor: COLORS.error,
    backgroundColor: COLORS.errorSurface,
  },
  reasonText: {
    flex: 1,
    fontSize: 14,
    color: COLORS.textSecondary,
  },
  reasonTextActive: {
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  detailLabel: {
    fontSize: 13,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    marginTop: 12,
    marginBottom: 7,
  },
  detailInput: {
    minHeight: 78,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.md,
    padding: 12,
    fontSize: 14,
    color: COLORS.text,
    textAlignVertical: "top",
  },
  detailHint: {
    fontSize: 11,
    color: COLORS.textDisabled,
    marginTop: 6,
    lineHeight: 16,
  },
  blockToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    marginTop: 14,
    marginBottom: 4,
  },
  checkbox: {
    width: 20, height: 20, borderRadius: 6,
    borderWidth: 1.5, borderColor: COLORS.border,
    alignItems: "center", justifyContent: "center",
  },
  checkboxOn: {
    backgroundColor: COLORS.error,
    borderColor: COLORS.error,
  },
  blockToggleText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.error,
    borderRadius: SIZES.radius.xl,
    paddingVertical: 15,
    marginTop: 16,
  },
  ctaText: {
    color: "#FFF",
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weight.extraBold,
  },
  blockOnlyBtn: { paddingVertical: 12, alignItems: "center" },
  blockOnlyText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    textDecorationLine: "underline",
  },
  cancelBtn: { paddingVertical: 10, alignItems: "center" },
  cancelText: {
    fontSize: 14,
    color: COLORS.textDisabled,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
});
