/**
 * Admin — Lista de Usuários
 */

import { useEffect, useRef, useState } from "react";
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity,
  TextInput, ActivityIndicator, RefreshControl, Alert,
} from "react-native";
import { useRouter } from "expo-router";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

type AdminUser = {
  id: string;
  name: string;
  email: string;
  is_verified: boolean;
  is_shadowbanned: boolean;
  is_admin: boolean;
  created_at: string;
  coins: number;
  plan: string;
  plan_expires_at: string | null;
  open_reports: number;
};

const FILTERS = [
  { key: "all",          label: "Todos"      },
  { key: "unverified",   label: "Não Verif." },
  { key: "reported",     label: "Reportados" },
  { key: "shadowbanned", label: "Banidos"    },
  { key: "verified",     label: "Verificados"},
];

const PLAN_COLOR: Record<string, string> = {
  free: COLORS.textDisabled, super: "#A78BFA", max: "#FCD34D",
};

const PAGE = 30;

export default function AdminUsers() {
  const router = useRouter();

  const [users,      setUsers]      = useState<AdminUser[]>([]);
  const [search,     setSearch]     = useState("");
  const [filter,     setFilter]     = useState("all");
  const [loading,    setLoading]    = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore,    setHasMore]    = useState(true);

  // Controla se uma requisição está em andamento — evita chamadas duplicadas
  const busyRef  = useRef(false);
  const offsetRef = useRef(0);

  // ── Fetch principal — todos os params explícitos, sem closure stale ──
  async function fetchUsers(s: string, f: string, offset: number, append: boolean) {
    if (busyRef.current) return;
    busyRef.current = true;
    if (!append) setLoading(true);

    const params: Record<string, unknown> = {
      p_filter: f,
      p_limit:  PAGE,
      p_offset: offset,
    };
    // Não enviar p_search quando vazio — PostgREST v12 tem problema com null explícito
    if (s.trim()) params.p_search = s.trim();

    const { data, error } = await supabase.rpc("admin_get_users", params);

    busyRef.current = false;
    setLoading(false);
    setRefreshing(false);

    if (error) {
      console.error("[admin_get_users]", JSON.stringify(error));
      Alert.alert("Erro admin_get_users", error.message);
      return;
    }

    const rows = (data as AdminUser[]) ?? [];
    setHasMore(rows.length === PAGE);
    setUsers(append ? (prev) => [...prev, ...rows] : rows);
  }

  // ── Debounce de busca — só dispara 400ms após parar de digitar ──
  useEffect(() => {
    offsetRef.current = 0;
    const t = setTimeout(() => fetchUsers(search, filter, 0, false), search ? 400 : 0);
    return () => clearTimeout(t);
  }, [search, filter]); // eslint-disable-line react-hooks/exhaustive-deps
  // fetchUsers usa apenas params explícitos + setters estáveis do React —
  // não precisa estar nas deps.

  function loadMore() {
    if (!hasMore || busyRef.current) return;
    const next = offsetRef.current + PAGE;
    offsetRef.current = next;
    fetchUsers(search, filter, next, true);
  }

  function onRefresh() {
    setRefreshing(true);
    offsetRef.current = 0;
    fetchUsers(search, filter, 0, false);
  }

  // ── Render ──
  return (
    <View style={styles.root}>
      {/* Search */}
      <View style={styles.searchBar}>
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Buscar por nome ou email..."
          placeholderTextColor={COLORS.textDisabled}
          returnKeyType="search"
          clearButtonMode="while-editing"
        />
      </View>

      {/* Filter chips */}
      <View style={styles.filterRow}>
        {FILTERS.map((f) => (
          <TouchableOpacity
            key={f.key}
            style={[styles.chip, filter === f.key && styles.chipActive]}
            onPress={() => setFilter(f.key)}
          >
            <Text style={[styles.chipText, filter === f.key && styles.chipTextActive]}>
              {f.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* List */}
      {loading && users.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.primary} />
        </View>
      ) : (
        <FlatList
          data={users}
          keyExtractor={(u) => u.id}
          renderItem={({ item: u }) => (
            <TouchableOpacity
              style={styles.row}
              onPress={() => router.push(`/admin/user/${u.id}` as any)}
              activeOpacity={0.8}
            >
              <View style={[
                styles.avatar,
                u.is_shadowbanned && styles.avatarBanned,
                u.open_reports > 0 && styles.avatarReported,
              ]}>
                <Text style={styles.avatarLetter}>{u.name.charAt(0).toUpperCase()}</Text>
              </View>

              <View style={styles.userInfo}>
                <View style={styles.userNameRow}>
                  <Text style={styles.userName} numberOfLines={1}>{u.name}</Text>
                  {u.is_admin && (
                    <View style={styles.adminBadge}>
                      <Text style={styles.adminBadgeText}>ADMIN</Text>
                    </View>
                  )}
                  {u.is_shadowbanned && (
                    <View style={styles.bannedBadge}>
                      <Text style={styles.bannedBadgeText}>BANIDO</Text>
                    </View>
                  )}
                  {u.open_reports > 0 && (
                    <View style={styles.reportBadge}>
                      <Text style={styles.reportBadgeText}>⚠️ {u.open_reports}</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.userEmail} numberOfLines={1}>{u.email}</Text>
                <View style={styles.userMeta}>
                  <Text style={styles.metaItem}>
                    {u.is_verified ? "✓ Verif." : "○ Não verif."}
                  </Text>
                  <Text style={[styles.metaItem, { color: PLAN_COLOR[u.plan] ?? COLORS.textSecondary }]}>
                    {u.plan.charAt(0).toUpperCase() + u.plan.slice(1)}
                  </Text>
                  <Text style={styles.metaItem}>🪙 {u.coins}</Text>
                </View>
              </View>

              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
          )}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={COLORS.primary}
            />
          }
          onEndReached={loadMore}
          onEndReachedThreshold={0.3}
          ListFooterComponent={
            loading && users.length > 0
              ? <ActivityIndicator style={{ marginVertical: 16 }} color={COLORS.primary} />
              : null
          }
          ListEmptyComponent={
            <Text style={styles.empty}>Nenhum usuário encontrado.</Text>
          }
          ItemSeparatorComponent={() => <View style={styles.separator} />}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, justifyContent: "center", alignItems: "center", paddingTop: 40 },

  searchBar: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    padding: SIZES.padding.sm,
  },
  searchInput: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SIZES.padding.md,
    paddingVertical: 10,
    fontSize: SIZES.font.sm,
    color: COLORS.text,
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
    borderWidth: 1, borderColor: COLORS.border,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 12, paddingVertical: 4,
    backgroundColor: COLORS.background,
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: SIZES.font.xs, color: COLORS.textSecondary, fontWeight: TYPOGRAPHY.weight.medium },
  chipTextActive: { color: "#FFF", fontWeight: TYPOGRAPHY.weight.bold },

  list:      { paddingBottom: 32 },
  separator: { height: 1, backgroundColor: COLORS.borderSubtle, marginLeft: 68 },

  row: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: SIZES.padding.md, paddingVertical: 12,
    backgroundColor: COLORS.background, gap: SIZES.gap.md,
  },
  avatar: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: COLORS.surfaceHigh,
    borderWidth: 1, borderColor: COLORS.border,
    justifyContent: "center", alignItems: "center", flexShrink: 0,
  },
  avatarBanned:   { borderColor: COLORS.error,  backgroundColor: COLORS.errorSurface },
  avatarReported: { borderColor: COLORS.warning, backgroundColor: COLORS.warningSurface },
  avatarLetter: { fontSize: 18, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.text },

  userInfo:    { flex: 1 },
  userNameRow: { flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap" },
  userName:    { fontSize: SIZES.font.sm, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.text, flexShrink: 1 },
  userEmail:   { fontSize: SIZES.font.xs, color: COLORS.textDisabled, marginTop: 1 },
  userMeta:    { flexDirection: "row", gap: SIZES.gap.sm, marginTop: 3 },
  metaItem:    { fontSize: 10, color: COLORS.textSecondary, fontWeight: TYPOGRAPHY.weight.medium },

  adminBadge:     { backgroundColor: COLORS.infoSurface,    borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  adminBadgeText: { fontSize: 9, color: COLORS.info,         fontWeight: TYPOGRAPHY.weight.extraBold },
  bannedBadge:    { backgroundColor: COLORS.errorSurface,   borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  bannedBadgeText:{ fontSize: 9, color: COLORS.error,        fontWeight: TYPOGRAPHY.weight.extraBold },
  reportBadge:    { backgroundColor: COLORS.warningSurface, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  reportBadgeText:{ fontSize: 9, color: COLORS.warning,      fontWeight: TYPOGRAPHY.weight.extraBold },

  chevron: { fontSize: 22, color: COLORS.textDisabled },
  empty:   { textAlign: "center", color: COLORS.textSecondary, marginTop: 48, fontSize: SIZES.font.sm },
});
