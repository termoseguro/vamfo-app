/**
 * Admin — Dashboard
 * Métricas em tempo real do app.
 */

import { useEffect, useState, useCallback } from "react";
import {
  View, Text, StyleSheet, ScrollView,
  TouchableOpacity, ActivityIndicator, RefreshControl, Alert,
} from "react-native";
import { useRouter } from "expo-router";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

type Stats = {
  total_users: number;
  verified_users: number;
  pending_verification: number;
  shadowbanned: number;
  open_reports: number;
  pending_tag_contests: number;
  new_users_today: number;
  new_users_week: number;
  total_coins_circulation: number;
  active_subscriptions: number;
  super_plan_count: number;
  max_plan_count: number;
};

type StatCardProps = {
  label: string;
  value: string | number;
  sub?: string;
  accent?: string;
  onPress?: () => void;
  alert?: boolean;
};

function StatCard({ label, value, sub, accent, onPress, alert }: StatCardProps) {
  const color = alert ? COLORS.error : (accent ?? COLORS.primary);
  return (
    <TouchableOpacity
      style={[styles.card, alert && styles.cardAlert]}
      onPress={onPress}
      disabled={!onPress}
      activeOpacity={onPress ? 0.75 : 1}
    >
      <Text style={[styles.cardValue, { color }]}>{value}</Text>
      <Text style={styles.cardLabel}>{label}</Text>
      {sub && <Text style={styles.cardSub}>{sub}</Text>}
    </TouchableOpacity>
  );
}

export default function AdminDashboard() {
  const router = useRouter();
  const [stats,     setStats]     = useState<Stats | null>(null);
  const [loading,   setLoading]   = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const { data, error } = await supabase.rpc("admin_get_dashboard_stats");
    if (error) Alert.alert("Erro no dashboard", error.message);
    if (data) setStats(data as Stats);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { load(); }, []);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={COLORS.primary} size="large" />
      </View>
    );
  }

  const s = stats!;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.scroll}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => { setRefreshing(true); load(true); }}
          tintColor={COLORS.primary}
        />
      }
    >
      {/* ── Alertas ── */}
      {(s.open_reports > 0 || s.pending_verification > 0 || s.pending_tag_contests > 0) && (
        <View style={styles.alertsSection}>
          <Text style={styles.sectionTitle}>⚠️  Requer Atenção</Text>
          <View style={styles.row}>
            {s.pending_verification > 0 && (
              <StatCard
                label="Verificações Pendentes"
                value={s.pending_verification}
                alert
                onPress={() => router.push("/admin/verification")}
              />
            )}
            {s.open_reports > 0 && (
              <StatCard
                label="Reports Abertos"
                value={s.open_reports}
                alert
                onPress={() => router.push("/admin/security")}
              />
            )}
            {s.pending_tag_contests > 0 && (
              <StatCard
                label="Contestações de Tag"
                value={s.pending_tag_contests}
                alert
                onPress={() => router.push("/admin/security")}
              />
            )}
          </View>
        </View>
      )}

      {/* ── Usuários ── */}
      <Text style={styles.sectionTitle}>👥  Usuários</Text>
      <View style={styles.row}>
        <StatCard label="Total" value={s.total_users} />
        <StatCard label="Verificados" value={s.verified_users} accent={COLORS.success} />
        <StatCard label="Shadowban" value={s.shadowbanned} accent={COLORS.warning} />
      </View>
      <View style={styles.row}>
        <StatCard label="Novos Hoje" value={s.new_users_today} sub="últimas 24h" />
        <StatCard label="Novos na Semana" value={s.new_users_week} sub="últimos 7 dias" />
      </View>

      {/* ── Monetização ── */}
      <Text style={[styles.sectionTitle, { marginTop: SIZES.padding.lg }]}>
        💰  Monetização
      </Text>
      <View style={styles.row}>
        <StatCard
          label="Assinaturas Ativas"
          value={s.active_subscriptions}
          accent={COLORS.primaryLight}
        />
        <StatCard label="Plano Super" value={s.super_plan_count} accent="#A78BFA" />
        <StatCard label="Plano Max"   value={s.max_plan_count}   accent="#FCD34D" />
      </View>
      <View style={styles.row}>
        <StatCard
          label="Coins em Circulação"
          value={s.total_coins_circulation.toLocaleString("pt-BR")}
          sub="total em carteiras"
          accent="#B45309"
        />
      </View>

      {/* ── Atalhos ── */}
      <Text style={[styles.sectionTitle, { marginTop: SIZES.padding.lg }]}>
        🔗  Atalhos
      </Text>
      <View style={styles.shortcutsGrid}>
        {[
          { label: "Ver Todos os Usuários", route: "/admin/users" },
          { label: "Fila de Verificação",   route: "/admin/verification" },
          { label: "Reports de Segurança",  route: "/admin/security" },
          { label: "Buscar Usuário",         route: "/admin/users" },
        ].map((s) => (
          <TouchableOpacity
            key={s.label}
            style={styles.shortcut}
            onPress={() => router.push(s.route as any)}
            activeOpacity={0.75}
          >
            <Text style={styles.shortcutText}>{s.label} →</Text>
          </TouchableOpacity>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: COLORS.background },
  scroll: { padding: SIZES.padding.md, paddingBottom: 48 },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },

  sectionTitle: {
    fontSize: SIZES.font.xs,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textSecondary,
    textTransform: "uppercase",
    letterSpacing: TYPOGRAPHY.letterSpacing.wider,
    marginBottom: SIZES.gap.sm,
    marginTop: SIZES.padding.sm,
  },

  alertsSection: { marginBottom: SIZES.padding.md },

  row: {
    flexDirection: "row",
    gap: SIZES.gap.sm,
    marginBottom: SIZES.gap.sm,
  },

  card: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SIZES.padding.md,
    minHeight: 72,
    justifyContent: "center",
  },
  cardAlert: {
    borderColor: COLORS.error + "55",
    backgroundColor: COLORS.errorSurface,
  },
  cardValue: {
    fontSize: SIZES.font.xxl,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.primary,
  },
  cardLabel: {
    fontSize: SIZES.font.xs,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.medium,
    marginTop: 2,
  },
  cardSub: {
    fontSize: 9,
    color: COLORS.textDisabled,
    marginTop: 2,
  },

  shortcutsGrid: {
    gap: SIZES.gap.sm,
  },
  shortcut: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SIZES.padding.md,
  },
  shortcutText: {
    fontSize: SIZES.font.sm,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
});
