/**
 * Admin — Detalhe do Usuário
 * Todas as ações: verificar, banir, coins, plano.
 */

import { useCallback, useEffect, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, Alert, TextInput, Modal,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { supabase } from "../../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../../lib/theme";

// ─── Types ────────────────────────────────────────────────────────────────────

type UserDetail = {
  profile: {
    id: string; name: string; email: string; bio: string | null;
    city: string | null; gender: string; is_verified: boolean;
    is_shadowbanned: boolean; is_admin: boolean;
    aura_score: number; created_at: string;
  };
  wallet: { coins: number };
  plan: { id: string; label_pt: string; current_period_end?: string };
  verification: {
    id: string; status: string; challenge_text: string;
    photo_path: string; created_at: string; reviewed_at: string | null;
  } | null;
  reports_received: Array<{
    id: string; reason: string; detail: string | null;
    status: string; created_at: string; reporter_name: string;
  }>;
  recent_transactions: Array<{
    amount: number; reason: string; created_at: string;
  }>;
};

const PLAN_COLOR: Record<string, string> = {
  free: COLORS.textSecondary, super: "#A78BFA", max: "#FCD34D",
};

const REASON_LABELS: Record<string, string> = {
  fake_profile: "Perfil Falso", harassment: "Assédio",
  underage: "Menor de Idade", inappropriate_photos: "Fotos Impróprias",
  scam: "Golpe", other: "Outro",
};

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function AdminUserDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router  = useRouter();

  const [detail,   setDetail]   = useState<UserDetail | null>(null);
  const [loading,  setLoading]  = useState(true);
  const [acting,   setActing]   = useState(false);

  // Modals
  const [coinsModal, setCoinsModal] = useState(false);
  const [planModal,  setPlanModal]  = useState(false);
  const [coinsInput, setCoinsInput] = useState("");
  const [planInput,  setPlanInput]  = useState<"super" | "max">("super");
  const [daysInput,  setDaysInput]  = useState("30");

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.rpc("admin_get_user_detail", { p_user_id: id });
    if (data) setDetail(data as UserDetail);
    setLoading(false);
  }, [id]);

  useEffect(() => { load(); }, []);

  // ── Actions ────────────────────────────────────────────────

  const confirm = (title: string, msg: string, onOk: () => void) =>
    Alert.alert(title, msg, [
      { text: "Cancelar", style: "cancel" },
      { text: "Confirmar", style: "destructive", onPress: onOk },
    ]);

  async function act(fn: () => Promise<void>) {
    setActing(true);
    try { await fn(); await load(); }
    catch (e: any) { Alert.alert("Erro", e.message); }
    finally { setActing(false); }
  }

  const handleVerify = (v: boolean) =>
    confirm(
      v ? "Verificar usuário?" : "Remover verificação?",
      v ? "O usuário receberá o selo verificado." : "O usuário perderá o selo.",
      () => act(() => supabase.rpc("admin_set_verification", { p_user_id: id, p_verified: v }).then())
    );

  const handleBan = (ban: boolean) =>
    confirm(
      ban ? "Aplicar shadowban?" : "Remover shadowban?",
      ban
        ? "O usuário sumirá da discovery sem ser notificado."
        : "O usuário voltará a aparecer na discovery.",
      () => act(() => supabase.rpc("admin_shadowban_user", { p_user_id: id, p_banned: ban }).then())
    );

  async function handleGrantCoins() {
    const amount = parseInt(coinsInput, 10);
    if (isNaN(amount) || amount === 0) {
      Alert.alert("Valor inválido", "Digite um número positivo ou negativo.");
      return;
    }
    setCoinsModal(false);
    await act(() => supabase.rpc("admin_grant_coins", { p_user_id: id, p_amount: amount }).then());
  }

  async function handleSetPlan() {
    const days = parseInt(daysInput, 10);
    if (isNaN(days) || days < 1) {
      Alert.alert("Valor inválido", "Digite o número de dias.");
      return;
    }
    setPlanModal(false);
    await act(() => supabase.rpc("admin_set_plan", { p_user_id: id, p_plan_id: planInput, p_days: days }).then());
  }

  async function handleDowngradeToFree() {
    confirm("Downgrade para Free?", "A assinatura ativa será cancelada.", () =>
      act(() => supabase.rpc("admin_set_plan", { p_user_id: id, p_plan_id: "free", p_days: 0 }).then())
    );
  }

  // ── Render ─────────────────────────────────────────────────

  if (loading) {
    return <View style={styles.center}><ActivityIndicator color={COLORS.primary} size="large" /></View>;
  }
  if (!detail) {
    return <View style={styles.center}><Text style={styles.errorText}>Usuário não encontrado.</Text></View>;
  }

  const { profile, wallet, plan, verification, reports_received, recent_transactions } = detail;

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.scroll}>

      {/* ── Status indicators ── */}
      <View style={styles.statusRow}>
        <View style={[styles.statusPill, profile.is_verified && styles.pillGreen]}>
          <Text style={styles.pillText}>{profile.is_verified ? "✓ Verificado" : "○ Não Verificado"}</Text>
        </View>
        {profile.is_shadowbanned && (
          <View style={[styles.statusPill, styles.pillRed]}>
            <Text style={styles.pillText}>⛔ Shadowban</Text>
          </View>
        )}
        {profile.is_admin && (
          <View style={[styles.statusPill, styles.pillBlue]}>
            <Text style={styles.pillText}>🔑 Admin</Text>
          </View>
        )}
      </View>

      {/* ── Profile info ── */}
      <Section title="Perfil">
        <InfoRow label="Nome"   value={profile.name} />
        <InfoRow label="Email"  value={profile.email} />
        <InfoRow label="Cidade" value={profile.city ?? "—"} />
        <InfoRow label="Gênero" value={profile.gender} />
        <InfoRow label="Aura"   value={String(Number(profile.aura_score).toFixed(2))} />
        <InfoRow label="Cadastro" value={new Date(profile.created_at).toLocaleDateString("pt-BR")} />
      </Section>

      {/* ── Wallet & Plan ── */}
      <Section title="Carteira & Plano">
        <InfoRow label="Coins"  value={`🪙 ${wallet.coins}`} />
        <InfoRow
          label="Plano"
          value={plan.label_pt}
          valueColor={PLAN_COLOR[plan.id]}
        />
        {plan.id !== "free" && plan.current_period_end && (
          <InfoRow
            label="Expira em"
            value={new Date(plan.current_period_end).toLocaleDateString("pt-BR")}
          />
        )}
      </Section>

      {/* ── Actions ── */}
      <Section title="Ações">
        {acting ? (
          <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 16 }} />
        ) : (
          <View style={styles.actionsGrid}>
            {/* Verification */}
            <ActionBtn
              label={profile.is_verified ? "Remover Verificação" : "Verificar Usuário"}
              color={profile.is_verified ? COLORS.warning : COLORS.success}
              onPress={() => handleVerify(!profile.is_verified)}
            />
            {/* Ban */}
            <ActionBtn
              label={profile.is_shadowbanned ? "Remover Shadowban" : "Aplicar Shadowban"}
              color={profile.is_shadowbanned ? COLORS.success : COLORS.error}
              onPress={() => handleBan(!profile.is_shadowbanned)}
            />
            {/* Coins */}
            <ActionBtn
              label="Dar / Remover Coins"
              color={COLORS.primary}
              onPress={() => { setCoinsInput(""); setCoinsModal(true); }}
            />
            {/* Plan */}
            <ActionBtn
              label="Definir Plano"
              color="#A78BFA"
              onPress={() => setPlanModal(true)}
            />
            {plan.id !== "free" && (
              <ActionBtn
                label="Downgrade para Free"
                color={COLORS.textSecondary}
                onPress={handleDowngradeToFree}
              />
            )}
            <ActionBtn
              label="Resetar Aura"
              color={COLORS.warning}
              onPress={() =>
                confirm(
                  "Resetar Aura?",
                  "A Aura Score do usuário será zerada (0.00). Essa ação é registrada no log.",
                  () => act(() => supabase.rpc("admin_reset_aura", { p_user_id: id }).then())
                )
              }
            />
          </View>
        )}
      </Section>

      {/* ── Verification request ── */}
      {verification && (
        <Section title="Verificação de Identidade">
          <InfoRow label="Status"    value={verification.status} />
          <InfoRow label="Desafio"   value={verification.challenge_text} />
          <InfoRow label="Enviado em" value={new Date(verification.created_at).toLocaleString("pt-BR")} />
          {verification.reviewed_at && (
            <InfoRow label="Revisado em" value={new Date(verification.reviewed_at).toLocaleString("pt-BR")} />
          )}
        </Section>
      )}

      {/* ── Reports received ── */}
      {reports_received.length > 0 && (
        <Section title={`Reports Recebidos (${reports_received.length})`}>
          {reports_received.map((r) => (
            <View key={r.id} style={styles.reportCard}>
              <View style={styles.reportHeader}>
                <Text style={styles.reportReason}>{REASON_LABELS[r.reason] ?? r.reason}</Text>
                <View style={[
                  styles.reportStatus,
                  r.status === "open" && styles.reportStatusOpen,
                ]}>
                  <Text style={styles.reportStatusText}>{r.status}</Text>
                </View>
              </View>
              {r.detail && <Text style={styles.reportDetail}>{r.detail}</Text>}
              <Text style={styles.reportMeta}>
                por {r.reporter_name} · {new Date(r.created_at).toLocaleDateString("pt-BR")}
              </Text>
            </View>
          ))}
        </Section>
      )}

      {/* ── Coin transactions ── */}
      {recent_transactions.length > 0 && (
        <Section title="Últimas Transações de Coins">
          {recent_transactions.map((t, i) => (
            <View key={i} style={styles.txRow}>
              <Text style={[
                styles.txAmount,
                { color: t.amount >= 0 ? COLORS.success : COLORS.error },
              ]}>
                {t.amount >= 0 ? "+" : ""}{t.amount}
              </Text>
              <Text style={styles.txReason}>{t.reason}</Text>
              <Text style={styles.txDate}>{new Date(t.created_at).toLocaleDateString("pt-BR")}</Text>
            </View>
          ))}
        </Section>
      )}

      {/* ── Coins modal ── */}
      <Modal visible={coinsModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Dar / Remover Coins</Text>
            <Text style={styles.modalSub}>Positivo = adicionar · Negativo = remover</Text>
            <TextInput
              style={styles.modalInput}
              value={coinsInput}
              onChangeText={setCoinsInput}
              placeholder="ex: 100 ou -50"
              placeholderTextColor={COLORS.textDisabled}
              keyboardType="numbers-and-punctuation"
              autoFocus
            />
            <TouchableOpacity style={styles.modalConfirm} onPress={handleGrantCoins}>
              <Text style={styles.modalConfirmText}>Confirmar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setCoinsModal(false)}>
              <Text style={styles.modalCancelText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── Plan modal ── */}
      <Modal visible={planModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Definir Plano</Text>
            <View style={styles.planRow}>
              {(["super","max"] as const).map((p) => (
                <TouchableOpacity
                  key={p}
                  style={[styles.planChip, planInput === p && styles.planChipActive]}
                  onPress={() => setPlanInput(p)}
                >
                  <Text style={[styles.planChipText, { color: PLAN_COLOR[p] }]}>
                    {p.charAt(0).toUpperCase() + p.slice(1)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.modalSub}>Duração (dias)</Text>
            <TextInput
              style={styles.modalInput}
              value={daysInput}
              onChangeText={setDaysInput}
              keyboardType="number-pad"
              placeholder="30"
              placeholderTextColor={COLORS.textDisabled}
            />
            <TouchableOpacity style={styles.modalConfirm} onPress={handleSetPlan}>
              <Text style={styles.modalConfirmText}>Confirmar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setPlanModal(false)}>
              <Text style={styles.modalCancelText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function InfoRow({ label, value, valueColor }: { label: string; value: string; valueColor?: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue, valueColor ? { color: valueColor } : {}]}>{value}</Text>
    </View>
  );
}

function ActionBtn({ label, color, onPress }: { label: string; color: string; onPress: () => void }) {
  return (
    <TouchableOpacity
      style={[styles.actionBtn, { borderColor: color + "55" }]}
      onPress={onPress}
      activeOpacity={0.75}
    >
      <Text style={[styles.actionBtnText, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: COLORS.background },
  scroll: { padding: SIZES.padding.md, paddingBottom: 48 },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  errorText: { color: COLORS.textSecondary },

  statusRow: { flexDirection: "row", gap: SIZES.gap.sm, marginBottom: SIZES.padding.md, flexWrap: "wrap" },
  statusPill: {
    borderWidth: 1, borderColor: COLORS.border,
    borderRadius: SIZES.radius.full, paddingHorizontal: 10, paddingVertical: 4,
    backgroundColor: COLORS.surface,
  },
  pillGreen: { borderColor: COLORS.success + "55", backgroundColor: COLORS.successSurface },
  pillRed:   { borderColor: COLORS.error  + "55", backgroundColor: COLORS.errorSurface },
  pillBlue:  { borderColor: COLORS.info   + "55", backgroundColor: COLORS.infoSurface },
  pillText: { fontSize: SIZES.font.xs, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.text },

  section: { marginBottom: SIZES.padding.md },
  sectionTitle: {
    fontSize: SIZES.font.xs, fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textSecondary, textTransform: "uppercase",
    letterSpacing: TYPOGRAPHY.letterSpacing.wider,
    marginBottom: SIZES.gap.sm,
  },
  sectionBody: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },

  infoRow: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingHorizontal: SIZES.padding.md, paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: COLORS.borderSubtle,
  },
  infoLabel: { fontSize: SIZES.font.sm, color: COLORS.textSecondary },
  infoValue: { fontSize: SIZES.font.sm, fontWeight: TYPOGRAPHY.weight.semiBold, color: COLORS.text },

  actionsGrid: { padding: SIZES.padding.sm, gap: SIZES.gap.sm },
  actionBtn: {
    borderWidth: 1, borderRadius: SIZES.radius.md,
    paddingVertical: 12, paddingHorizontal: SIZES.padding.md,
    backgroundColor: COLORS.background,
  },
  actionBtnText: { fontSize: SIZES.font.sm, fontWeight: TYPOGRAPHY.weight.semiBold, textAlign: "center" },

  reportCard: {
    padding: SIZES.padding.md,
    borderBottomWidth: 1, borderBottomColor: COLORS.borderSubtle,
  },
  reportHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  reportReason: { fontSize: SIZES.font.sm, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.text },
  reportStatus: { borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: COLORS.surfaceHigh },
  reportStatusOpen: { backgroundColor: COLORS.warningSurface },
  reportStatusText: { fontSize: 9, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.textSecondary },
  reportDetail: { fontSize: SIZES.font.xs, color: COLORS.textSecondary, marginTop: 4 },
  reportMeta: { fontSize: 10, color: COLORS.textDisabled, marginTop: 4 },

  txRow: {
    flexDirection: "row", alignItems: "center", gap: SIZES.gap.sm,
    paddingHorizontal: SIZES.padding.md, paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: COLORS.borderSubtle,
  },
  txAmount: { width: 44, fontSize: SIZES.font.sm, fontWeight: TYPOGRAPHY.weight.bold, textAlign: "right" },
  txReason: { flex: 1, fontSize: SIZES.font.xs, color: COLORS.textSecondary },
  txDate:   { fontSize: 10, color: COLORS.textDisabled },

  // Modals
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  modalSheet: {
    backgroundColor: COLORS.surface, borderTopLeftRadius: SIZES.radius.xl,
    borderTopRightRadius: SIZES.radius.xl, padding: SIZES.padding.lg,
    paddingBottom: 40, borderTopWidth: 1, borderTopColor: COLORS.border, gap: SIZES.gap.md,
  },
  modalTitle: { fontSize: SIZES.font.lg, fontWeight: TYPOGRAPHY.weight.extraBold, color: COLORS.text },
  modalSub:   { fontSize: SIZES.font.xs, color: COLORS.textSecondary },
  modalInput: {
    backgroundColor: COLORS.background, borderRadius: SIZES.radius.md,
    borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: SIZES.padding.md, paddingVertical: 12,
    fontSize: SIZES.font.md, color: COLORS.text,
  },
  planRow:        { flexDirection: "row", gap: SIZES.gap.sm },
  planChip:       { flex: 1, borderWidth: 1, borderColor: COLORS.border, borderRadius: SIZES.radius.md, padding: 12, alignItems: "center" },
  planChipActive: { backgroundColor: COLORS.surfaceHigh },
  planChipText:   { fontWeight: TYPOGRAPHY.weight.bold, fontSize: SIZES.font.md },
  modalConfirm: {
    backgroundColor: COLORS.primary, borderRadius: SIZES.radius.md,
    paddingVertical: 14, alignItems: "center",
  },
  modalConfirmText: { color: "#FFF", fontWeight: TYPOGRAPHY.weight.bold, fontSize: SIZES.font.md },
  modalCancel: { paddingVertical: 10, alignItems: "center" },
  modalCancelText: { color: COLORS.textSecondary, fontSize: SIZES.font.sm },
});
