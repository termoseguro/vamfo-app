import { useCallback, useEffect, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, FlatList,
  TouchableOpacity, ActivityIndicator, Image,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS } from "../../lib/theme";

// ─── Tipos ───────────────────────────────────────────────────
type JornadaStatus = {
  season_id: number;
  season_name: string;
  ends_at: string | null;
  current_xp: number;
  current_tier: number;
  is_premium: boolean;
  tiers: Tier[];
};

type Tier = {
  tier: number;
  xp_required: number;
  reward_type: "coins" | "vip_days" | "badge" | "boost";
  reward_value: number;
  reward_label_pt: string;
  is_premium_only: boolean;
  is_unlocked: boolean;
  is_claimed: boolean;
};

type Quest = {
  quest_id: number;
  slug: string;
  title_pt: string;
  description_pt: string;
  action_type: string;
  target_count: number;
  current_count: number;
  xp_reward: number;
  coin_reward: number;
  is_repeatable: boolean;
  repeat_type: string | null;
  is_completed: boolean;
  is_claimed: boolean;
  period_key: string | null;
};

type Pique = {
  id: string;
  sender_id: string;
  target_id: string;
  amount_paid: number;
  amount_received: number;
  was_vip_target: boolean;
  created_at: string;
  other_name?: string;
};

type SubTab = "jornada" | "missoes" | "piques";

const REWARD_ICON: Record<string, string> = {
  coins: "🪙", vip_days: "👑", badge: "🏅", boost: "⚡",
};

// ─── Helpers ─────────────────────────────────────────────────
function daysLeft(endsAt: string | null): string {
  if (!endsAt) return "";
  const diff = Math.ceil((new Date(endsAt).getTime() - Date.now()) / 86_400_000);
  if (diff <= 0) return "Encerrada";
  return `${diff} dia${diff > 1 ? "s" : ""} restante${diff > 1 ? "s" : ""}`;
}

function xpToNextTier(tiers: Tier[], currentXp: number): { next: number; needed: number } | null {
  const next = tiers.find((t) => t.xp_required > currentXp);
  if (!next) return null;
  return { next: next.tier, needed: next.xp_required - currentXp };
}

// ─── Componente principal ─────────────────────────────────────
export default function Jornada() {
  const { user } = useAuth();
  const [tab, setTab] = useState<SubTab>("jornada");

  // Jornada
  const [jornada, setJornada] = useState<JornadaStatus | null>(null);
  const [jornadaLoading, setJornadaLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);

  // Missões
  const [quests, setQuests] = useState<Quest[]>([]);
  const [questsLoading, setQuestsLoading] = useState(true);

  // Piques
  const [sentPiques, setSentPiques]     = useState<Pique[]>([]);
  const [rcvdPiques, setRcvdPiques]     = useState<Pique[]>([]);
  const [piquesLoading, setPiquesLoading] = useState(true);
  const [piqueTab, setPiqueTab]         = useState<"sent" | "received">("sent");

  // ── Fetch jornada ──
  async function fetchJornada() {
    setJornadaLoading(true);
    const { data } = await supabase.rpc("get_my_jornada_status");
    setJornada(data ?? null);
    setJornadaLoading(false);
  }

  // ── Fetch missões ──
  async function fetchQuests() {
    setQuestsLoading(true);
    const { data } = await supabase.rpc("get_my_quests");
    setQuests(data ?? []);
    setQuestsLoading(false);
  }

  // ── Fetch piques ──
  async function fetchPiques() {
    if (!user) return;
    setPiquesLoading(true);

    const [sentRes, rcvdRes] = await Promise.all([
      supabase
        .from("piques")
        .select("*, target:users!target_id(name)")
        .eq("sender_id", user.id)
        .order("created_at", { ascending: false })
        .limit(30),
      supabase
        .from("piques")
        .select("*, sender:users!sender_id(name)")
        .eq("target_id", user.id)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

    setSentPiques(
      (sentRes.data ?? []).map((p: any) => ({
        ...p,
        other_name: p.target?.name ?? "—",
      }))
    );
    setRcvdPiques(
      (rcvdRes.data ?? []).map((p: any) => ({
        ...p,
        other_name: p.sender?.name ?? "—",
      }))
    );
    setPiquesLoading(false);
  }

  useFocusEffect(
    useCallback(() => {
      fetchJornada();
      fetchQuests();
      fetchPiques();
    }, [user])
  );

  // ── Resgatar tudo ──
  async function handleClaimAll() {
    if (claiming) return;
    setClaiming(true);
    await supabase.rpc("claim_all_pass_rewards");
    await fetchJornada();
    setClaiming(false);
  }

  // ── Resgatar tier único ──
  async function handleClaimTier(tier: number) {
    await supabase.rpc("claim_pass_reward", { p_tier: tier });
    fetchJornada();
  }

  // ─────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────
  return (
    <View style={styles.root}>
      {/* ── Header ── */}
      <View style={styles.headerOuter}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>⚡ Jornada</Text>
          {jornada && (
            <Text style={styles.headerSub}>{daysLeft(jornada.ends_at)}</Text>
          )}
        </View>

        {/* ── XP bar ── */}
        {jornada && (() => {
          const progress = xpToNextTier(jornada.tiers, jornada.current_xp);
          const nextXp = progress
            ? jornada.tiers.find((t) => t.tier === progress.next)?.xp_required ?? jornada.current_xp
            : jornada.current_xp;
          const prevXp = progress
            ? (jornada.tiers.find((t) => t.tier === progress.next - 1)?.xp_required ?? 0)
            : 0;
          const pct = nextXp > prevXp
            ? Math.min(1, (jornada.current_xp - prevXp) / (nextXp - prevXp))
            : 1;

          return (
            <View style={styles.xpBar}>
              <View style={styles.xpTrack}>
                <View style={[styles.xpFill, { width: `${Math.round(pct * 100)}%` as any }]} />
              </View>
              <Text style={styles.xpText}>
                🔥 {jornada.current_xp.toLocaleString("pt-BR")} hype
                {progress ? `  ·  Tier ${progress.next} em ${progress.needed.toLocaleString("pt-BR")}` : "  · MAX"}
              </Text>
            </View>
          );
        })()}

        {/* ── Sub-tabs ── */}
        <View style={styles.subTabs}>
          {(["jornada", "missoes", "piques"] as SubTab[]).map((t) => (
            <TouchableOpacity
              key={t}
              style={[styles.subTab, tab === t && styles.subTabActive]}
              onPress={() => setTab(t)}
            >
              <Text style={[styles.subTabText, tab === t && styles.subTabTextActive]}>
                {t === "jornada" ? "🏆 Jornada" : t === "missoes" ? "🎯 Missões" : "⚡ Piques"}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* ══════════════ JORNADA ══════════════ */}
      {tab === "jornada" && (
        jornadaLoading ? (
          <View style={styles.center}>
            <ActivityIndicator color={COLORS.primary} />
          </View>
        ) : !jornada ? (
          <View style={styles.center}>
            <Text style={styles.emptyText}>Nenhuma temporada ativa.</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.tierList}>
            {/* Botão resgatar tudo */}
            {jornada.tiers.some((t) => t.is_unlocked && !t.is_claimed && (!t.is_premium_only || jornada.is_premium)) && (
              <TouchableOpacity
                style={[styles.claimAllBtn, claiming && styles.claimAllDisabled]}
                onPress={handleClaimAll}
                disabled={claiming}
              >
                {claiming
                  ? <ActivityIndicator color="#FFF" />
                  : <Text style={styles.claimAllText}>🎁 Resgatar Tudo</Text>
                }
              </TouchableOpacity>
            )}

            {/* Grade de tiers */}
            <View style={styles.tiersGrid}>
              {jornada.tiers.map((tier) => (
                <TierCard
                  key={tier.tier}
                  tier={tier}
                  isPremiumUser={jornada.is_premium}
                  onClaim={() => handleClaimTier(tier.tier)}
                />
              ))}
            </View>

            {!jornada.is_premium && (
              <View style={styles.premiumBanner}>
                <Text style={styles.premiumTitle}>👑 Jornada Premium</Text>
                <Text style={styles.premiumSub}>
                  Desbloqueie os tiers pares e dobre suas recompensas.
                </Text>
              </View>
            )}
          </ScrollView>
        )
      )}

      {/* ══════════════ MISSÕES ══════════════ */}
      {tab === "missoes" && (
        questsLoading ? (
          <View style={styles.center}>
            <ActivityIndicator color={COLORS.primary} />
          </View>
        ) : quests.length === 0 ? (
          <View style={styles.center}>
            <Text style={styles.emptyText}>Nenhuma missão disponível.</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.questList}>
            <QuestSection title="🗓 Diárias" quests={quests.filter((q) => q.repeat_type === "daily")} />
            <QuestSection title="📅 Semanais" quests={quests.filter((q) => q.repeat_type === "weekly")} />
            <QuestSection title="🏅 Únicas" quests={quests.filter((q) => !q.is_repeatable)} />
          </ScrollView>
        )
      )}

      {/* ══════════════ PIQUES ══════════════ */}
      {tab === "piques" && (
        <View style={{ flex: 1 }}>
          <View style={styles.piqueSubTabs}>
            <TouchableOpacity
              style={[styles.piqueSubTab, piqueTab === "sent" && styles.piqueSubTabActive]}
              onPress={() => setPiqueTab("sent")}
            >
              <Text style={[styles.piqueSubTabText, piqueTab === "sent" && styles.piqueSubTabTextActive]}>
                Enviados
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.piqueSubTab, piqueTab === "received" && styles.piqueSubTabActive]}
              onPress={() => setPiqueTab("received")}
            >
              <Text style={[styles.piqueSubTabText, piqueTab === "received" && styles.piqueSubTabTextActive]}>
                Recebidos
              </Text>
            </TouchableOpacity>
          </View>

          {piquesLoading ? (
            <View style={styles.center}>
              <ActivityIndicator color={COLORS.primary} />
            </View>
          ) : (
            <FlatList
              data={piqueTab === "sent" ? sentPiques : rcvdPiques}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.piquesList}
              ListEmptyComponent={
                <View style={styles.center}>
                  <Text style={styles.emptyText}>
                    {piqueTab === "sent" ? "Nenhum Pique enviado." : "Nenhum Pique recebido."}
                  </Text>
                </View>
              }
              renderItem={({ item }) => (
                <View style={styles.piqueItem}>
                  <View style={styles.piqueLeft}>
                    <Text style={styles.piqueIcon}>⚡</Text>
                  </View>
                  <View style={styles.piqueMiddle}>
                    <Text style={styles.piqueName}>{item.other_name}</Text>
                    <Text style={styles.piqueDate}>
                      {new Date(item.created_at).toLocaleDateString("pt-BR", {
                        day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
                      })}
                    </Text>
                  </View>
                  <View style={styles.piqueRight}>
                    <Text style={styles.piqueAmount}>
                      {piqueTab === "sent"
                        ? `−${item.amount_paid} 🪙`
                        : `+${item.amount_received} 🪙`}
                    </Text>
                    {item.was_vip_target && piqueTab === "sent" && (
                      <Text style={styles.piqueVip}>+{item.amount_received} volta</Text>
                    )}
                    {item.was_vip_target && piqueTab === "received" && (
                      <Text style={styles.piqueVip}>VIP ⭐</Text>
                    )}
                  </View>
                </View>
              )}
            />
          )}
        </View>
      )}
    </View>
  );
}

// ─── TierCard ─────────────────────────────────────────────────
function TierCard({
  tier, isPremiumUser, onClaim,
}: { tier: Tier; isPremiumUser: boolean; onClaim: () => void }) {
  const locked       = !tier.is_unlocked;
  const premiumBlock = tier.is_premium_only && !isPremiumUser;
  const canClaim     = tier.is_unlocked && !tier.is_claimed && !premiumBlock;

  return (
    <View style={[
      styles.tierCard,
      tier.is_claimed && styles.tierClaimed,
      locked && styles.tierLocked,
      tier.is_premium_only && styles.tierPremium,
    ]}>
      <Text style={styles.tierNum}>Tier {tier.tier}</Text>
      <Text style={styles.tierIcon}>{REWARD_ICON[tier.reward_type] ?? "🎁"}</Text>
      <Text style={styles.tierLabel} numberOfLines={2}>
        {tier.reward_label_pt}
      </Text>
      <Text style={styles.tierXp}>🔥 {tier.xp_required.toLocaleString("pt-BR")}</Text>

      {tier.is_claimed ? (
        <View style={styles.tierClaimedBadge}>
          <Text style={styles.tierClaimedText}>✓</Text>
        </View>
      ) : premiumBlock ? (
        <View style={styles.tierPremiumBadge}>
          <Text style={styles.tierPremiumText}>👑</Text>
        </View>
      ) : canClaim ? (
        <TouchableOpacity style={styles.tierClaimBtn} onPress={onClaim}>
          <Text style={styles.tierClaimText}>Resgatar</Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.tierLockedBadge}>
          <Text style={styles.tierLockedText}>🔒</Text>
        </View>
      )}
    </View>
  );
}

// ─── QuestSection ─────────────────────────────────────────────
function QuestSection({ title, quests }: { title: string; quests: Quest[] }) {
  if (quests.length === 0) return null;
  return (
    <View style={styles.questSection}>
      <Text style={styles.questSectionTitle}>{title}</Text>
      {quests.map((q) => <QuestCard key={`${q.quest_id}-${q.period_key}`} quest={q} />)}
    </View>
  );
}

// ─── QuestCard ────────────────────────────────────────────────
function QuestCard({ quest }: { quest: Quest }) {
  const pct = Math.min(1, quest.current_count / quest.target_count);

  return (
    <View style={[styles.questCard, quest.is_claimed && styles.questCardDone]}>
      <View style={styles.questTop}>
        <View style={styles.questTitleRow}>
          <Text style={styles.questTitle}>{quest.title_pt}</Text>
          {quest.is_claimed && <Text style={styles.questDoneBadge}>✓ Concluída</Text>}
        </View>
        <View style={styles.questRewards}>
          <Text style={styles.questReward}>🔥 +{quest.xp_reward}</Text>
          {quest.coin_reward > 0 && (
            <Text style={styles.questReward}>🪙 +{quest.coin_reward}</Text>
          )}
        </View>
      </View>
      <Text style={styles.questDesc}>{quest.description_pt}</Text>
      <View style={styles.questBarWrapper}>
        <View style={styles.questBar}>
          <View style={[styles.questFill, { width: `${Math.round(pct * 100)}%` as any }]} />
        </View>
        <Text style={styles.questCount}>
          {quest.current_count}/{quest.target_count}
        </Text>
      </View>
    </View>
  );
}

// ─── Estilos ──────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 32 },
  emptyText: { color: COLORS.textSecondary, fontSize: 15, textAlign: "center" },

  // Header
  headerOuter: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
    alignItems: "center",
  },
  header: {
    width: "100%", maxWidth: 480,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8,
  },
  headerTitle: { fontSize: 24, fontWeight: "800", color: COLORS.text },
  headerSub: { fontSize: 12, color: COLORS.textSecondary, fontWeight: "500" },

  // XP bar
  xpBar: {
    width: "100%", maxWidth: 480,
    paddingHorizontal: 16, paddingBottom: 10,
  },
  xpTrack: {
    height: 8, backgroundColor: COLORS.border, borderRadius: 4,
    overflow: "hidden", marginBottom: 4,
  },
  xpFill: {
    height: "100%", backgroundColor: "#F59E0B", borderRadius: 4,
  },
  xpText: { fontSize: 12, color: COLORS.textSecondary, fontWeight: "600" },

  // Sub-tabs
  subTabs: {
    flexDirection: "row", width: "100%", maxWidth: 480,
    paddingHorizontal: 8,
  },
  subTab: {
    flex: 1, paddingVertical: 10, alignItems: "center",
    borderBottomWidth: 2, borderBottomColor: "transparent",
  },
  subTabActive: { borderBottomColor: COLORS.primary },
  subTabText: { fontSize: 13, color: COLORS.textSecondary, fontWeight: "600" },
  subTabTextActive: { color: COLORS.primary },

  // Tier list
  tierList: { padding: 16, paddingBottom: 40, alignItems: "center" },
  claimAllBtn: {
    backgroundColor: COLORS.primary, borderRadius: 14,
    paddingVertical: 14, paddingHorizontal: 32,
    marginBottom: 16, width: "100%", maxWidth: 480,
    alignItems: "center",
  },
  claimAllDisabled: { opacity: 0.6 },
  claimAllText: { fontSize: 16, fontWeight: "800", color: "#FFF" },
  tiersGrid: {
    flexDirection: "row", flexWrap: "wrap",
    gap: 10, width: "100%", maxWidth: 480, justifyContent: "center",
  },

  // Tier card
  tierCard: {
    width: 96, alignItems: "center", padding: 10,
    backgroundColor: COLORS.surface, borderRadius: 14,
    borderWidth: 1, borderColor: COLORS.border,
    gap: 4,
  },
  tierClaimed: { backgroundColor: "#F0FDF4", borderColor: "#86EFAC" },
  tierLocked: { opacity: 0.5 },
  tierPremium: { borderColor: "#FDE68A" },
  tierNum: { fontSize: 10, color: COLORS.textSecondary, fontWeight: "600" },
  tierIcon: { fontSize: 22 },
  tierLabel: { fontSize: 10, color: COLORS.text, textAlign: "center", fontWeight: "600" },
  tierXp: { fontSize: 9, color: COLORS.textSecondary },
  tierClaimedBadge: {
    backgroundColor: "#22C55E", borderRadius: 10,
    width: 20, height: 20, justifyContent: "center", alignItems: "center",
  },
  tierClaimedText: { fontSize: 12, color: "#FFF", fontWeight: "800" },
  tierPremiumBadge: { marginTop: 2 },
  tierPremiumText: { fontSize: 12 },
  tierClaimBtn: {
    backgroundColor: COLORS.primary, borderRadius: 8,
    paddingHorizontal: 8, paddingVertical: 4, marginTop: 2,
  },
  tierClaimText: { fontSize: 10, color: "#FFF", fontWeight: "700" },
  tierLockedBadge: { marginTop: 2 },
  tierLockedText: { fontSize: 12 },

  // Premium banner
  premiumBanner: {
    marginTop: 20, backgroundColor: "#FFFBEB",
    borderRadius: 16, padding: 20, borderWidth: 1, borderColor: "#FDE68A",
    width: "100%", maxWidth: 480, alignItems: "center",
  },
  premiumTitle: { fontSize: 16, fontWeight: "800", color: "#92400E", marginBottom: 4 },
  premiumSub: { fontSize: 13, color: "#B45309", textAlign: "center" },

  // Quest list
  questList: { padding: 16, paddingBottom: 40 },
  questSection: { marginBottom: 24 },
  questSectionTitle: {
    fontSize: 13, fontWeight: "700", color: COLORS.textSecondary,
    textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 10,
  },
  questCard: {
    backgroundColor: COLORS.surface, borderRadius: 14,
    padding: 14, marginBottom: 10,
    borderWidth: 1, borderColor: COLORS.border,
    width: "100%", maxWidth: 480,
  },
  questCardDone: { borderColor: "#86EFAC", backgroundColor: "#F0FDF4" },
  questTop: {
    flexDirection: "row", justifyContent: "space-between",
    alignItems: "flex-start", marginBottom: 4,
  },
  questTitleRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  questTitle: { fontSize: 15, fontWeight: "700", color: COLORS.text },
  questDoneBadge: {
    fontSize: 11, color: "#16A34A", fontWeight: "600",
    backgroundColor: "#DCFCE7", paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6,
  },
  questRewards: { flexDirection: "row", gap: 6 },
  questReward: { fontSize: 12, color: COLORS.textSecondary, fontWeight: "600" },
  questDesc: { fontSize: 13, color: COLORS.textSecondary, marginBottom: 10 },
  questBarWrapper: { flexDirection: "row", alignItems: "center", gap: 8 },
  questBar: {
    flex: 1, height: 6, backgroundColor: COLORS.border, borderRadius: 3, overflow: "hidden",
  },
  questFill: { height: "100%", backgroundColor: "#F59E0B", borderRadius: 3 },
  questCount: { fontSize: 12, color: COLORS.textSecondary, fontWeight: "600", minWidth: 32, textAlign: "right" },

  // Piques
  piqueSubTabs: {
    flexDirection: "row", borderBottomWidth: 1, borderBottomColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  piqueSubTab: {
    flex: 1, paddingVertical: 12, alignItems: "center",
    borderBottomWidth: 2, borderBottomColor: "transparent",
  },
  piqueSubTabActive: { borderBottomColor: "#F59E0B" },
  piqueSubTabText: { fontSize: 14, color: COLORS.textSecondary, fontWeight: "600" },
  piqueSubTabTextActive: { color: "#B45309" },
  piquesList: { padding: 16, paddingBottom: 40 },
  piqueItem: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: COLORS.surface, borderRadius: 12,
    padding: 14, marginBottom: 10,
    borderWidth: 1, borderColor: COLORS.border,
    maxWidth: 480, width: "100%", alignSelf: "center",
    gap: 12,
  },
  piqueLeft: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: "#FFFBEB", justifyContent: "center", alignItems: "center",
    borderWidth: 1, borderColor: "#FDE68A",
  },
  piqueIcon: { fontSize: 18 },
  piqueMiddle: { flex: 1 },
  piqueName: { fontSize: 15, fontWeight: "700", color: COLORS.text },
  piqueDate: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  piqueRight: { alignItems: "flex-end" },
  piqueAmount: { fontSize: 15, fontWeight: "700", color: COLORS.text },
  piqueVip: { fontSize: 11, color: "#92400E", fontWeight: "600", marginTop: 2 },
});
