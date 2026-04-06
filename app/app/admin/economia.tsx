/**
 * Admin — Economia de Coins
 * Métricas de criação e queima de coins (faucets e sinks).
 */

import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

/* ─────────────────────────── types ─────────────────────────── */

type EconomyStats = {
  coins_created_today: number;
  coins_burned_today: number;
  net_today: number;
  coins_created_week: number;
  coins_burned_week: number;
  created_by_reason: Array<{ reason: string; total: number }>;
  burned_by_reason: Array<{ reason: string; total: number }>;
};

/* ─────────────────────────── component ─────────────────────── */

export default function AdminEconomia() {
  const [stats,      setStats]      = useState<EconomyStats | null>(null);
  const [loading,    setLoading]    = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const { data } = await supabase.rpc("admin_get_economy_stats");
    if (data) setStats(data as EconomyStats);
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

  if (!stats) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>Não foi possível carregar as métricas.</Text>
      </View>
    );
  }

  const netPositive = stats.net_today >= 0;
  const netColor    = netPositive ? COLORS.success : COLORS.error;
  const netPrefix   = netPositive ? "+" : "";

  const maxCreated = Math.max(...stats.created_by_reason.map((r) => r.total), 1);
  const maxBurned  = Math.max(...stats.burned_by_reason.map((r) => r.total), 1);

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
      <View style={styles.inner}>

        {/* ── Hoje ── */}
        <Text style={styles.sectionLabel}>Hoje</Text>
        <View style={styles.row3}>
          <StatCard
            label="Criadas Hoje"
            value={stats.coins_created_today}
            color={COLORS.success}
          />
          <StatCard
            label="Queimadas Hoje"
            value={stats.coins_burned_today}
            color={COLORS.error}
          />
          <StatCard
            label="Saldo Líquido"
            value={`${netPrefix}${stats.net_today}`}
            color={netColor}
          />
        </View>

        {/* ── Esta Semana ── */}
        <Text style={styles.sectionLabel}>Esta Semana</Text>
        <View style={styles.row2}>
          <StatCard
            label="Criadas"
            value={stats.coins_created_week}
            color={COLORS.success}
          />
          <StatCard
            label="Queimadas"
            value={stats.coins_burned_week}
            color={COLORS.error}
          />
        </View>

        {/* ── Faucets Hoje ── */}
        <Text style={styles.sectionLabel}>Faucets Hoje (por motivo)</Text>
        <View style={styles.barSection}>
          {stats.created_by_reason.length === 0 ? (
            <Text style={styles.emptyText}>Sem dados hoje.</Text>
          ) : (
            stats.created_by_reason.map((r) => (
              <BarRow
                key={r.reason}
                label={r.reason}
                value={r.total}
                max={maxCreated}
                color={COLORS.success}
              />
            ))
          )}
        </View>

        {/* ── Sinks Hoje ── */}
        <Text style={styles.sectionLabel}>Sinks Hoje (por motivo)</Text>
        <View style={styles.barSection}>
          {stats.burned_by_reason.length === 0 ? (
            <Text style={styles.emptyText}>Sem dados hoje.</Text>
          ) : (
            stats.burned_by_reason.map((r) => (
              <BarRow
                key={r.reason}
                label={r.reason}
                value={r.total}
                max={maxBurned}
                color={COLORS.error}
              />
            ))
          )}
        </View>

      </View>
    </ScrollView>
  );
}

/* ─────────────────────────── sub-components ─────────────────── */

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: number | string;
  color: string;
}) {
  return (
    <View style={styles.card}>
      <Text style={[styles.cardValue, { color }]}>{value}</Text>
      <Text style={styles.cardLabel}>{label}</Text>
    </View>
  );
}

function BarRow({
  label,
  value,
  max,
  color,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
}) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  return (
    <View style={styles.barRow}>
      <Text style={styles.barLabel} numberOfLines={1}>{label}</Text>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: color }]} />
      </View>
      <Text style={[styles.barValue, { color }]}>{value}</Text>
    </View>
  );
}

/* ─────────────────────────── styles ─────────────────────────── */

const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: COLORS.background },
  scroll: { padding: SIZES.padding.md, paddingBottom: 48 },
  inner:  { maxWidth: 720, width: "100%", alignSelf: "center" },
  center: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: COLORS.background },
  errorText: { color: COLORS.textSecondary, fontSize: SIZES.font.sm },

  sectionLabel: {
    fontSize: SIZES.font.xs,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textSecondary,
    textTransform: "uppercase",
    letterSpacing: TYPOGRAPHY.letterSpacing.wider,
    marginTop: SIZES.padding.md,
    marginBottom: SIZES.gap.sm,
  },

  row3: {
    flexDirection: "row",
    gap: SIZES.gap.sm,
  },
  row2: {
    flexDirection: "row",
    gap: SIZES.gap.sm,
  },

  card: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SIZES.padding.md,
    alignItems: "center",
    gap: 4,
  },
  cardValue: {
    fontSize: SIZES.font.xl,
    fontWeight: TYPOGRAPHY.weight.extraBold,
  },
  cardLabel: {
    fontSize: SIZES.font.xs,
    color: COLORS.textSecondary,
    textAlign: "center",
  },

  barSection: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SIZES.padding.md,
    gap: SIZES.gap.sm,
  },
  barRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.gap.sm,
  },
  barLabel: {
    width: 120,
    fontSize: SIZES.font.xs,
    color: COLORS.textSecondary,
  },
  barTrack: {
    flex: 1,
    height: 8,
    backgroundColor: COLORS.border,
    borderRadius: 4,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 4,
  },
  barValue: {
    width: 40,
    fontSize: SIZES.font.xs,
    fontWeight: TYPOGRAPHY.weight.bold,
    textAlign: "right",
  },

  emptyText: {
    fontSize: SIZES.font.sm,
    color: COLORS.textDisabled,
    textAlign: "center",
    paddingVertical: 8,
  },
});
