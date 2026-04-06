import { View, Text, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { COLORS } from "../lib/theme";
import { useProfileStats } from "../lib/useProfileStats";

export default function StatsBar() {
  const { stats }  = useProfileStats();
  const { top }    = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingTop: top }]}>
      <View style={styles.inner}>
        {/* ── Aura ── */}
        <View style={styles.stat}>
          <Text style={styles.icon}>⭐</Text>
          <Text style={styles.value}>{Number(stats.aura).toFixed(1)}</Text>
          <Text style={styles.label}>aura</Text>
        </View>

        <View style={styles.divider} />

        {/* ── Hype ── */}
        <View style={styles.stat}>
          <Text style={styles.icon}>🔥</Text>
          <Text style={styles.value}>{stats.hype.toLocaleString("pt-BR")}</Text>
          <Text style={styles.label}>hype</Text>
        </View>

        <View style={styles.divider} />

        {/* ── Moedas ── */}
        <View style={styles.stat}>
          <Text style={styles.icon}>🪙</Text>
          <Text style={[styles.value, styles.coinsValue]}>
            {stats.coins.toLocaleString("pt-BR")}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    alignItems: "center",
  },
  inner: {
    width: "100%",
    maxWidth: 480,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingVertical: 7,
    paddingHorizontal: 20,
  },
  stat: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  divider: {
    width: 1,
    height: 18,
    backgroundColor: COLORS.border,
    marginHorizontal: 4,
  },
  icon: { fontSize: 13 },
  value: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.text,
  },
  coinsValue: {
    color: "#B45309",  // âmbar escuro — destaca moedas
  },
  label: {
    fontSize: 11,
    color: COLORS.textSecondary,
    fontWeight: "500",
  },
});
