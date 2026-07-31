/**
 * LikeWithCommentModal — Like com mensagem (Hinge premium)
 *
 * Modal acionado ao curtir um perfil quando o user é Vamfo Super+.
 * Permite anexar um comentário curto (max 140 chars) ao like.
 * Plain users continuam curtindo com tap normal — não veem este modal.
 *
 * Uso:
 *   const [open, setOpen] = useState(false);
 *   const [comment, setComment] = useState("");
 *   <LikeWithCommentModal
 *     visible={open}
 *     targetName="Júlia"
 *     onSubmit={(text) => doLike(text)}
 *     onClose={() => setOpen(false)}
 *   />
 */

import { useState, useEffect } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";

const MAX_COMMENT_LEN = 140;

type Props = {
  visible: boolean;
  targetName: string;
  onSubmit: (comment: string | null) => Promise<void> | void;
  onClose: () => void;
};

export default function LikeWithCommentModal({
  visible, targetName, onSubmit, onClose,
}: Props) {
  const insets = useSafeAreaInsets();
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!visible) {
      setComment("");
      setSending(false);
    }
  }, [visible]);

  const remaining = MAX_COMMENT_LEN - comment.length;
  const canSend = !sending;

  async function handleSend(withComment: boolean) {
    if (sending) return;
    setSending(true);
    try {
      await onSubmit(withComment ? comment.trim() || null : null);
      onClose();
    } finally {
      setSending(false);
    }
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
        style={styles.root}
      >
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
        />

        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={styles.handle} />

          <Text style={styles.eyebrow}>VAMFO SUPER · CURTIR COM MENSAGEM</Text>
          <Text style={styles.title}>
            Um aviso pra <Text style={styles.titleAccent}>{targetName}</Text>?
          </Text>
          <Text style={styles.sub}>
            Adiciona uma mensagem curta junto com a sua curtida. Ela só vai ver se também
            te curtir de volta.
          </Text>

          <View style={styles.inputWrap}>
            <TextInput
              style={styles.input}
              placeholder="Ex: Adorei sua bio sobre cervejaria..."
              placeholderTextColor={COLORS.textDisabled}
              value={comment}
              onChangeText={(t) => t.length <= MAX_COMMENT_LEN && setComment(t)}
              multiline
              maxLength={MAX_COMMENT_LEN}
              autoFocus
            />
            <Text style={[styles.counter, remaining < 20 && { color: COLORS.warning }]}>
              {remaining}
            </Text>
          </View>

          <TouchableOpacity
            style={[styles.cta, !canSend && { opacity: 0.5 }]}
            onPress={() => handleSend(true)}
            disabled={!canSend}
            activeOpacity={0.85}
          >
            {sending ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <>
                <Ionicons name="heart" size={16} color="#FFF" />
                <Text style={styles.ctaText}>
                  {comment.trim() ? "Curtir com mensagem" : "Curtir sem mensagem"}
                </Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={onClose}
            disabled={sending}
          >
            <Text style={styles.cancelText}>Agora não</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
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
  },
  handle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: "center",
    marginBottom: 18,
  },

  eyebrow: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#A78BFA",
    letterSpacing: 1.4,
    marginBottom: 10,
  },
  title: {
    fontSize: 26,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    letterSpacing: -0.6,
    lineHeight: 32,
    marginBottom: 8,
  },
  titleAccent: { color: COLORS.primary },
  sub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 20,
    marginBottom: 18,
  },

  inputWrap: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    marginBottom: 16,
  },
  input: {
    minHeight: 80,
    fontSize: 15,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.medium,
    textAlignVertical: "top",
  },
  counter: {
    alignSelf: "flex-end",
    fontSize: 11,
    color: COLORS.textDisabled,
    fontWeight: TYPOGRAPHY.weight.bold,
    marginTop: 4,
  },

  cta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.lg,
    paddingVertical: 14,
    marginBottom: 8,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 14,
    elevation: 8,
  },
  ctaText: {
    color: "#FFF",
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  cancelBtn: {
    paddingVertical: 12,
    alignItems: "center",
  },
  cancelText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
});
