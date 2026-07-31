/**
 * app/(tabs)/jornada.tsx — Jornada (battle pass) v2
 * ─────────────────────────────────────────────────────────────
 * Redesign jul/2026:
 *  • Trilha vertical com linha de progresso conectando os tiers
 *    (antes: grade de quadradinhos uniformes)
 *  • 100% dark design system — zero cores de tema claro
 *  • Ionicons no chrome; emojis só nos glyphs de produto (🪙 👑)
 *  • Animações: XP bar com spring, entrada em cascata dos cards,
 *    barras de missão animadas, haptic no resgate
 *  • Fraunces no título · Resgatar Tudo flutuante
 *
 * Lógica de dados intocada: get_my_jornada_status, get_my_quests,
 * claim_pass_reward, claim_all_pass_rewards, tabela piques.
 */

import { useCallback, useEffect, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, FlatList,
  TouchableOpacity, ActivityIndicator, Platform, RefreshControl,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import RAnimated, {
  FadeInDown,
  FadeIn,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY, FONTS } from "../../lib/theme";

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

const GOLD = "#FCD34D";
const HYPE = "#F59E0B";

// Glyphs de produto (mesmos do resto do app) — chrome é Ionicons
const REWARD_ICON: Record<string, string> = {
  coins: "🪙", vip_days: "👑", badge: "🏅", boost: "⚡",
};

const hapticSuccess = () => {
  if (Platform.OS === "web") return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
};

// ─── Helpers ─────────────────────────────────────────────────
function daysLeft(endsAt: string | null): string {
  if (!endsAt) return "";
  const diff = Math.ceil((new Date(endsAt).getTime() - Date.now()) / 86_400_000);
  if (diff <= 0) return "Encerrada";
  return `${diff} dia${diff > 1 ? "s" : ""}`;
}

function xpToNextTier(tiers: Tier[], currentXp: number): { next: number; needed: number } | null {
  const next = tiers.find((t) => t.xp_required > currentXp);
  if (!next) return null;
  return { next: next.tier, needed: next.xp_required - currentXp };
}

// ─── XP bar animada ──────────────────────────────────────────
function XpBar({ pct }: { pct: number }) {
  const fill = useSharedValue(0);

  useEffect(() => {
    fill.value = withSpring(pct, { damping: 18, stiffness: 90 });
  }, [pct]);

  const fillStyle = useAnimatedStyle(() => ({
    width: `${Math.round(fill.value * 100)}%`,
  }));

  return (
    <View style={styles.xpTrack}>
      <RAnimated.View style={[styles.xpFillWrap, fillStyle]}>
        <LinearGradient
          colors={[HYPE, GOLD]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFillObject}
        />
      </RAnimated.View>
    </View>
  );
}

// ─── Componente principal ─────────────────────────────────────
export default function Jornada() {
  const { user } = useAuth();
  const [tab, setTab] = useState<SubTab>("jornada");

  // Jornada
  const [jornada, setJornada] = useState<JornadaStatus | null>(null);
  const [jornadaLoading, setJornadaLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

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

  async function handleRefresh() {
    setRefreshing(true);
    await Promise.all([fetchJornada(), fetchQuests(), fetchPiques()]);
    setRefreshing(false);
  }

  // ── Resgatar tudo ──
  async function handleClaimAll() {
    if (claiming) return;
    setClaiming(true);
    await supabase.rpc("claim_all_pass_rewards");
    hapticSuccess();
    await fetchJornada();
    setClaiming(false);
  }

  // ── Resgatar tier único ──
  async function handleClaimTier(tier: number) {
    await supabase.rpc("claim_pass_reward", { p_tier: tier });
    hapticSuccess();
    fetchJornada();
  }

  const hasClaimable = !!jornada?.tiers.some(
    (t) => t.is_unlocked && !t.is_claimed && (!t.is_premium_only || jornada.is_premium)
  );

  // ─────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────
  return (
    <View style={styles.root}>
      {/* ── Header ── */}
      <View style={styles.headerOuter}>
        <View style={styles.header}>
          <View>
            <Text style={styles.headerTitle}>Jornada</Text>
            {jornada?.season_name ? (
              <Text style={styles.headerSeason}>{jornada.season_name}</Text>
            ) : null}
          </View>
          {jornada?.ends_at && (
            <View style={styles.countdownChip}>
              <Ionicons name="time-outline" size={12} color={COLORS.textSecondary} />
              <Text style={styles.countdownText}>{daysLeft(jornada.ends_at)}</Text>
            </View>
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
              <XpBar pct={pct} />
              <View style={styles.xpRow}>
                <View style={styles.xpHypeRow}>
                  <Ionicons name="flame" size={13} color={HYPE} />
                  <Text style={styles.xpText}>
                    {jornada.current_xp.toLocaleString("pt-BR")} hype
                  </Text>
                </View>
                <Text style={styles.xpNext}>
                  {progress
                    ? `Tier ${progress.next} em ${progress.needed.toLocaleString("pt-BR")}`
                    : "Nível máximo"}
                </Text>
              </View>
            </View>
          );
        })()}

        {/* ── Sub-tabs (segmented) ── */}
        <View style={styles.subTabs}>
          {([
            { key: "jornada", label: "Trilha",  icon: "trail-sign-outline",  iconActive: "trail-sign" },
            { key: "missoes", label: "Missões", icon: "flag-outline",        iconActive: "flag" },
            { key: "piques",  label: "Piques",  icon: "flash-outline",       iconActive: "flash" },
          ] as { key: SubTab; label: string; icon: any; iconActive: any }[]).map((t) => {
            const active = tab === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                style={[styles.subTab, active && styles.subTabActive]}
                onPress={() => setTab(t.key)}
                activeOpacity={0.75}
              >
                <Ionicons
                  name={active ? t.iconActive : t.icon}
                  size={15}
                  color={active ? COLORS.primaryLight : COLORS.textSecondary}
                />
                <Text style={[styles.subTabText, active && styles.subTabTextActive]}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* ══════════════ TRILHA ══════════════ */}
      {tab === "jornada" && (
        jornadaLoading ? (
          <View style={styles.center}>
            <ActivityIndicator color={COLORS.primary} />
          </View>
        ) : !jornada ? (
          <View style={styles.center}>
            <Ionicons name="hourglass-outline" size={40} color={COLORS.textDisabled} />
            <Text style={styles.emptyText}>Nenhuma temporada ativa.</Text>
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            <ScrollView
              contentContainerStyle={styles.trackList}
              refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={COLORS.primary} />
              }
            >
              {jornada.tiers.map((tier, i) => (
                <TierRow
                  key={tier.tier}
                  tier={tier}
                  index={i}
                  isFirst={i === 0}
                  isLast={i === jornada.tiers.length - 1}
                  isPremiumUser={jornada.is_premium}
                  onClaim={() => handleClaimTier(tier.tier)}
                />
              ))}

              {!jornada.is_premium && (
                <RAnimated.View entering={FadeIn.duration(300)} style={styles.premiumBanner}>
                  <Text style={styles.premiumCrown}>👑</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.premiumTitle}>Jornada Premium</Text>
                    <Text style={styles.premiumSub}>
                      Desbloqueie os tiers dourados e dobre suas recompensas.
                    </Text>
                  </View>
                </RAnimated.View>
              )}

              {/* Espaço pro botão flutuante */}
              {hasClaimable && <View style={{ height: 76 }} />}
            </ScrollView>

            {/* ── Resgatar tudo — flutuante ── */}
            {hasClaimable && (
              <RAnimated.View entering={FadeInDown.duration(280)} style={styles.claimAllWrap}>
                <TouchableOpacity
                  onPress={handleClaimAll}
                  disabled={claiming}
                  activeOpacity={0.85}
                  style={styles.claimAllTouch}
                >
                  <LinearGradient
                    colors={[COLORS.primary, COLORS.primaryDark]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.claimAllBtn}
                  >
                    {claiming ? (
                      <ActivityIndicator color="#FFF" size="small" />
                    ) : (
                      <>
                        <Ionicons name="gift" size={18} color="#FFF" />
                        <Text style={styles.claimAllText}>Resgatar tudo</Text>
                      </>
                    )}
                  </LinearGradient>
                </TouchableOpacity>
              </RAnimated.View>
            )}
          </View>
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
            <Ionicons name="flag-outline" size={40} color={COLORS.textDisabled} />
            <Text style={styles.emptyText}>Nenhuma missão disponível.</Text>
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={styles.questList}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={COLORS.primary} />
            }
          >
            <QuestSection icon="sunny-outline"    title="Diárias"  quests={quests.filter((q) => q.repeat_type === "daily")} />
            <QuestSection icon="calendar-outline" title="Semanais" quests={quests.filter((q) => q.repeat_type === "weekly")} />
            <QuestSection icon="ribbon-outline"   title="Únicas"   quests={quests.filter((q) => !q.is_repeatable)} />
          </ScrollView>
        )
      )}

      {/* ══════════════ PIQUES ══════════════ */}
      {tab === "piques" && (
        <View style={{ flex: 1 }}>
          <View style={styles.piqueSubTabs}>
            {(["sent", "received"] as const).map((k) => {
              const active = piqueTab === k;
              return (
                <TouchableOpacity
                  key={k}
                  style={[styles.piqueSubTab, active && styles.piqueSubTabActive]}
                  onPress={() => setPiqueTab(k)}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.piqueSubTabText, active && styles.piqueSubTabTextActive]}>
                    {k === "sent" ? "Enviados" : "Recebidos"}
                  </Text>
                </TouchableOpacity>
              );
            })}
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
                  <Ionicons name="flash-outline" size={40} color={COLORS.textDisabled} />
                  <Text style={styles.emptyText}>
                    {piqueTab === "sent" ? "Nenhum Pique enviado." : "Nenhum Pique recebido."}
                  </Text>
                </View>
              }
              renderItem={({ item, index }) => (
                <RAnimated.View entering={FadeInDown.duration(240).delay(Math.min(index * 35, 350))}>
                  <View style={styles.piqueItem}>
                    <View style={styles.piqueLeft}>
                      <Ionicons name="flash" size={18} color={GOLD} />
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
                      <Text style={[
                        styles.piqueAmount,
                        piqueTab === "received" && { color: COLORS.success },
                      ]}>
                        {piqueTab === "sent"
                          ? `−${item.amount_paid} 🪙`
                          : `+${item.amount_received} 🪙`}
                      </Text>
                      {item.was_vip_target && piqueTab === "sent" && (
                        <Text style={styles.piqueVip}>+{item.amount_received} de volta</Text>
                      )}
                      {item.was_vip_target && piqueTab === "received" && (
                        <Text style={styles.piqueVip}>VIP ⭐</Text>
                      )}
                    </View>
                  </View>
                </RAnimated.View>
              )}
            />
          )}
        </View>
      )}
    </View>
  );
}

// ─── TierRow — nó da trilha + card de recompensa ──────────────
function TierRow({
  tier, index, isFirst, isLast, isPremiumUser, onClaim,
}: {
  tier: Tier;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  isPremiumUser: boolean;
  onClaim: () => void;
}) {
  const locked       = !tier.is_unlocked;
  const premiumBlock = tier.is_premium_only && !isPremiumUser;
  const canClaim     = tier.is_unlocked && !tier.is_claimed && !premiumBlock;
  const lineColor    = tier.is_unlocked ? COLORS.primary : COLORS.border;

  return (
    <RAnimated.View
      entering={FadeInDown.duration(260).delay(Math.min(index * 40, 480))}
      style={styles.tierRow}
    >
      {/* Coluna do nó + linha */}
      <View style={styles.nodeCol}>
        <View style={[styles.nodeLine, isFirst && { opacity: 0 }, { backgroundColor: lineColor }]} />
        <View style={[
          styles.node,
          tier.is_claimed && styles.nodeClaimed,
          canClaim && styles.nodeReady,
          locked && styles.nodeLocked,
        ]}>
          {tier.is_claimed ? (
            <Ionicons name="checkmark" size={15} color="#FFF" />
          ) : locked ? (
            <Ionicons name="lock-closed" size={12} color={COLORS.textDisabled} />
          ) : (
            <Text style={[styles.nodeNum, canClaim && { color: "#FFF" }]}>{tier.tier}</Text>
          )}
        </View>
        <View style={[styles.nodeLine, isLast && { opacity: 0 }, { backgroundColor: lineColor }]} />
      </View>

      {/* Card da recompensa */}
      <View style={[
        styles.tierCard,
        tier.is_premium_only && styles.tierCardPremium,
        tier.is_claimed && styles.tierCardClaimed,
        locked && styles.tierCardLocked,
        canClaim && styles.tierCardReady,
      ]}>
        <Text style={styles.tierIcon}>{REWARD_ICON[tier.reward_type] ?? "🎁"}</Text>

        <View style={styles.tierInfo}>
          <View style={styles.tierTitleRow}>
            <Text style={styles.tierLabel} numberOfLines={1}>{tier.reward_label_pt}</Text>
            {tier.is_premium_only && (
              <View style={styles.premiumChip}>
                <Text style={styles.premiumChipText}>👑 Premium</Text>
              </View>
            )}
          </View>
          <View style={styles.tierXpRow}>
            <Ionicons name="flame" size={11} color={locked ? COLORS.textDisabled : HYPE} />
            <Text style={styles.tierXp}>{tier.xp_required.toLocaleString("pt-BR")} hype</Text>
          </View>
        </View>

        {tier.is_claimed ? (
          <View style={styles.claimedPill}>
            <Ionicons name="checkmark-circle" size={14} color={COLORS.success} />
            <Text style={styles.claimedPillText}>Resgatado</Text>
          </View>
        ) : premiumBlock ? (
          <Ionicons name="lock-closed" size={16} color={GOLD} />
        ) : canClaim ? (
          <TouchableOpacity style={styles.claimBtn} onPress={onClaim} activeOpacity={0.8}>
            <Text style={styles.claimBtnText}>Resgatar</Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.tierLockedHint}>Tier {tier.tier}</Text>
        )}
      </View>
    </RAnimated.View>
  );
}

// ─── QuestSection ─────────────────────────────────────────────
function QuestSection({
  icon, title, quests,
}: { icon: any; title: string; quests: Quest[] }) {
  if (quests.length === 0) return null;
  return (
    <View style={styles.questSection}>
      <View style={styles.questSectionHeader}>
        <Ionicons name={icon} size={14} color={COLORS.textSecondary} />
        <Text style={styles.questSectionTitle}>{title}</Text>
      </View>
      {quests.map((q, i) => (
        <RAnimated.View
          key={`${q.quest_id}-${q.period_key}`}
          entering={FadeInDown.duration(240).delay(Math.min(i * 40, 320))}
        >
          <QuestCard quest={q} />
        </RAnimated.View>
      ))}
    </View>
  );
}

// ─── QuestCard ────────────────────────────────────────────────
function QuestCard({ quest }: { quest: Quest }) {
  const pct = Math.min(1, quest.current_count / quest.target_count);
  const fill = useSharedValue(0);

  useEffect(() => {
    fill.value = withSpring(pct, { damping: 18, stiffness: 90 });
  }, [pct]);

  const fillStyle = useAnimatedStyle(() => ({
    width: `${Math.round(fill.value * 100)}%`,
  }));

  return (
    <View style={[styles.questCard, quest.is_claimed && styles.questCardDone]}>
      <View style={styles.questTop}>
        <View style={styles.questTitleRow}>
          <Text style={styles.questTitle}>{quest.title_pt}</Text>
          {quest.is_claimed && (
            <View style={styles.questDoneBadge}>
              <Ionicons name="checkmark" size={10} color={COLORS.success} />
              <Text style={styles.questDoneText}>Concluída</Text>
            </View>
          )}
        </View>
        <View style={styles.questRewards}>
          <View style={styles.questRewardChip}>
            <Ionicons name="flame" size={11} color={HYPE} />
            <Text style={styles.questReward}>+{quest.xp_reward}</Text>
          </View>
          {quest.coin_reward > 0 && (
            <View style={styles.questRewardChip}>
              <Text style={styles.questRewardCoin}>🪙</Text>
              <Text style={styles.questReward}>+{quest.coin_reward}</Text>
            </View>
          )}
        </View>
      </View>
      <Text style={styles.questDesc}>{quest.description_pt}</Text>
      <View style={styles.questBarWrapper}>
        <View style={styles.questBar}>
          <RAnimated.View style={[styles.questFillWrap, fillStyle]}>
            <LinearGradient
              colors={[HYPE, GOLD]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFillObject}
            />
          </RAnimated.View>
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
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 32, gap: 10 },
  emptyText: { color: COLORS.textSecondary, fontSize: 15, textAlign: "center" },

  // Header
  headerOuter: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.borderSubtle,
    alignItems: "center",
  },
  header: {
    width: "100%", maxWidth: 480,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6,
  },
  headerTitle: {
    fontSize: 26,
    fontFamily: FONTS.displayBold,
    color: COLORS.text,
    letterSpacing: -0.3,
  },
  headerSeason: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  countdownChip: {
    flexDirection: "row", alignItems: "center", gap: 4,
    backgroundColor: COLORS.surfaceHigh,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 10, paddingVertical: 5,
  },
  countdownText: { fontSize: 11, color: COLORS.textSecondary, fontWeight: TYPOGRAPHY.weight.semiBold },

  // XP bar
  xpBar: {
    width: "100%", maxWidth: 480,
    paddingHorizontal: 16, paddingBottom: 10, paddingTop: 4,
  },
  xpTrack: {
    height: 9, backgroundColor: COLORS.border, borderRadius: 5,
    overflow: "hidden", marginBottom: 6,
  },
  xpFillWrap: {
    height: "100%", borderRadius: 5, overflow: "hidden",
  },
  xpRow: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
  },
  xpHypeRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  xpText: { fontSize: 12, color: COLORS.text, fontWeight: TYPOGRAPHY.weight.bold },
  xpNext: { fontSize: 11, color: COLORS.textSecondary, fontWeight: TYPOGRAPHY.weight.medium },

  // Sub-tabs (segmented pill)
  subTabs: {
    flexDirection: "row", width: "100%", maxWidth: 480,
    paddingHorizontal: 12, paddingBottom: 10, gap: 6,
  },
  subTab: {
    flex: 1, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 6,
    paddingVertical: 8,
    borderRadius: SIZES.radius.full,
    backgroundColor: "transparent",
  },
  subTabActive: {
    backgroundColor: COLORS.primarySurface,
    borderWidth: 1, borderColor: COLORS.primaryGlow,
  },
  subTabText: { fontSize: 13, color: COLORS.textSecondary, fontWeight: TYPOGRAPHY.weight.semiBold },
  subTabTextActive: { color: COLORS.primaryLight },

  // ── Trilha ──
  trackList: { paddingVertical: 12, paddingHorizontal: 16, alignItems: "center" },
  tierRow: {
    flexDirection: "row",
    width: "100%", maxWidth: 480,
    alignItems: "stretch",
  },
  nodeCol: { width: 44, alignItems: "center" },
  nodeLine: { flex: 1, width: 2.5, borderRadius: 2 },
  node: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: COLORS.surfaceHigh,
    borderWidth: 1.5, borderColor: COLORS.border,
    alignItems: "center", justifyContent: "center",
    marginVertical: 2,
  },
  nodeClaimed: {
    backgroundColor: COLORS.success,
    borderColor: COLORS.success,
  },
  nodeReady: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primaryLight,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 8,
    elevation: 6,
  },
  nodeLocked: { opacity: 0.7 },
  nodeNum: { fontSize: 13, fontWeight: TYPOGRAPHY.weight.extraBold, color: COLORS.textSecondary },

  tierCard: {
    flex: 1,
    flexDirection: "row", alignItems: "center", gap: 10,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1, borderColor: COLORS.borderSubtle,
    paddingHorizontal: 14, paddingVertical: 12,
    marginVertical: 5,
  },
  tierCardPremium: {
    borderColor: "rgba(252, 211, 77, 0.35)",
    backgroundColor: "rgba(252, 211, 77, 0.05)",
  },
  tierCardClaimed: { opacity: 0.75 },
  tierCardLocked: { opacity: 0.55 },
  tierCardReady: {
    borderColor: COLORS.primary,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 4,
  },
  tierIcon: { fontSize: 24 },
  tierInfo: { flex: 1 },
  tierTitleRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  tierLabel: {
    fontSize: 14, color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.bold,
    flexShrink: 1,
  },
  premiumChip: {
    backgroundColor: "rgba(252, 211, 77, 0.12)",
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 7, paddingVertical: 2,
  },
  premiumChipText: { fontSize: 9.5, color: GOLD, fontWeight: TYPOGRAPHY.weight.extraBold, letterSpacing: 0.3 },
  tierXpRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 3 },
  tierXp: { fontSize: 11, color: COLORS.textSecondary, fontWeight: TYPOGRAPHY.weight.medium },

  claimBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 14, paddingVertical: 7,
  },
  claimBtnText: { fontSize: 12, color: "#FFF", fontWeight: TYPOGRAPHY.weight.extraBold },
  claimedPill: {
    flexDirection: "row", alignItems: "center", gap: 4,
    backgroundColor: COLORS.successSurface,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 9, paddingVertical: 4,
  },
  claimedPillText: { fontSize: 11, color: COLORS.success, fontWeight: TYPOGRAPHY.weight.bold },
  tierLockedHint: { fontSize: 11, color: COLORS.textDisabled, fontWeight: TYPOGRAPHY.weight.semiBold },

  // Premium banner (dark, dourado)
  premiumBanner: {
    marginTop: 16,
    flexDirection: "row", alignItems: "center", gap: 12,
    backgroundColor: "rgba(252, 211, 77, 0.07)",
    borderRadius: SIZES.radius.lg,
    padding: 16,
    borderWidth: 1, borderColor: "rgba(252, 211, 77, 0.3)",
    width: "100%", maxWidth: 480,
  },
  premiumCrown: { fontSize: 26 },
  premiumTitle: { fontSize: 15, fontWeight: TYPOGRAPHY.weight.extraBold, color: GOLD, marginBottom: 2 },
  premiumSub: { fontSize: 12.5, color: COLORS.textSecondary, lineHeight: 18 },

  // Resgatar tudo — flutuante
  claimAllWrap: {
    position: "absolute",
    left: 0, right: 0, bottom: 16,
    alignItems: "center",
  },
  claimAllTouch: {
    borderRadius: SIZES.radius.full,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 16,
    elevation: 10,
  },
  claimAllBtn: {
    flexDirection: "row", alignItems: "center", gap: 8,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 26, paddingVertical: 14,
  },
  claimAllText: { fontSize: 15, fontWeight: TYPOGRAPHY.weight.extraBold, color: "#FFF", letterSpacing: 0.2 },

  // ── Missões ──
  questList: { padding: 16, paddingBottom: 40, width: "100%", maxWidth: 512, alignSelf: "center" },
  questSection: { marginBottom: 24 },
  questSectionHeader: {
    flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 10,
  },
  questSectionTitle: {
    fontSize: 12, fontWeight: TYPOGRAPHY.weight.extraBold, color: COLORS.textSecondary,
    textTransform: "uppercase", letterSpacing: 1,
  },
  questCard: {
    backgroundColor: COLORS.surface, borderRadius: SIZES.radius.lg,
    padding: 14, marginBottom: 10,
    borderWidth: 1, borderColor: COLORS.borderSubtle,
  },
  questCardDone: { borderColor: "rgba(74, 222, 154, 0.35)", backgroundColor: COLORS.successSurface },
  questTop: {
    flexDirection: "row", justifyContent: "space-between",
    alignItems: "flex-start", marginBottom: 4, gap: 8,
  },
  questTitleRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  questTitle: { fontSize: 15, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.text },
  questDoneBadge: {
    flexDirection: "row", alignItems: "center", gap: 3,
    backgroundColor: "rgba(74, 222, 154, 0.12)",
    paddingHorizontal: 7, paddingVertical: 2, borderRadius: SIZES.radius.full,
  },
  questDoneText: { fontSize: 10.5, color: COLORS.success, fontWeight: TYPOGRAPHY.weight.bold },
  questRewards: { flexDirection: "row", gap: 5 },
  questRewardChip: {
    flexDirection: "row", alignItems: "center", gap: 3,
    backgroundColor: COLORS.surfaceHigh,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 7, paddingVertical: 3,
  },
  questReward: { fontSize: 11, color: COLORS.text, fontWeight: TYPOGRAPHY.weight.bold },
  questRewardCoin: { fontSize: 10 },
  questDesc: { fontSize: 13, color: COLORS.textSecondary, marginBottom: 10, lineHeight: 19 },
  questBarWrapper: { flexDirection: "row", alignItems: "center", gap: 8 },
  questBar: {
    flex: 1, height: 7, backgroundColor: COLORS.border, borderRadius: 4, overflow: "hidden",
  },
  questFillWrap: { height: "100%", borderRadius: 4, overflow: "hidden" },
  questCount: { fontSize: 12, color: COLORS.textSecondary, fontWeight: TYPOGRAPHY.weight.semiBold, minWidth: 32, textAlign: "right" },

  // ── Piques ──
  piqueSubTabs: {
    flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.borderSubtle,
    backgroundColor: COLORS.surface,
  },
  piqueSubTab: {
    flex: 1, paddingVertical: 12, alignItems: "center",
    borderBottomWidth: 2, borderBottomColor: "transparent",
  },
  piqueSubTabActive: { borderBottomColor: GOLD },
  piqueSubTabText: { fontSize: 14, color: COLORS.textSecondary, fontWeight: TYPOGRAPHY.weight.semiBold },
  piqueSubTabTextActive: { color: GOLD },
  piquesList: { padding: 16, paddingBottom: 40 },
  piqueItem: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: COLORS.surface, borderRadius: SIZES.radius.md,
    padding: 14, marginBottom: 10,
    borderWidth: 1, borderColor: COLORS.borderSubtle,
    maxWidth: 480, width: "100%", alignSelf: "center",
    gap: 12,
  },
  piqueLeft: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: "rgba(252, 211, 77, 0.10)",
    justifyContent: "center", alignItems: "center",
    borderWidth: 1, borderColor: "rgba(252, 211, 77, 0.3)",
  },
  piqueMiddle: { flex: 1 },
  piqueName: { fontSize: 15, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.text },
  piqueDate: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  piqueRight: { alignItems: "flex-end" },
  piqueAmount: { fontSize: 15, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.text },
  piqueVip: { fontSize: 11, color: GOLD, fontWeight: TYPOGRAPHY.weight.semiBold, marginTop: 2 },
});
