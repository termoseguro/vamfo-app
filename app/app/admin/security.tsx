/**
 * Admin — Segurança
 * Lista de reports abertos + contestações de tag.
 * Ações: resolver (warn/ban) ou dispensar cada report.
 */

import { useCallback, useEffect, useState } from "react";
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity,
  ActivityIndicator, RefreshControl, Alert,
} from "react-native";
import { useRouter } from "expo-router";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

/* ─────────────────────────── types ─────────────────────────── */

type Report = {
  id: string;
  created_at: string;
  reason: string;
  status: string;
  reporter_id: string;
  reporter_name: string;
  reported_id: string;
  reported_name: string;
  reported_is_shadowbanned: boolean;
  reported_open_reports: number;
  details: string | null;
};

type TagContest = {
  id: string;
  created_at: string;
  status: string;
  user_id: string;
  user_name: string;
  tag_label: string;
  reason: string;
};

type TratoDispute = {
  id: string;
  created_at: string;
  status: string;
  reason: string;
  description: string | null;
  admin_note: string | null;
  trato_id: string;
  trato_status: string;
  reporter_id: string;
  reporter_name: string;
  reported_id: string;
  reported_name: string;
};

/* ─────────────────────────── constants ─────────────────────── */

const REASON_LABELS: Record<string, string> = {
  harassment:        "Assédio",
  fake_profile:      "Perfil Falso",
  inappropriate:     "Conteúdo Impróprio",
  spam:              "Spam",
  underage:          "Menor de Idade",
  other:             "Outro",
};

const DISPUTE_REASON_LABELS: Record<string, string> = {
  breach_of_agreement: "Quebra de Acordo",
  harassment:          "Assédio",
  coercion:            "Coerção",
  no_show:             "No-Show",
  other:               "Outro",
};

const STATUS_FILTERS = [
  { key: "open",     label: "Abertos"    },
  { key: "resolved", label: "Resolvidos" },
  { key: "all",      label: "Todos"      },
];

/* ─────────────────────────── component ─────────────────────── */

export default function AdminSecurity() {
  const router = useRouter();

  const [reports,      setReports]      = useState<Report[]>([]);
  const [contests,     setContests]     = useState<TagContest[]>([]);
  const [disputes,     setDisputes]     = useState<TratoDispute[]>([]);
  const [tab,          setTab]          = useState<"reports" | "contests" | "tribunal">("reports");
  const [statusFilter, setStatusFilter] = useState("open");
  const [loading,      setLoading]      = useState(true);
  const [refreshing,   setRefreshing]   = useState(false);
  const [resolving,    setResolving]    = useState<string | null>(null);

  /* ── load ── */
  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);

    if (tab === "reports") {
      const { data } = await supabase.rpc("admin_get_reports", {
        p_status: statusFilter,
        p_limit: 50,
      });
      setReports((data as Report[]) ?? []);
    } else if (tab === "contests") {
      const { data } = await supabase.rpc("admin_get_tag_contests", {
        p_status: statusFilter,
        p_limit: 50,
      });
      setContests((data as TagContest[]) ?? []);
    } else if (tab === "tribunal") {
      const { data } = await supabase.rpc("admin_get_trato_disputes", {
        p_status: statusFilter,
        p_limit: 50,
      });
      setDisputes((data as TratoDispute[]) ?? []);
    }

    setLoading(false);
    setRefreshing(false);
  }, [tab, statusFilter]);

  useEffect(() => { load(); }, [tab, statusFilter]);

  /* ── resolve report ── */
  const resolveReport = useCallback((report: Report) => {
    Alert.alert(
      "Resolver Report",
      `Report contra ${report.reported_name}\nMotivo: ${REASON_LABELS[report.reason] ?? report.reason}`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Dispensar",
          onPress: () => doResolve(report.id, "dismissed"),
        },
        {
          text: "Avisar Usuário",
          onPress: () => doResolve(report.id, "warned"),
        },
        {
          text: "Banir Usuário",
          style: "destructive",
          onPress: () => {
            Alert.alert(
              "Confirmar Shadowban",
              `Banir ${report.reported_name}? Isso vai ativar o shadowban.`,
              [
                { text: "Cancelar", style: "cancel" },
                { text: "Banir", style: "destructive", onPress: () => doResolve(report.id, "banned") },
              ]
            );
          },
        },
      ]
    );
  }, []);

  const doResolve = async (reportId: string, action: string) => {
    setResolving(reportId);
    const { error } = await supabase.rpc("admin_resolve_report", {
      p_report_id: reportId,
      p_action: action,
    });
    setResolving(null);
    if (error) {
      Alert.alert("Erro", error.message);
    } else {
      load(true);
    }
  };

  /* ── resolve tag contest ── */
  const resolveContest = useCallback((contest: TagContest) => {
    Alert.alert(
      "Contestação de Tag",
      `${contest.user_name} contesta a tag "${contest.tag_label}"\nMotivo: ${contest.reason}`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Manter Tag",
          onPress: () => doResolveContest(contest.id, "rejected"),
        },
        {
          text: "Remover Tag",
          style: "destructive",
          onPress: () => doResolveContest(contest.id, "approved"),
        },
      ]
    );
  }, []);

  const doResolveContest = async (contestId: string, action: string) => {
    setResolving(contestId);
    const { error } = await supabase.rpc("admin_resolve_tag_contest", {
      p_contest_id: contestId,
      p_action: action,
    });
    setResolving(null);
    if (error) {
      Alert.alert("Erro", error.message);
    } else {
      load(true);
    }
  };

  /* ── resolve trato dispute ── */
  const resolveDispute = useCallback((d: TratoDispute) => {
    Alert.alert(
      "Resolver Disputa",
      `${d.reporter_name} acusou ${d.reported_name}\nMotivo: ${DISPUTE_REASON_LABELS[d.reason] ?? d.reason}`,
      [
        { text: "Cancelar", style: "cancel" },
        { text: "Dispensar", onPress: () => doResolveDispute(d.id, "dismissed") },
        { text: "Resolver", style: "destructive", onPress: () => doResolveDispute(d.id, "resolved") },
      ]
    );
  }, []);

  const doResolveDispute = async (disputeId: string, action: string) => {
    setResolving(disputeId);
    const { error } = await supabase.rpc("admin_resolve_trato_dispute", {
      p_dispute_id: disputeId,
      p_action: action,
    });
    setResolving(null);
    if (error) {
      Alert.alert("Erro", error.message);
    } else {
      load(true);
    }
  };

  /* ── render report row ── */
  const renderReport = useCallback(({ item: r }: { item: Report }) => {
    const isResolving = resolving === r.id;
    const reasonLabel = REASON_LABELS[r.reason] ?? r.reason;
    const age = formatAge(r.created_at);

    return (
      <View style={[styles.card, r.reported_is_shadowbanned && styles.cardBanned]}>
        {/* Header */}
        <View style={styles.cardHeader}>
          <View style={styles.reasonBadge}>
            <Text style={styles.reasonText}>{reasonLabel}</Text>
          </View>
          <Text style={styles.cardAge}>{age}</Text>
          {r.status !== "open" && (
            <View style={[styles.statusBadge, r.status === "resolved" && styles.statusResolved]}>
              <Text style={styles.statusBadgeText}>{r.status.toUpperCase()}</Text>
            </View>
          )}
        </View>

        {/* Parties */}
        <View style={styles.parties}>
          <View style={styles.party}>
            <Text style={styles.partyRole}>Denunciante</Text>
            <TouchableOpacity onPress={() => router.push(`/admin/user/${r.reporter_id}` as any)}>
              <Text style={styles.partyName}>{r.reporter_name} ›</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.partySep}>→</Text>
          <View style={styles.party}>
            <Text style={styles.partyRole}>Denunciado</Text>
            <TouchableOpacity onPress={() => router.push(`/admin/user/${r.reported_id}` as any)}>
              <Text style={[styles.partyName, styles.partyNameDanger]}>{r.reported_name} ›</Text>
            </TouchableOpacity>
            {r.reported_is_shadowbanned && (
              <Text style={styles.partyBanned}>BANIDO</Text>
            )}
            {r.reported_open_reports > 1 && (
              <Text style={styles.partyReports}>⚠️ {r.reported_open_reports} reports</Text>
            )}
          </View>
        </View>

        {/* Details */}
        {!!r.details && (
          <Text style={styles.details} numberOfLines={3}>{r.details}</Text>
        )}

        {/* Actions */}
        {r.status === "open" && (
          <View style={styles.actions}>
            {isResolving ? (
              <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 4 }} />
            ) : (
              <>
                <TouchableOpacity
                  style={styles.actionDismiss}
                  onPress={() => doResolve(r.id, "dismissed")}
                >
                  <Text style={styles.actionDismissText}>Dispensar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.actionWarn}
                  onPress={() => doResolve(r.id, "warned")}
                >
                  <Text style={styles.actionWarnText}>Avisar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.actionBan}
                  onPress={() => resolveReport(r)}
                >
                  <Text style={styles.actionBanText}>Banir</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}
      </View>
    );
  }, [resolving]);

  /* ── render contest row ── */
  const renderContest = useCallback(({ item: c }: { item: TagContest }) => {
    const isResolving = resolving === c.id;
    const age = formatAge(c.created_at);

    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.tagBadge}>
            <Text style={styles.tagBadgeText}>{c.tag_label}</Text>
          </View>
          <Text style={styles.cardAge}>{age}</Text>
          {c.status !== "pending" && (
            <View style={[styles.statusBadge, c.status === "approved" && styles.statusResolved]}>
              <Text style={styles.statusBadgeText}>{c.status.toUpperCase()}</Text>
            </View>
          )}
        </View>

        <TouchableOpacity onPress={() => router.push(`/admin/user/${c.user_id}` as any)}>
          <Text style={styles.contestUser}>{c.user_name} ›</Text>
        </TouchableOpacity>
        <Text style={styles.details} numberOfLines={3}>{c.reason}</Text>

        {c.status === "pending" && (
          <View style={styles.actions}>
            {isResolving ? (
              <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 4 }} />
            ) : (
              <>
                <TouchableOpacity
                  style={styles.actionDismiss}
                  onPress={() => doResolveContest(c.id, "rejected")}
                >
                  <Text style={styles.actionDismissText}>Manter Tag</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.actionBan}
                  onPress={() => resolveContest(c)}
                >
                  <Text style={styles.actionBanText}>Remover Tag</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}
      </View>
    );
  }, [resolving]);

  /* ── render dispute row ── */
  const renderDispute = useCallback(({ item: d }: { item: TratoDispute }) => {
    const isResolving = resolving === d.id;
    const age = formatAge(d.created_at);
    const reasonLabel = DISPUTE_REASON_LABELS[d.reason] ?? d.reason;

    return (
      <View style={[styles.card, d.status === "resolved" && { opacity: 0.7 }]}>
        <View style={styles.cardHeader}>
          <View style={[styles.reasonBadge, { backgroundColor: "#7C3AED22" }]}>
            <Text style={[styles.reasonText, { color: "#A78BFA" }]}>{reasonLabel}</Text>
          </View>
          <Text style={styles.cardAge}>{age}</Text>
          {d.status !== "open" && (
            <View style={[styles.statusBadge, d.status === "resolved" && styles.statusResolved]}>
              <Text style={styles.statusBadgeText}>{d.status.toUpperCase()}</Text>
            </View>
          )}
        </View>

        <View style={styles.parties}>
          <View style={styles.party}>
            <Text style={styles.partyRole}>Reclamante</Text>
            <TouchableOpacity onPress={() => router.push(`/admin/user/${d.reporter_id}` as any)}>
              <Text style={styles.partyName}>{d.reporter_name} ›</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.partySep}>⚖️</Text>
          <View style={styles.party}>
            <Text style={styles.partyRole}>Acusado</Text>
            <TouchableOpacity onPress={() => router.push(`/admin/user/${d.reported_id}` as any)}>
              <Text style={[styles.partyName, styles.partyNameDanger]}>{d.reported_name} ›</Text>
            </TouchableOpacity>
          </View>
        </View>

        {!!d.description && (
          <Text style={styles.details} numberOfLines={3}>{d.description}</Text>
        )}

        {d.status === "open" && (
          <View style={styles.actions}>
            {isResolving ? (
              <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 4 }} />
            ) : (
              <>
                <TouchableOpacity
                  style={styles.actionDismiss}
                  onPress={() => doResolveDispute(d.id, "dismissed")}
                >
                  <Text style={styles.actionDismissText}>Dispensar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.actionBan}
                  onPress={() => resolveDispute(d)}
                >
                  <Text style={styles.actionBanText}>Resolver</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}
      </View>
    );
  }, [resolving]);

  /* ── render ── */
  const data = tab === "reports" ? reports : tab === "contests" ? contests : disputes;
  const renderItem = tab === "reports"
    ? (p: any) => renderReport(p)
    : tab === "contests"
    ? (p: any) => renderContest(p)
    : (p: any) => renderDispute(p);

  return (
    <View style={styles.root}>
      {/* ── Tabs ── */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tabBtn, tab === "reports" && styles.tabBtnActive]}
          onPress={() => { setTab("reports"); setStatusFilter("open"); }}
        >
          <Text style={[styles.tabBtnText, tab === "reports" && styles.tabBtnTextActive]}>
            Reports
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, tab === "contests" && styles.tabBtnActive]}
          onPress={() => { setTab("contests"); setStatusFilter("open"); }}
        >
          <Text style={[styles.tabBtnText, tab === "contests" && styles.tabBtnTextActive]}>
            Contestações
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, tab === "tribunal" && styles.tabBtnActive]}
          onPress={() => { setTab("tribunal" as any); setStatusFilter("open"); }}
        >
          <Text style={[styles.tabBtnText, tab === "tribunal" && styles.tabBtnTextActive]}>
            Tribunal
          </Text>
        </TouchableOpacity>
      </View>

      {/* ── Status filter ── */}
      <View style={styles.filterRow}>
        {STATUS_FILTERS.map((f) => (
          <TouchableOpacity
            key={f.key}
            style={[styles.chip, statusFilter === f.key && styles.chipActive]}
            onPress={() => setStatusFilter(f.key)}
          >
            <Text style={[styles.chipText, statusFilter === f.key && styles.chipTextActive]}>
              {f.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* ── List ── */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.primary} />
        </View>
      ) : (
        <FlatList
          data={data as any[]}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); load(true); }}
              tintColor={COLORS.primary}
            />
          }
          ListEmptyComponent={
            <Text style={styles.empty}>
              {tab === "reports" ? "Nenhum report encontrado." : tab === "contests" ? "Nenhuma contestação encontrada." : "Nenhuma disputa encontrada."}
            </Text>
          }
          ItemSeparatorComponent={() => <View style={{ height: SIZES.gap.sm }} />}
        />
      )}
    </View>
  );
}

/* ─────────────────────────── helpers ─────────────────────────── */

function formatAge(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins  = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days  = Math.floor(diff / 86400000);
  if (days  > 0) return `${days}d atrás`;
  if (hours > 0) return `${hours}h atrás`;
  return `${mins}m atrás`;
}

/* ─────────────────────────── styles ─────────────────────────── */

const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, justifyContent: "center", alignItems: "center", paddingTop: 40 },
  list:   { padding: SIZES.padding.md, paddingBottom: 48 },
  empty:  { textAlign: "center", color: COLORS.textSecondary, marginTop: 48, fontSize: SIZES.font.sm },

  tabRow: {
    flexDirection: "row",
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 12,
    alignItems: "center",
  },
  tabBtnActive: {
    borderBottomWidth: 2,
    borderBottomColor: COLORS.primary,
  },
  tabBtnText: {
    fontSize: SIZES.font.sm,
    fontWeight: TYPOGRAPHY.weight.medium,
    color: COLORS.textSecondary,
  },
  tabBtnTextActive: {
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.bold,
  },

  filterRow: {
    flexDirection: "row",
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: SIZES.padding.sm,
    paddingVertical: SIZES.padding.xs,
    gap: SIZES.gap.xs,
  },
  chip: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 12,
    paddingVertical: 4,
    backgroundColor: COLORS.background,
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: SIZES.font.xs, color: COLORS.textSecondary, fontWeight: TYPOGRAPHY.weight.medium },
  chipTextActive: { color: "#FFF", fontWeight: TYPOGRAPHY.weight.bold },

  /* card */
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SIZES.padding.md,
  },
  cardBanned: {
    borderColor: COLORS.error + "44",
    backgroundColor: COLORS.errorSurface,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.gap.xs,
    marginBottom: SIZES.gap.sm,
    flexWrap: "wrap",
  },
  cardAge: {
    fontSize: 10,
    color: COLORS.textDisabled,
    marginLeft: "auto",
  },

  reasonBadge: {
    backgroundColor: COLORS.warningSurface,
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  reasonText: {
    fontSize: 10,
    color: COLORS.warning,
    fontWeight: TYPOGRAPHY.weight.bold,
  },

  tagBadge: {
    backgroundColor: COLORS.primarySurface ?? COLORS.surface,
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: COLORS.primary + "55",
  },
  tagBadgeText: {
    fontSize: 10,
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.bold,
  },

  statusBadge: {
    backgroundColor: COLORS.surfaceHigh,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  statusResolved: { backgroundColor: COLORS.successSurface ?? COLORS.surface },
  statusBadgeText: {
    fontSize: 9,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.extraBold,
  },

  parties: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.gap.sm,
    marginBottom: SIZES.gap.sm,
  },
  party:       { flex: 1 },
  partyRole:   { fontSize: 9, color: COLORS.textDisabled, textTransform: "uppercase", letterSpacing: 0.5 },
  partyName:   { fontSize: SIZES.font.sm, color: COLORS.text, fontWeight: TYPOGRAPHY.weight.semiBold, marginTop: 1 },
  partyNameDanger: { color: COLORS.error },
  partyBanned: { fontSize: 9, color: COLORS.error, fontWeight: TYPOGRAPHY.weight.bold, marginTop: 2 },
  partyReports:{ fontSize: 9, color: COLORS.warning, marginTop: 2 },
  partySep:    { fontSize: 18, color: COLORS.textDisabled },

  contestUser: {
    fontSize: SIZES.font.sm,
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    marginBottom: SIZES.gap.xs,
  },

  details: {
    fontSize: SIZES.font.xs,
    color: COLORS.textSecondary,
    fontStyle: "italic",
    marginBottom: SIZES.gap.sm,
    lineHeight: 18,
  },

  actions: {
    flexDirection: "row",
    gap: SIZES.gap.sm,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SIZES.gap.sm,
  },
  actionDismiss: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.sm,
    paddingVertical: 7,
    alignItems: "center",
  },
  actionDismissText: {
    fontSize: SIZES.font.xs,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
  actionWarn: {
    flex: 1,
    backgroundColor: COLORS.warningSurface,
    borderRadius: SIZES.radius.sm,
    paddingVertical: 7,
    alignItems: "center",
  },
  actionWarnText: {
    fontSize: SIZES.font.xs,
    color: COLORS.warning,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  actionBan: {
    flex: 1,
    backgroundColor: COLORS.errorSurface,
    borderRadius: SIZES.radius.sm,
    paddingVertical: 7,
    alignItems: "center",
  },
  actionBanText: {
    fontSize: SIZES.font.xs,
    color: COLORS.error,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
});
