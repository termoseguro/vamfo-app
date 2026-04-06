/**
 * Admin — ResenhIA
 * Métricas de uso da IA no app (mensagens, respostas, top consumidores).
 */

import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { useRouter } from "expo-router";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

/* ─────────────────────────── types ─────────────────────────── */

type AIStats = {
  messages_today: number;
  ai_responses_today: number;
  messages_week: number;
  active_chats_today: number;
  top_consumers_24h: Array<{
    user_id: string;
    user_name: string;
    message_count: number;
  }>;
};

/* ─────────────────────────── component ─────────────────────── */

export default function AdminResenhIA() {
  const router = useRouter();

  const [stats,      setStats]      = useState<AIStats | null>(null);
  const [loading,    setLoading]    = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const { data } = await supabase.rpc("admin_get_ai_stats");
    if (data) setStats(data as AIStats);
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

        {/* ── Atividade de IA — grid 2x2 ── */}
        <Text style={styles.sectionLabel}>Atividade de IA</Text>
        <View style={styles.grid}>
          <StatCard label="Mensagens Hoje"   value={stats.messages_today}      color={COLORS.primary} />
          <StatCard label="Respostas da IA"  value={stats.ai_responses_today}  color="#A78BFA" />
          <StatCard label="Chats Ativos"     value={stats.active_chats_today}  color={COLORS.primary} />
          <StatCard label="Mensagens Semana" value={stats.messages_week}        color={COLORS.secondary} />
        </View>

        {/* ── Top consumidores 24h ── */}
        <Text style={styles.sectionLabel}>Top Consumidores 24h</Text>
        <View style={styles.listContainer}>
          {stats.top_consumers_24h.length === 0 ? (
            <Text style={styles.emptyText}>Sem atividade hoje.</Text>
          ) : (
            <FlatList
              data={stats.top_consumers_24h}
              keyExtractor={(item) => item.user_id}
              scrollEnabled={false}
              renderItem={({ item, index }) => (
                <TouchableOpacity
                  style={styles.consumerRow}
                  onPress={() => router.push(`/admin/user/${item.user_id}` as any)}
                  activeOpacity={0.7}
                >
                  <View style={styles.rankBadge}>
                    <Text style={styles.rankText}>{index + 1}º</Text>
                  </View>
                  <Text style={styles.consumerName} numberOfLines={1}>
                    {item.user_name}
                  </Text>
                  <Text style={styles.consumerCount}>{item.message_count} msg</Text>
                  <Text style={styles.consumerChevron}>›</Text>
                </TouchableOpacity>
              )}
              ItemSeparatorComponent={() => (
                <View style={{ height: 1, backgroundColor: COLORS.border }} />
              )}
            />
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
  value: number;
  color: string;
}) {
  return (
    <View style={styles.card}>
      <Text style={[styles.cardValue, { color }]}>{value}</Text>
      <Text style={styles.cardLabel}>{label}</Text>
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

  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SIZES.gap.sm,
  },

  card: {
    width: "48%",
    flexGrow: 1,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SIZES.padding.md,
    alignItems: "center",
    gap: 4,
  },
  cardValue: {
    fontSize: SIZES.font.xxl ?? 28,
    fontWeight: TYPOGRAPHY.weight.extraBold,
  },
  cardLabel: {
    fontSize: SIZES.font.xs,
    color: COLORS.textSecondary,
    textAlign: "center",
  },

  listContainer: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  consumerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.gap.sm,
    paddingHorizontal: SIZES.padding.md,
    paddingVertical: 12,
  },
  rankBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.primarySurface ?? COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  rankText: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.primary,
  },
  consumerName: {
    flex: 1,
    fontSize: SIZES.font.sm,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
  },
  consumerCount: {
    fontSize: SIZES.font.xs,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: "#A78BFA",
  },
  consumerChevron: {
    fontSize: 18,
    color: COLORS.textDisabled,
    marginLeft: 4,
  },
  emptyText: {
    fontSize: SIZES.font.sm,
    color: COLORS.textDisabled,
    textAlign: "center",
    paddingVertical: 24,
  },
});
