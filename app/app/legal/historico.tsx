/**
 * legal/historico.tsx — Meu Histórico de Tratos (LGPD Art. 18 II)
 *
 * Mostra ao usuário todos os Tratos que ele participou (como proposer
 * ou acceptor), com timestamps, status, hash do conteúdo e marcação
 * clara de quem revogou (se aplicável).
 *
 * Fonte: RPC get_my_trato_history (migration 051).
 * Privacidade: o próprio user só vê os tratos onde ele é parte.
 */

import { useCallback, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  SafeAreaView,
  Dimensions,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

const { width: SCREEN_W } = Dimensions.get("window");
const MAX_W = Math.min(SCREEN_W, 560);

type TratoEntry = {
  id: string;
  match_id: string;
  other_user_id: string;
  other_user_name: string;
  i_was_requester: boolean;
  status: "pending" | "accepted" | "revoked";
  trato_version: string;
  content_hash: string | null;
  created_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  revoked_by_me: boolean;
  revoke_reason: string | null;
  biometric_confirmed: boolean;
  declaration_accepted: boolean;
};

const STATUS_META: Record<TratoEntry["status"], { label: string; color: string; bg: string; icon: any }> = {
  pending:  { label: "Pendente",  color: COLORS.warning, bg: COLORS.warningSurface, icon: "time-outline" },
  accepted: { label: "Selado",    color: COLORS.success, bg: COLORS.successSurface, icon: "shield-checkmark-outline" },
  revoked:  { label: "Revogado",  color: COLORS.error,   bg: COLORS.errorSurface,   icon: "close-circle-outline" },
};

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

export default function TratoHistory() {
  const router = useRouter();
  const [tratos, setTratos] = useState<TratoEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        setLoading(true);
        const { data, error } = await supabase.rpc("get_my_trato_history");
        if (cancelled) return;
        if (error || !data?.success) {
          setTratos([]);
        } else {
          setTratos((data.tratos ?? []) as TratoEntry[]);
        }
        setLoading(false);
      })();
      return () => { cancelled = true; };
    }, [])
  );

  return (
    <SafeAreaView style={styles.root}>
      {/* ── Header ── */}
      <View style={styles.headerOuter}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={24} color={COLORS.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Histórico de Tratos</Text>
            <Text style={styles.headerSub}>LGPD Art. 18 II — Direito ao acesso</Text>
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={COLORS.primary} size="large" />
          </View>
        ) : tratos.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="document-text-outline" size={56} color={COLORS.textDisabled} />
            <Text style={styles.emptyTitle}>Sem tratos ainda</Text>
            <Text style={styles.emptyHint}>
              Quando você selar O Trato com alguém, o registro aparece aqui — imutável,
              criptograficamente verificável (SHA-256) e protegido pelo Marco Civil + LGPD.
            </Text>
          </View>
        ) : (
          <View style={styles.list}>
            {tratos.map((t) => (
              <TratoCard key={t.id} entry={t} />
            ))}
            <Text style={styles.footerNote}>
              ⚖️ Todos os registros acima são imutáveis e podem ser usados como prova de
              boa-fé em disputas legais (CPC Art. 369, Lei 14.063/2020, Marco Civil).
            </Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function TratoCard({ entry }: { entry: TratoEntry }) {
  const meta = STATUS_META[entry.status];

  return (
    <View style={styles.card}>
      {/* Header com nome + status badge */}
      <View style={styles.cardHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.role}>
            {entry.i_was_requester ? "Você propôs para" : "Convite recebido de"}
          </Text>
          <Text style={styles.otherName}>{entry.other_user_name}</Text>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: meta.bg, borderColor: meta.color + "55" }]}>
          <Ionicons name={meta.icon} size={12} color={meta.color} />
          <Text style={[styles.statusText, { color: meta.color }]}>{meta.label}</Text>
        </View>
      </View>

      <View style={styles.divider} />

      {/* Timeline */}
      <View style={styles.timeline}>
        <TimelineRow icon="paper-plane-outline" label="Proposto" value={formatDate(entry.created_at)} />
        {entry.accepted_at && (
          <TimelineRow
            icon="shield-checkmark-outline"
            label="Selado"
            value={formatDate(entry.accepted_at)}
            accent
          />
        )}
        {entry.revoked_at && (
          <TimelineRow
            icon="close-circle-outline"
            label={entry.revoked_by_me ? "Revogado por você" : "Revogado pela outra parte"}
            value={formatDate(entry.revoked_at)}
            danger
          />
        )}
      </View>

      {/* Prova de consentimento */}
      {entry.status === "accepted" || entry.status === "revoked" ? (
        <View style={styles.proofBox}>
          <Text style={styles.proofTitle}>Prova de consentimento</Text>
          <View style={styles.proofRow}>
            <Ionicons
              name={entry.biometric_confirmed ? "finger-print" : "checkbox-outline"}
              size={14}
              color={COLORS.primaryLight}
            />
            <Text style={styles.proofText}>
              {entry.biometric_confirmed
                ? "Confirmado por biometria (assinatura eletrônica avançada — Lei 14.063/2020)"
                : "Confirmado por declaração explícita de capacidade"}
            </Text>
          </View>
          <View style={styles.proofRow}>
            <Ionicons name="lock-closed" size={14} color={COLORS.textDisabled} />
            <Text style={[styles.proofText, { color: COLORS.textDisabled }]}>
              Versão {entry.trato_version} · Hash{" "}
              {entry.content_hash ? entry.content_hash.slice(0, 12) + "…" : "—"}
            </Text>
          </View>
          {entry.revoke_reason && (
            <View style={styles.proofRow}>
              <Ionicons name="chatbubble-ellipses-outline" size={14} color={COLORS.error} />
              <Text style={styles.proofText}>
                Motivo da revogação: {entry.revoke_reason}
              </Text>
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}

function TimelineRow({
  icon, label, value, accent, danger,
}: { icon: any; label: string; value: string; accent?: boolean; danger?: boolean }) {
  const color = danger ? COLORS.error : accent ? COLORS.success : COLORS.textSecondary;
  return (
    <View style={styles.timelineRow}>
      <Ionicons name={icon} size={15} color={color} />
      <Text style={[styles.timelineLabel, { color }]}>{label}</Text>
      <Text style={styles.timelineValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  center: { padding: SIZES.padding.xxl, alignItems: "center" },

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
    gap: 4,
  },
  backBtn: { padding: 6 },
  headerTitle: {
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },
  headerSub: {
    fontSize: 11,
    color: COLORS.textDisabled,
    marginTop: 1,
  },

  scroll: {
    alignItems: "center",
    paddingBottom: 40,
  },

  // ── Empty state ─────────────────────────────────────────────
  empty: {
    alignItems: "center",
    paddingHorizontal: SIZES.padding.lg,
    paddingVertical: SIZES.padding.xxl * 2,
    gap: SIZES.gap.md,
    maxWidth: MAX_W,
  },
  emptyTitle: {
    fontSize: SIZES.font.xl,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    marginTop: SIZES.gap.md,
  },
  emptyHint: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 21,
    maxWidth: 380,
  },

  // ── List ────────────────────────────────────────────────────
  list: {
    width: "100%",
    maxWidth: MAX_W,
    paddingHorizontal: SIZES.padding.md,
    paddingTop: SIZES.padding.md,
    gap: SIZES.gap.md,
  },

  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SIZES.padding.md,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.gap.sm,
  },
  role: {
    fontSize: 11,
    color: COLORS.textDisabled,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  otherName: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    marginTop: 1,
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  statusText: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },

  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.border,
    marginVertical: SIZES.padding.sm + 4,
  },

  timeline: { gap: 8 },
  timelineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  timelineLabel: {
    fontSize: SIZES.font.sm,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    minWidth: 90,
  },
  timelineValue: {
    flex: 1,
    fontSize: SIZES.font.sm - 1,
    color: COLORS.textSecondary,
    textAlign: "right",
  },

  proofBox: {
    marginTop: SIZES.padding.sm + 4,
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.md,
    padding: SIZES.padding.sm + 2,
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  proofTitle: {
    fontSize: 10,
    letterSpacing: 0.6,
    color: COLORS.textDisabled,
    textTransform: "uppercase",
    fontWeight: TYPOGRAPHY.weight.bold,
    marginBottom: 2,
  },
  proofRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
  },
  proofText: {
    flex: 1,
    fontSize: 11,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },

  footerNote: {
    fontSize: 11,
    color: COLORS.textDisabled,
    textAlign: "center",
    lineHeight: 17,
    paddingHorizontal: SIZES.padding.md,
    marginTop: SIZES.padding.md,
    fontStyle: "italic",
  },
});
