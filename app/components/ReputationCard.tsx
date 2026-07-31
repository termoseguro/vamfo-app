/**
 * ReputationCard — Apple Activity Rings + Distribuição + Top Tags
 *
 * Cartão visual de reputação agregada pra ser usado no perfil
 * (próprio ou de outro user). Consome o output da RPC
 * get_profile_reputation (migration 052).
 *
 * Design:
 *  • 4 anéis concêntricos SVG (educação/segurança/fidelidade/vibe)
 *  • Nota geral grande no centro
 *  • Histograma de notas (1-5)
 *  • Top 5 hashtags positivas (chips verdes)
 *  • Top 3 hashtags alert (chips vermelhos, só se ≥ 3 reviews concordando)
 *  • Empty state com "Sem reviews suficientes ainda"
 *
 * LULU PRINCIPLE: tags com count < 3 NÃO aparecem (já filtrado na RPC).
 */

import { useEffect, useState } from "react";
import { View, Text, StyleSheet, ActivityIndicator } from "react-native";
import Svg, { Circle, G } from "react-native-svg";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";

// ─── Anéis: cor + label + chave da RPC ──────────────────────────
const RINGS = [
  { key: "educacao",   label: "Educação",    color: "#3B82F6", icon: "happy-outline"            },
  { key: "seguranca",  label: "Segurança",   color: "#22C55E", icon: "shield-checkmark-outline" },
  { key: "fidelidade", label: "Fotos",       color: "#F59E0B", icon: "camera-outline"           },
  { key: "vibe",       label: "Vibe",        color: "#C2697A", icon: "sparkles-outline"         },
] as const;

type RingKey = typeof RINGS[number]["key"];

type Reputation = {
  total_reviews:    number;
  avg_overall:      number | null;
  rings:            Record<RingKey, number | null>;
  distribution:     Record<string, number>;
  top_positives:    Array<{ tag: string; count: number }>;
  top_alerts:       Array<{ tag: string; count: number }>;
  has_min_reviews:  boolean;
};

export type ReputationCardProps = {
  userId: string;
  isOwnProfile?: boolean;
};

export default function ReputationCard({ userId, isOwnProfile }: ReputationCardProps) {
  const [rep, setRep] = useState<Reputation | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase.rpc("get_profile_reputation", {
        p_user_id: userId,
      });
      if (cancelled) return;
      if (error || !data) {
        setRep(null);
      } else {
        setRep(data as Reputation);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [userId]);

  if (loading) {
    return (
      <View style={[styles.card, styles.cardLoading]}>
        <ActivityIndicator color={COLORS.primary} />
      </View>
    );
  }

  // ── Empty state: < 3 reviews ──
  if (!rep || !rep.has_min_reviews) {
    return (
      <View style={styles.card}>
        <View style={styles.emptyWrap}>
          <View style={styles.emptyIconCircle}>
            <Ionicons name="star-outline" size={28} color={COLORS.textDisabled} />
          </View>
          <Text style={styles.emptyTitle}>
            {isOwnProfile ? "Construa sua reputação" : "Sem reviews suficientes ainda"}
          </Text>
          <Text style={styles.emptyHint}>
            {isOwnProfile
              ? "A partir de 3 reviews recebidas, suas notas e hashtags aparecem aqui."
              : "Reviews só aparecem quando ≥ 3 pessoas concordam — pra evitar exposição injusta."}
          </Text>
          {(rep?.total_reviews ?? 0) > 0 && (
            <Text style={styles.emptyCount}>
              {rep!.total_reviews} {rep!.total_reviews === 1 ? "review recebida" : "reviews recebidas"} até agora
            </Text>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      {/* ── Header ── */}
      <View style={styles.header}>
        <Text style={styles.title}>Reputação</Text>
        <View style={styles.totalPill}>
          <Ionicons name="people" size={11} color={COLORS.textSecondary} />
          <Text style={styles.totalText}>
            {rep.total_reviews} {rep.total_reviews === 1 ? "review" : "reviews"}
          </Text>
        </View>
      </View>

      {/* ── Activity Rings ── */}
      <View style={styles.ringsSection}>
        <ActivityRings rings={rep.rings} overall={rep.avg_overall ?? 0} />
        <View style={styles.legend}>
          {RINGS.map((r) => (
            <View key={r.key} style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: r.color }]} />
              <Text style={styles.legendLabel}>{r.label}</Text>
              <Text style={[styles.legendValue, { color: r.color }]}>
                {rep.rings[r.key] ? Number(rep.rings[r.key]).toFixed(1) : "—"}
              </Text>
            </View>
          ))}
        </View>
      </View>

      {/* ── Distribuição (histogram) ── */}
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>Distribuição</Text>
        <Distribution distribution={rep.distribution} total={rep.total_reviews} />
      </View>

      {/* ── Hashtags positivas ── */}
      {rep.top_positives.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>O que a galera fala de bom</Text>
          <View style={styles.tagsRow}>
            {rep.top_positives.map((t) => (
              <View key={t.tag} style={[styles.tag, styles.tagPositive]}>
                <Text style={styles.tagText}>{t.tag}</Text>
                <Text style={styles.tagCount}>×{t.count}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* ── Hashtags alerta (LULU: só ≥ 3 concordando) ── */}
      {rep.top_alerts.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Pontos de atenção</Text>
          <View style={styles.tagsRow}>
            {rep.top_alerts.map((t) => (
              <View key={t.tag} style={[styles.tag, styles.tagAlert]}>
                <Text style={[styles.tagText, { color: COLORS.error }]}>{t.tag}</Text>
                <Text style={[styles.tagCount, { color: COLORS.error }]}>×{t.count}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      <Text style={styles.footerNote}>
        💡 Hashtags só aparecem quando 3+ pessoas concordam — protege contra reviews isoladas.
      </Text>
    </View>
  );
}

// ════════════════════════════════════════════════════════════════
//  ACTIVITY RINGS (4 SVG circles)
// ════════════════════════════════════════════════════════════════
function ActivityRings({
  rings,
  overall,
}: {
  rings: Record<RingKey, number | null>;
  overall: number;
}) {
  const SIZE = 160;
  const STROKE = 11;
  const CENTER = SIZE / 2;
  // Raios decrescentes pra cada anel não sobrepor o de fora
  const RADII = [70, 56, 42, 28];

  return (
    <View style={{ width: SIZE, height: SIZE, alignItems: "center", justifyContent: "center" }}>
      <Svg width={SIZE} height={SIZE}>
        <G rotation={-90} origin={`${CENTER}, ${CENTER}`}>
          {RINGS.map((ring, i) => {
            const value = rings[ring.key] ?? 0;
            const pct = Math.max(0, Math.min(1, value / 5));
            const r = RADII[i];
            const c = 2 * Math.PI * r;
            return (
              <G key={ring.key}>
                {/* Track */}
                <Circle
                  cx={CENTER}
                  cy={CENTER}
                  r={r}
                  stroke={ring.color + "22"}
                  strokeWidth={STROKE}
                  fill="none"
                />
                {/* Progress */}
                <Circle
                  cx={CENTER}
                  cy={CENTER}
                  r={r}
                  stroke={ring.color}
                  strokeWidth={STROKE}
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={`${c}`}
                  strokeDashoffset={c * (1 - pct)}
                />
              </G>
            );
          })}
        </G>
      </Svg>
      {/* Nota geral no centro */}
      <View style={styles.ringsCenter}>
        <Text style={styles.overallValue}>{overall.toFixed(1)}</Text>
        <Text style={styles.overallLabel}>nota geral</Text>
      </View>
    </View>
  );
}

// ════════════════════════════════════════════════════════════════
//  DISTRIBUTION (histogram)
// ════════════════════════════════════════════════════════════════
function Distribution({
  distribution,
  total,
}: {
  distribution: Record<string, number>;
  total: number;
}) {
  const max = Math.max(...Object.values(distribution).map((v) => Number(v) || 0), 1);

  return (
    <View style={styles.histogram}>
      {[5, 4, 3, 2, 1].map((n) => {
        const cnt = Number(distribution[String(n)] ?? 0);
        const widthPct = cnt > 0 ? Math.max(2, (cnt / max) * 100) : 0;
        const sharePct = total > 0 ? Math.round((cnt / total) * 100) : 0;
        return (
          <View key={n} style={styles.histoRow}>
            <View style={styles.histoLabelWrap}>
              <Text style={styles.histoStar}>★</Text>
              <Text style={styles.histoLabel}>{n}</Text>
            </View>
            <View style={styles.histoBarTrack}>
              <View
                style={[
                  styles.histoBarFill,
                  { width: `${widthPct}%` as any },
                  n >= 4 && { backgroundColor: COLORS.success },
                  n === 3 && { backgroundColor: COLORS.warning },
                  n <= 2 && { backgroundColor: COLORS.error },
                ]}
              />
            </View>
            <Text style={styles.histoCount}>{cnt} ({sharePct}%)</Text>
          </View>
        );
      })}
    </View>
  );
}

// ════════════════════════════════════════════════════════════════
//  STYLES
// ════════════════════════════════════════════════════════════════
const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SIZES.padding.md,
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
    gap: SIZES.padding.md,
  },
  cardLoading: {
    minHeight: 200,
    alignItems: "center",
    justifyContent: "center",
  },

  // Header
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    letterSpacing: -0.3,
  },
  totalPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  totalText: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.textSecondary,
  },

  // Empty
  emptyWrap: {
    alignItems: "center",
    paddingVertical: SIZES.padding.lg,
    gap: SIZES.gap.sm,
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SIZES.gap.sm,
  },
  emptyTitle: {
    fontSize: SIZES.font.md,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },
  emptyHint: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    textAlign: "center",
    maxWidth: 320,
    lineHeight: 19,
    paddingHorizontal: SIZES.padding.sm,
  },
  emptyCount: {
    fontSize: 11,
    color: COLORS.textDisabled,
    marginTop: 4,
    fontStyle: "italic",
  },

  // Rings section
  ringsSection: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.padding.md,
  },
  ringsCenter: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
  overallValue: {
    fontSize: 36,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    letterSpacing: -1,
    lineHeight: 40,
  },
  overallLabel: {
    fontSize: 10,
    color: COLORS.textDisabled,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 2,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  legend: {
    flex: 1,
    gap: SIZES.gap.sm,
  },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendLabel: {
    flex: 1,
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
  legendValue: {
    fontSize: SIZES.font.sm,
    fontWeight: TYPOGRAPHY.weight.bold,
  },

  // Generic section
  section: {
    gap: SIZES.gap.sm,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textDisabled,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },

  // Histogram
  histogram: {
    gap: 4,
  },
  histoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  histoLabelWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    width: 30,
  },
  histoStar: {
    fontSize: 10,
    color: "#FFD700",
  },
  histoLabel: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textSecondary,
  },
  histoBarTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.background,
    overflow: "hidden",
  },
  histoBarFill: {
    height: "100%",
    backgroundColor: COLORS.success,
    borderRadius: 4,
  },
  histoCount: {
    fontSize: 10,
    color: COLORS.textDisabled,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    minWidth: 56,
    textAlign: "right",
  },

  // Tags
  tagsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
  },
  tagPositive: {
    backgroundColor: COLORS.primaryGlow,
    borderColor: COLORS.primary + "55",
  },
  tagAlert: {
    backgroundColor: COLORS.errorSurface,
    borderColor: COLORS.error + "55",
  },
  tagText: {
    fontSize: 11,
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  tagCount: {
    fontSize: 10,
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.bold,
    opacity: 0.7,
  },

  // Footer
  footerNote: {
    fontSize: 10,
    color: COLORS.textDisabled,
    fontStyle: "italic",
    lineHeight: 15,
    textAlign: "center",
  },
});
