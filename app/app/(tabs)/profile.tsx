import { useCallback, useState } from "react";
import {
  View, Text, TouchableOpacity, StyleSheet,
  Image, ScrollView, ActivityIndicator,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS } from "../../lib/theme";

type Stats = {
  matches: number;
  dates: number;
  reviews_received: number;
  coins: number;
};

export default function Profile() {
  const { user, profile, signOut } = useAuth();
  const router = useRouter();

  const [photoUrl, setPhotoUrl]   = useState<string | null>(null);
  const [stats, setStats]         = useState<Stats>({ matches: 0, dates: 0, reviews_received: 0, coins: 0 });
  const [loading, setLoading]     = useState(true);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      loadStats();
    }, [user])
  );

  async function loadStats() {
    setLoading(true);

    const [photoRes, matchRes, dateRes, reviewRes, coinRes] = await Promise.all([
      supabase
        .from("profile_photos")
        .select("photo_path")
        .eq("user_id", user!.id)
        .eq("position", 1)
        .single(),
      supabase
        .from("matches")
        .select("id", { count: "exact", head: true })
        .eq("status", "vamfo")
        .or(`user1_id.eq.${user!.id},user2_id.eq.${user!.id}`),
      supabase
        .from("matches")
        .select("id", { count: "exact", head: true })
        .not("date_confirmed_at", "is", null)
        .or(`user1_id.eq.${user!.id},user2_id.eq.${user!.id}`),
      supabase
        .from("reviews")
        .select("id", { count: "exact", head: true })
        .eq("reviewed_id", user!.id),
      supabase
        .from("wallet")
        .select("vamfo_coins_balance")
        .eq("user_id", user!.id)
        .single(),
    ]);

    if (photoRes.data?.photo_path) {
      const { data: url } = supabase.storage
        .from("profile-photos")
        .getPublicUrl(photoRes.data.photo_path);
      setPhotoUrl(url.publicUrl);
    } else {
      setPhotoUrl(null);
    }

    setStats({
      matches:          matchRes.count  ?? 0,
      dates:            dateRes.count   ?? 0,
      reviews_received: reviewRes.count ?? 0,
      coins:            coinRes.data?.vamfo_coins_balance ?? 0,
    });

    setLoading(false);
  }

  const [confirmSignOut, setConfirmSignOut] = useState(false);

  const completion  = profile?.profile_completion ?? 0;
  const aura        = profile?.aura_score ? Number(profile.aura_score).toFixed(1) : null;
  const isTopRated  = profile?.is_top_rated ?? false;
  const isVerified  = profile?.is_verified  ?? false;
  const firstName   = profile?.name?.split(" ")[0] ?? "";

  if (loading) {
    return (
      <View style={styles.loadingRoot}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
    >
      {/* ── Hero ── */}
      <View style={styles.hero}>
        <View style={styles.avatarWrapper}>
          {photoUrl ? (
            <Image source={{ uri: photoUrl }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarEmpty]}>
              <Text style={styles.avatarLetter}>
                {firstName.charAt(0).toUpperCase()}
              </Text>
            </View>
          )}
          {isVerified && (
            <View style={styles.verifiedBadge}>
              <Text style={styles.verifiedBadgeText}>✓</Text>
            </View>
          )}
        </View>

        <Text style={styles.heroName}>{profile?.name ?? ""}</Text>

        {profile?.bio ? (
          <Text style={styles.heroBio}>{profile.bio}</Text>
        ) : (
          <TouchableOpacity onPress={() => router.push("/edit-profile")}>
            <Text style={styles.addBioHint}>+ Adicionar bio</Text>
          </TouchableOpacity>
        )}

        {/* Aura */}
        <View style={styles.auraRow}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Text
              key={n}
              style={[
                styles.auraStar,
                aura && n <= Math.round(parseFloat(aura)) && styles.auraStarActive,
              ]}
            >★</Text>
          ))}
          <Text style={styles.auraValue}>
            {aura ? `${aura} Aura` : "Sem avaliações ainda"}
          </Text>
          {isTopRated && (
            <View style={styles.topRatedBadge}>
              <Text style={styles.topRatedText}>TOP</Text>
            </View>
          )}
        </View>
      </View>

      {/* ── Stats ── */}
      <View style={styles.statsRow}>
        <View style={styles.statBox}>
          <Text style={styles.statNum}>{stats.matches}</Text>
          <Text style={styles.statLabel}>Matches</Text>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statBox}>
          <Text style={styles.statNum}>{stats.dates}</Text>
          <Text style={styles.statLabel}>Dates</Text>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statBox}>
          <Text style={styles.statNum}>{stats.reviews_received}</Text>
          <Text style={styles.statLabel}>Avaliações</Text>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statBox}>
          <Text style={[styles.statNum, styles.statNumCoins]}>{stats.coins}</Text>
          <Text style={styles.statLabel}>Coins</Text>
        </View>
      </View>

      {/* ── Completude do perfil ── */}
      <View style={styles.section}>
        <View style={styles.completionHeader}>
          <Text style={styles.completionLabel}>Perfil {completion}% completo</Text>
          {completion < 70 && (
            <Text style={styles.completionHint}>70% = 50 coins 🎁</Text>
          )}
          {completion >= 70 && completion < 100 && (
            <Text style={styles.completionHint}>100% = +150 coins 🎁</Text>
          )}
          {completion >= 100 && (
            <Text style={styles.completionDone}>Completo ✓</Text>
          )}
        </View>
        <View style={styles.progressBar}>
          <View
            style={[
              styles.progressFill,
              { width: `${completion}%` as any },
              completion >= 100 && styles.progressFull,
            ]}
          />
        </View>
      </View>

      {/* ── Ações ── */}
      <View style={styles.actionsSection}>
        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => router.push(`/user/${user!.id}` as any)}
        >
          <Text style={styles.actionBtnIcon}>👁️</Text>
          <Text style={styles.actionBtnText}>Ver como outros veem</Text>
          <Text style={styles.actionBtnArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => router.push("/edit-profile")}
        >
          <Text style={styles.actionBtnIcon}>✏️</Text>
          <Text style={styles.actionBtnText}>Editar perfil</Text>
          <Text style={styles.actionBtnArrow}>›</Text>
        </TouchableOpacity>

        {!isVerified && (
          <TouchableOpacity
            style={[styles.actionBtn, styles.actionBtnHighlight]}
            onPress={() => router.push("/verification")}
          >
            <Text style={styles.actionBtnIcon}>🔵</Text>
            <View style={styles.actionBtnCenter}>
              <Text style={[styles.actionBtnText, styles.actionBtnTextHighlight]}>
                Verificar perfil
              </Text>
              <Text style={styles.actionBtnSub}>Aparece em Destaque na A Pista</Text>
            </View>
            <Text style={[styles.actionBtnArrow, { color: COLORS.primary }]}>›</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* ── Admin ── */}
      {profile?.is_admin && (
        <View style={[styles.actionsSection, { marginTop: 8 }]}>
          <TouchableOpacity
            style={[styles.actionBtn, styles.actionBtnAdmin]}
            onPress={() => router.push("/admin" as any)}
          >
            <Text style={styles.actionBtnIcon}>⚙️</Text>
            <Text style={[styles.actionBtnText, styles.actionBtnTextAdmin]}>Painel Admin</Text>
            <Text style={[styles.actionBtnArrow, { color: COLORS.textSecondary }]}>›</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* ── Privacidade & Segurança (LGPD) ── */}
      <View style={[styles.actionsSection, { marginTop: 8 }]}>
        <Text style={styles.privacySectionLabel}>PRIVACIDADE E SEGURANÇA</Text>

        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => router.push("/legal/historico" as any)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Ver meu histórico de Tratos"
        >
          <Text style={styles.actionBtnIcon}>⚖️</Text>
          <View style={styles.actionBtnCenter}>
            <Text style={styles.actionBtnText}>Histórico de Tratos</Text>
            <Text style={styles.actionBtnSub}>LGPD Art. 18 II — Acesso aos dados</Text>
          </View>
          <Text style={[styles.actionBtnArrow, { color: COLORS.textSecondary }]}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => router.push("/legal/exportar-dados" as any)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Exportar todos os meus dados"
        >
          <Text style={styles.actionBtnIcon}>📥</Text>
          <View style={styles.actionBtnCenter}>
            <Text style={styles.actionBtnText}>Exportar meus dados</Text>
            <Text style={styles.actionBtnSub}>LGPD Art. 18 V — Portabilidade</Text>
          </View>
          <Text style={[styles.actionBtnArrow, { color: COLORS.textSecondary }]}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => router.push("/legal/termos" as any)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Ler os Termos de Uso"
        >
          <Text style={styles.actionBtnIcon}>📄</Text>
          <View style={styles.actionBtnCenter}>
            <Text style={styles.actionBtnText}>Termos de Uso</Text>
            <Text style={styles.actionBtnSub}>Regras da comunidade e do serviço</Text>
          </View>
          <Text style={[styles.actionBtnArrow, { color: COLORS.textSecondary }]}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => router.push("/legal/privacidade" as any)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Ler a Política de Privacidade"
        >
          <Text style={styles.actionBtnIcon}>🔒</Text>
          <View style={styles.actionBtnCenter}>
            <Text style={styles.actionBtnText}>Política de Privacidade</Text>
            <Text style={styles.actionBtnSub}>Como tratamos seus dados (LGPD)</Text>
          </View>
          <Text style={[styles.actionBtnArrow, { color: COLORS.textSecondary }]}>›</Text>
        </TouchableOpacity>
      </View>

      {/* ── Sair ── */}
      {confirmSignOut ? (
        <View style={styles.logoutConfirm}>
          <Text style={styles.logoutConfirmLabel}>Tem certeza que quer sair?</Text>
          <View style={styles.logoutConfirmRow}>
            <TouchableOpacity style={styles.logoutConfirmNo} onPress={() => setConfirmSignOut(false)}>
              <Text style={styles.logoutConfirmNoText}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.logoutConfirmYes} onPress={signOut}>
              <Text style={styles.logoutConfirmYesText}>Sair</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity style={styles.logoutBtn} onPress={() => setConfirmSignOut(true)}>
          <Text style={styles.logoutText}>Sair da conta</Text>
        </TouchableOpacity>
      )}

      <View style={{ height: 32 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  loadingRoot: { flex: 1, justifyContent: "center", alignItems: "center" },
  scroll: { paddingBottom: 24 },

  // Hero
  hero: {
    alignItems: "center",
    paddingTop: 12,
    paddingBottom: 28,
    paddingHorizontal: 24,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  avatarWrapper: { position: "relative", marginBottom: 16 },
  avatar: {
    width: 100, height: 100, borderRadius: 50,
    borderWidth: 3, borderColor: COLORS.primary,
  },
  avatarEmpty: {
    backgroundColor: COLORS.primaryLight,
    justifyContent: "center", alignItems: "center",
  },
  avatarLetter: { fontSize: 40, fontWeight: "800", color: COLORS.primary },
  verifiedBadge: {
    position: "absolute", bottom: 2, right: 2,
    width: 26, height: 26, borderRadius: 13,
    backgroundColor: "#1DA1F2",
    justifyContent: "center", alignItems: "center",
    borderWidth: 2, borderColor: "#FFF",
  },
  verifiedBadgeText: { fontSize: 12, color: "#FFF", fontWeight: "800" },

  heroName: { fontSize: 26, fontWeight: "800", color: COLORS.text, marginBottom: 6 },
  heroBio: { fontSize: 14, color: COLORS.textSecondary, textAlign: "center", lineHeight: 20, marginBottom: 16 },
  addBioHint: { fontSize: 14, color: COLORS.primary, fontWeight: "600", marginBottom: 16 },

  auraRow: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 4 },
  auraStar: { fontSize: 20, color: COLORS.border },
  auraStarActive: { color: "#FFB300" },
  auraValue: { fontSize: 14, color: COLORS.textSecondary, fontWeight: "600", marginLeft: 6 },
  topRatedBadge: {
    backgroundColor: "#FFB300",
    borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, marginLeft: 6,
  },
  topRatedText: { fontSize: 10, fontWeight: "800", color: "#FFF" },

  // Stats
  statsRow: {
    flexDirection: "row",
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingVertical: 20,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    maxWidth: 480,
    alignSelf: "center",
    width: "100%",
  },
  statBox: { flex: 1, alignItems: "center" },
  statNum: { fontSize: 22, fontWeight: "800", color: COLORS.text },
  statNumCoins: { color: "#F59E0B" },
  statLabel: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2, fontWeight: "500" },
  statDivider: { width: 1, height: 32, backgroundColor: COLORS.border },

  // Completude
  section: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 16,
    marginHorizontal: 16,
    marginTop: 16,
    marginBottom: 0,
    borderWidth: 1,
    borderColor: COLORS.border,
    maxWidth: 480,
    alignSelf: "center",
  },
  completionHeader: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    marginBottom: 10,
  },
  completionLabel: { fontSize: 14, fontWeight: "700", color: COLORS.text },
  completionHint: { fontSize: 12, color: COLORS.primary, fontWeight: "500" },
  completionDone: { fontSize: 12, color: COLORS.success, fontWeight: "600" },
  progressBar: {
    height: 8, backgroundColor: COLORS.border, borderRadius: 4, overflow: "hidden",
  },
  progressFill: {
    height: "100%", backgroundColor: COLORS.primary, borderRadius: 4,
  },
  progressFull: { backgroundColor: COLORS.success },

  // Ações
  actionsSection: {
    marginHorizontal: 16, marginTop: 16, gap: 10,
    maxWidth: 480, alignSelf: "center",
  },
  actionBtn: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: COLORS.surface,
    borderRadius: 16, padding: 16,
    borderWidth: 1, borderColor: COLORS.border,
    gap: 12,
  },
  actionBtnHighlight: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  actionBtnIcon: { fontSize: 20 },
  actionBtnCenter: { flex: 1 },
  actionBtnText: { fontSize: 15, fontWeight: "600", color: COLORS.text, flex: 1 },
  actionBtnTextHighlight: { color: COLORS.primary, flex: undefined },
  actionBtnSub: { fontSize: 12, color: COLORS.primary, marginTop: 2 },
  actionBtnArrow: { fontSize: 22, color: COLORS.textSecondary, fontWeight: "300" },

  // Seção LGPD
  privacySectionLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: COLORS.textDisabled,
    letterSpacing: 1.2,
    marginLeft: 4,
    marginBottom: 4,
  },

  // Logout
  logoutBtn: {
    marginHorizontal: 16, marginTop: 8,
    padding: 16, alignItems: "center",
    borderRadius: 16, borderWidth: 1, borderColor: COLORS.border,
    maxWidth: 480, alignSelf: "center", width: "100%",
  },
  logoutText: { color: COLORS.error, fontSize: 15, fontWeight: "600" },
  logoutConfirm: {
    marginHorizontal: 16, marginTop: 8,
    padding: 16, borderRadius: 16,
    borderWidth: 1, borderColor: COLORS.error,
    backgroundColor: "#FFF5F5",
    maxWidth: 480, alignSelf: "center", width: "100%",
  },
  logoutConfirmLabel: {
    fontSize: 14, color: COLORS.error, fontWeight: "600",
    textAlign: "center", marginBottom: 12,
  },
  logoutConfirmRow: { flexDirection: "row", gap: 10 },
  logoutConfirmNo: {
    flex: 1, paddingVertical: 10, borderRadius: 10,
    borderWidth: 1, borderColor: COLORS.border, alignItems: "center",
  },
  logoutConfirmNoText: { fontSize: 14, color: COLORS.textSecondary, fontWeight: "600" },
  logoutConfirmYes: {
    flex: 1, paddingVertical: 10, borderRadius: 10,
    backgroundColor: COLORS.error, alignItems: "center",
  },
  logoutConfirmYesText: { fontSize: 14, color: "#FFF", fontWeight: "700" },

  actionBtnAdmin: {
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  actionBtnTextAdmin: {
    color: COLORS.textSecondary,
    flex: 1,
  },
});
