/**
 * Admin — Fila de Verificação
 *
 * Mostra: selfie, foto do perfil, desafio, nome, email.
 * Aprovação: 1 tap + confirmação.
 * Rejeição:  modal com motivo obrigatório (salvo como reviewer_note).
 *
 * Segurança implementada no banco (036_admin_verification_hardening.sql):
 *  - Admin não pode agir sobre si mesmo
 *  - Admin não pode agir sobre outros admins
 *  - Admin pode ler selfies privadas (storage policy adicionada)
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Image,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

// ─── Types ────────────────────────────────────────────────────

type VerificationRequest = {
  id:                  string;
  user_id:             string;
  user_name:           string;
  user_email:          string | null;
  selfie_path:         string | null;   // photo_path remapeado pela RPC
  profile_photo_path:  string | null;   // position=1 da profile_photos
  challenge_text:      string | null;
  reviewer_note:       string | null;
  reviewed_at:         string | null;
  created_at:          string;
  status:              string;
  // resolved URLs (preenchidas no client)
  selfie_url:          string | null;
  profile_photo_url:   string | null;
};

// ─── Rejection reasons (pre-set, sem texto livre — LULU lesson) ─

const REJECT_REASONS = [
  { value: "foto_nao_selfie",     label: "Foto não é selfie real" },
  { value: "desafio_nao_cumprido", label: "Desafio não foi cumprido" },
  { value: "foto_nao_combina",    label: "Selfie não combina com perfil" },
  { value: "qualidade_baixa",     label: "Qualidade insuficiente" },
  { value: "perfil_suspeito",     label: "Perfil suspeito / fake" },
];

// ─── RejectModal ──────────────────────────────────────────────

type RejectModalProps = {
  visible:   boolean;
  userName:  string;
  onConfirm: (reason: string) => void;
  onCancel:  () => void;
};

function RejectModal({ visible, userName, onConfirm, onCancel }: RejectModalProps) {
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState("");

  function handleConfirm() {
    if (!selected) {
      Alert.alert("Selecione um motivo", "Escolha o motivo da rejeição.");
      return;
    }
    const label = REJECT_REASONS.find((r) => r.value === selected)?.label ?? selected;
    onConfirm(label);
    setSelected("");
  }

  function handleCancel() {
    setSelected("");
    onCancel();
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleCancel}>
      <KeyboardAvoidingView
        style={rm.overlay}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <TouchableOpacity style={rm.backdrop} activeOpacity={1} onPress={handleCancel} />

        <View style={[rm.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={rm.handle} />

          <Text style={rm.title}>Rejeitar Verificação</Text>
          <Text style={rm.sub}>
            <Text style={rm.subName}>{userName}</Text> será notificado(a) e poderá reenviar.
          </Text>

          <Text style={rm.reasonLabel}>MOTIVO DA REJEIÇÃO</Text>

          {REJECT_REASONS.map((r) => (
            <TouchableOpacity
              key={r.value}
              style={[rm.reasonRow, selected === r.value && rm.reasonRowActive]}
              onPress={() => setSelected(r.value)}
              activeOpacity={0.72}
            >
              <Text style={[rm.reasonText, selected === r.value && rm.reasonTextActive]}>
                {r.label}
              </Text>
              <View style={[rm.checkRing, selected === r.value && rm.checkRingActive]}>
                {selected === r.value && <Text style={rm.checkMark}>✓</Text>}
              </View>
            </TouchableOpacity>
          ))}

          <TouchableOpacity
            style={[rm.confirmBtn, !selected && rm.confirmBtnDisabled]}
            onPress={handleConfirm}
            disabled={!selected}
            activeOpacity={0.85}
          >
            <Text style={rm.confirmBtnText}>Confirmar Rejeição</Text>
          </TouchableOpacity>

          <TouchableOpacity style={rm.cancelBtn} onPress={handleCancel}>
            <Text style={rm.cancelText}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ─── Main component ───────────────────────────────────────────

export default function AdminVerification() {
  const [requests,    setRequests]    = useState<VerificationRequest[]>([]);
  const [loading,     setLoading]     = useState(true);
  const [refreshing,  setRefreshing]  = useState(false);
  const [processing,  setProcessing]  = useState<string | null>(null);

  // Reject modal
  const [rejectTarget, setRejectTarget] = useState<VerificationRequest | null>(null);

  // ── Load ────────────────────────────────────────────────────
  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);

    const { data, error } = await supabase.rpc("admin_get_pending_verifications");

    if (error) {
      Alert.alert("Erro", error.message);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    const raw = (data as any[]) ?? [];

    // Gera URLs reais
    const enriched: VerificationRequest[] = await Promise.all(
      raw.map(async (req) => {
        // Selfie: bucket privado → URL assinada (1h)
        let selfie_url: string | null = null;
        if (req.selfie_path) {
          const { data: sd } = await supabase.storage
            .from("verification-selfies")
            .createSignedUrl(req.selfie_path, 3600);
          selfie_url = sd?.signedUrl ?? null;
        }

        // Foto do perfil: bucket público
        let profile_photo_url: string | null = null;
        if (req.profile_photo_path) {
          const { data: pd } = supabase.storage
            .from("profile-photos")
            .getPublicUrl(req.profile_photo_path);
          profile_photo_url = pd?.publicUrl ?? null;
        }

        return { ...req, selfie_url, profile_photo_url };
      })
    );

    setRequests(enriched);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { load(); }, []);

  // ── Actions ─────────────────────────────────────────────────

  function handleApprove(req: VerificationRequest) {
    if (Platform.OS === "web") {
      // Alert.alert com botões não funciona no web — callback nunca dispara
      const ok = window.confirm(
        `Confirmar ${req.user_name} como verificado(a)? O badge ✓ aparecerá no perfil.`
      );
      if (ok) doDecision(req.user_id, true, null);
    } else {
      Alert.alert(
        "Verificar usuário",
        `Confirmar ${req.user_name} como verificado(a)? O badge ✓ aparecerá no perfil.`,
        [
          { text: "Cancelar", style: "cancel" },
          {
            text: "Verificar",
            onPress: () => doDecision(req.user_id, true, null),
          },
        ]
      );
    }
  }

  function handleReject(req: VerificationRequest) {
    setRejectTarget(req);
  }

  async function doDecision(userId: string, approve: boolean, reason: string | null) {
    setProcessing(userId);
    const { error } = await supabase.rpc("admin_set_verification", {
      p_user_id: userId,
      p_verified: approve,
      p_reason: reason,
    });
    setProcessing(null);

    if (error) {
      console.error("admin_set_verification error:", error);
      const msgs: Record<string, string> = {
        unauthorized:        "Sem permissão de admin.",
        cannot_act_on_self:  "Você não pode agir sobre sua própria conta.",
        cannot_act_on_admin: "Não é possível agir sobre outro admin.",
      };
      const msg = msgs[error.message] ?? error.message;
      if (Platform.OS === "web") {
        window.alert(`Erro: ${msg}`);
      } else {
        Alert.alert("Erro", msg);
      }
    } else {
      load(true);
    }
  }

  // ── Render item ─────────────────────────────────────────────
  const renderItem = useCallback(({ item: req }: { item: VerificationRequest }) => {
    const isProcessing = processing === req.user_id;

    return (
      <View style={s.card}>
        {/* Header */}
        <View style={s.cardHeader}>
          <View style={s.userInfo}>
            <Text style={s.userName}>{req.user_name}</Text>
            {req.user_email && (
              <Text style={s.userEmail}>{req.user_email}</Text>
            )}
          </View>
          <Text style={s.cardAge}>{formatAge(req.created_at)}</Text>
        </View>

        {/* Photos */}
        <View style={s.photosRow}>
          <PhotoCell
            label="Foto do Perfil"
            uri={req.profile_photo_url}
            emptyText="Sem foto"
          />
          <PhotoCell
            label="Selfie de Verificação"
            uri={req.selfie_url}
            emptyText="Sem selfie"
            highlight
          />
        </View>

        {/* Challenge */}
        {!!req.challenge_text && (
          <View style={s.challengeBox}>
            <Text style={s.challengeLabel}>DESAFIO ENVIADO</Text>
            <Text style={s.challengeText}>"{req.challenge_text}"</Text>
          </View>
        )}

        {/* Actions */}
        {req.status === "pending" && (
          <View style={s.actions}>
            {isProcessing ? (
              <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 8 }} />
            ) : (
              <>
                <TouchableOpacity
                  style={s.rejectBtn}
                  onPress={() => handleReject(req)}
                >
                  <Text style={s.rejectBtnText}>✕  Rejeitar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={s.approveBtn}
                  onPress={() => handleApprove(req)}
                >
                  <Text style={s.approveBtnText}>✓  Verificar</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}
      </View>
    );
  }, [processing]);

  // ── Root ────────────────────────────────────────────────────
  return (
    <View style={s.root}>
      {loading ? (
        <View style={s.center}>
          <ActivityIndicator color={COLORS.primary} size="large" />
        </View>
      ) : (
        <FlatList
          data={requests}
          keyExtractor={(r) => r.id}
          renderItem={renderItem}
          contentContainerStyle={s.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); load(true); }}
              tintColor={COLORS.primary}
            />
          }
          ListHeaderComponent={
            requests.length > 0 ? (
              <View style={s.queueRow}>
                <View style={s.queueDot} />
                <Text style={s.queueCount}>
                  {requests.length} {requests.length === 1 ? "pendente" : "pendentes"}
                </Text>
              </View>
            ) : null
          }
          ListEmptyComponent={
            <View style={s.emptyBox}>
              <Text style={s.emptyIcon}>✓</Text>
              <Text style={s.emptyTitle}>Fila limpa</Text>
              <Text style={s.emptySub}>Nenhuma verificação pendente.</Text>
            </View>
          }
          ItemSeparatorComponent={() => <View style={{ height: SIZES.gap.md }} />}
        />
      )}

      {/* Reject modal */}
      <RejectModal
        visible={!!rejectTarget}
        userName={rejectTarget?.user_name ?? ""}
        onConfirm={(reason) => {
          const target = rejectTarget!;
          setRejectTarget(null);
          doDecision(target.user_id, false, reason);
        }}
        onCancel={() => setRejectTarget(null)}
      />
    </View>
  );
}

// ─── PhotoCell ────────────────────────────────────────────────

function PhotoCell({
  label,
  uri,
  emptyText,
  highlight = false,
}: {
  label:      string;
  uri:        string | null;
  emptyText:  string;
  highlight?: boolean;
}) {
  return (
    <View style={s.photoBox}>
      <Text style={s.photoLabel}>{label}</Text>
      {uri ? (
        <Image
          source={{ uri }}
          style={[s.photo, highlight && s.photoHighlight]}
          resizeMode="cover"
        />
      ) : (
        <View style={[s.photo, s.photoEmpty]}>
          <Text style={s.photoEmptyText}>{emptyText}</Text>
        </View>
      )}
    </View>
  );
}

// ─── Helpers ─────────────────────────────────────────────────

function formatAge(iso: string): string {
  const diff  = Date.now() - new Date(iso).getTime();
  const mins  = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days  = Math.floor(diff / 86400000);
  if (days  > 0) return `${days}d atrás`;
  if (hours > 0) return `${hours}h atrás`;
  return `${mins}m atrás`;
}

// ─── Styles ───────────────────────────────────────────────────

const s = StyleSheet.create({
  root:   { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, justifyContent: "center", alignItems: "center", paddingTop: 40 },
  list:   { padding: SIZES.padding.md, paddingBottom: 48 },

  queueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    justifyContent: "center",
    marginBottom: SIZES.padding.md,
  },
  queueDot: {
    width: 8, height: 8, borderRadius: 4,
    backgroundColor: COLORS.warning,
  },
  queueCount: {
    fontSize: SIZES.font.xs,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    textTransform: "uppercase",
    letterSpacing: TYPOGRAPHY.letterSpacing.wider,
  },

  emptyBox:  { alignItems: "center", marginTop: 64 },
  emptyIcon: { fontSize: 40, color: COLORS.success, marginBottom: 12 },
  emptyTitle: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    marginBottom: 4,
  },
  emptySub: { fontSize: SIZES.font.sm, color: COLORS.textSecondary },

  // ── Card ───────────────────────────────────────────────────
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SIZES.padding.md,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: SIZES.padding.sm,
  },
  userInfo:  { flex: 1 },
  userName: {
    fontSize: SIZES.font.md,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },
  userEmail: {
    fontSize: SIZES.font.xs,
    color: COLORS.textDisabled,
    marginTop: 2,
  },
  cardAge: {
    fontSize: 10,
    color: COLORS.textDisabled,
    marginTop: 2,
  },

  // ── Photos ─────────────────────────────────────────────────
  photosRow: {
    flexDirection: "row",
    gap: SIZES.gap.sm,
    marginBottom: SIZES.padding.sm,
  },
  photoBox:  { flex: 1 },
  photoLabel: {
    fontSize: 10,
    color: COLORS.textDisabled,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 4,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  photo: {
    width: "100%",
    aspectRatio: 0.85,
    borderRadius: SIZES.radius.md,
    backgroundColor: COLORS.surfaceHigh,
  },
  photoHighlight: {
    borderWidth: 2,
    borderColor: COLORS.primary,
  },
  photoEmpty: {
    justifyContent: "center",
    alignItems: "center",
  },
  photoEmptyText: {
    fontSize: SIZES.font.xs,
    color: COLORS.textDisabled,
  },

  // ── Challenge ──────────────────────────────────────────────
  challengeBox: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SIZES.padding.sm,
    marginBottom: SIZES.padding.sm,
  },
  challengeLabel: {
    fontSize: 10,
    color: COLORS.textDisabled,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 3,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  challengeText: {
    fontSize: SIZES.font.sm,
    color: COLORS.text,
    fontStyle: "italic",
  },

  // ── Actions ────────────────────────────────────────────────
  actions: {
    flexDirection: "row",
    gap: SIZES.gap.sm,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
    paddingTop: SIZES.gap.sm + 4,
  },
  rejectBtn: {
    flex: 1,
    height: SIZES.component.button,
    backgroundColor: COLORS.errorSurface,
    borderRadius: SIZES.radius.md,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COLORS.error + "44",
  },
  rejectBtnText: {
    fontSize: SIZES.font.sm,
    color: COLORS.error,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  approveBtn: {
    flex: 2,
    height: SIZES.component.button,
    backgroundColor: COLORS.successSurface,
    borderRadius: SIZES.radius.md,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COLORS.success + "44",
  },
  approveBtnText: {
    fontSize: SIZES.font.sm,
    color: COLORS.success,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
});

// ─── RejectModal styles ───────────────────────────────────────

const rm = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: SIZES.padding.lg,
    paddingTop: 12,
  },
  handle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: "center",
    marginBottom: 24,
  },
  title: {
    fontSize: 22,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    marginBottom: 6,
  },
  sub: {
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 20,
    marginBottom: 24,
  },
  subName: {
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
  },
  reasonLabel: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textDisabled,
    letterSpacing: 1.5,
    marginBottom: 12,
  },

  reasonRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.lg,
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  reasonRowActive: {
    borderColor: COLORS.error,
    backgroundColor: COLORS.errorSurface,
  },
  reasonText: {
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weight.medium,
    color: COLORS.text,
    flex: 1,
  },
  reasonTextActive: {
    color: COLORS.error,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  checkRing: {
    width: 22, height: 22, borderRadius: 11,
    borderWidth: 1.5, borderColor: COLORS.border,
    justifyContent: "center", alignItems: "center",
  },
  checkRingActive: {
    backgroundColor: COLORS.error,
    borderColor: COLORS.error,
  },
  checkMark: {
    fontSize: 11, color: "#FFF",
    fontWeight: TYPOGRAPHY.weight.bold, lineHeight: 14,
  },

  confirmBtn: {
    height: SIZES.component.buttonLg,
    backgroundColor: COLORS.error,
    borderRadius: SIZES.radius.xl,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
    marginBottom: 8,
  },
  confirmBtnDisabled: {
    opacity: 0.35,
  },
  confirmBtnText: {
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: "#FFF",
    letterSpacing: 0.2,
  },
  cancelBtn: {
    alignItems: "center",
    paddingVertical: 14,
  },
  cancelText: {
    fontSize: 14,
    color: COLORS.textDisabled,
  },
});
