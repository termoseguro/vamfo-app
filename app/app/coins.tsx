/**
 * app/coins.tsx — Loja de VamfoCoins 🪙
 *
 * A economia inteira do app (Boost, Pique, Passaporte, Ímã, Stamina,
 * Revelar, Compliment) consome coins — esta é a torneira de entrada.
 *
 * Fluxo de compra (mobile):
 *  1. purchaseCoinProduct (RevenueCat consumível vamfo_coins_<id>)
 *  2. edge function credit-coins valida a transação na API do RC
 *  3. RPC credit_coin_purchase credita (service_role; idempotente)
 * Web: mostra os pacotes mas direciona para o app (sem IAP).
 */

import { useEffect, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  Platform,
  Alert,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import RAnimated, { FadeInDown } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/AuthProvider";
import { COLORS, SIZES, TYPOGRAPHY, FONTS } from "../lib/theme";
import {
  isRevenueCatAvailable,
  getCoinProducts,
  purchaseCoinProduct,
} from "../lib/revenuecat";

const GOLD = "#FCD34D";

type CoinPackage = {
  id: string;
  label_pt: string;
  coins: number;
  price_brl: number;
  is_featured: boolean;
  sort_order: number;
};

const SINKS = [
  { icon: "flash",           label: "Pique" },
  { icon: "rocket",          label: "Boost" },
  { icon: "airplane",        label: "Passaporte" },
  { icon: "magnet",          label: "Ímã" },
  { icon: "eye",             label: "Revelar no Radar" },
  { icon: "battery-charging", label: "Stamina IA" },
] as const;

export default function CoinsStore() {
  const router = useRouter();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();

  const [packages, setPackages] = useState<CoinPackage[]>([]);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [balance, setBalance] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [buying, setBuying] = useState<string | null>(null);

  const canBuy = isRevenueCatAvailable();

  useEffect(() => {
    load();
  }, [user?.id]);

  async function load() {
    setLoading(true);
    const [{ data: pkgs }, { data: walletRow }] = await Promise.all([
      supabase.rpc("get_coin_packages"),
      user
        ? supabase.from("wallet").select("vamfo_coins_balance").eq("user_id", user.id).maybeSingle()
        : Promise.resolve({ data: null } as any),
    ]);

    const list: CoinPackage[] = (pkgs ?? []) as CoinPackage[];
    setPackages(list);
    setBalance(walletRow?.vamfo_coins_balance ?? null);

    // Preços localizados da loja (fonte da verdade em mobile)
    if (list.length && canBuy) {
      const products = await getCoinProducts(list.map((p) => p.id));
      const map: Record<string, string> = {};
      products.forEach((p) => { map[p.packageId] = p.priceString; });
      setPrices(map);
    }
    setLoading(false);
  }

  async function handleBuy(pkg: CoinPackage) {
    if (buying) return;

    if (!canBuy) {
      Alert.alert(
        "Compra pelo app 📱",
        "As compras de coins são feitas pelo aplicativo no iPhone ou Android."
      );
      return;
    }

    setBuying(pkg.id);
    try {
      const purchase = await purchaseCoinProduct(pkg.id);
      if (!purchase.ok) {
        if (!purchase.cancelled) {
          Alert.alert("Ops", "Não foi possível concluir a compra. Tente novamente.");
        }
        return;
      }

      // Validação + crédito no servidor (anti-spoof)
      const { data, error } = await supabase.functions.invoke("credit-coins", {
        body: {
          package_id: pkg.id,
          transaction_id: purchase.transactionId,
          store: Platform.OS === "android" ? "play_store" : "app_store",
        },
      });

      if (error || !data?.success) {
        Alert.alert(
          "Quase lá",
          "Sua compra foi feita mas o crédito está pendente. Reabra a loja em instantes — se não aparecer, fale com o suporte."
        );
        return;
      }

      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      setBalance(data.new_balance ?? null);
      Alert.alert(
        "Coins na conta! 🪙",
        `+${data.coins_granted ?? pkg.coins} VamfoCoins adicionadas. Bom proveito!`
      );
    } finally {
      setBuying(null);
    }
  }

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Loja de Coins</Text>
        <View style={s.backBtn} />
      </View>

      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        {/* Saldo atual */}
        <RAnimated.View entering={FadeInDown.duration(260)}>
          <LinearGradient
            colors={["rgba(252,211,77,0.14)", "rgba(252,211,77,0.03)"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={s.balanceCard}
          >
            <Text style={s.balanceLabel}>SEU SALDO</Text>
            <View style={s.balanceRow}>
              <Text style={s.balanceCoin}>🪙</Text>
              <Text style={s.balanceValue}>
                {balance !== null ? balance.toLocaleString("pt-BR") : "—"}
              </Text>
            </View>
          </LinearGradient>
        </RAnimated.View>

        {loading ? (
          <ActivityIndicator size="large" color={GOLD} style={{ marginTop: 40 }} />
        ) : (
          <View style={s.grid}>
            {packages.map((pkg, i) => {
              const price = prices[pkg.id] ?? `R$ ${pkg.price_brl.toFixed(2).replace(".", ",")}`;
              const isBuying = buying === pkg.id;
              return (
                <RAnimated.View
                  key={pkg.id}
                  entering={FadeInDown.duration(260).delay(80 + i * 60)}
                  style={s.cardWrap}
                >
                  <TouchableOpacity
                    style={[s.card, pkg.is_featured && s.cardFeatured]}
                    onPress={() => handleBuy(pkg)}
                    disabled={!!buying}
                    activeOpacity={0.82}
                  >
                    {pkg.is_featured && (
                      <View style={s.featuredBadge}>
                        <Text style={s.featuredText}>MAIS ESCOLHIDO</Text>
                      </View>
                    )}
                    <Text style={s.cardCoin}>🪙</Text>
                    <Text style={s.cardAmount}>{pkg.coins.toLocaleString("pt-BR")}</Text>
                    <Text style={s.cardLabel}>{pkg.label_pt}</Text>
                    <View style={[s.priceBtn, pkg.is_featured && s.priceBtnFeatured]}>
                      {isBuying ? (
                        <ActivityIndicator size="small" color={pkg.is_featured ? "#0E0E12" : COLORS.text} />
                      ) : (
                        <Text style={[s.priceText, pkg.is_featured && s.priceTextFeatured]}>
                          {price}
                        </Text>
                      )}
                    </View>
                  </TouchableOpacity>
                </RAnimated.View>
              );
            })}
          </View>
        )}

        {/* Aviso web */}
        {!canBuy && !loading && (
          <RAnimated.View entering={FadeInDown.duration(260).delay(300)} style={s.webNote}>
            <Ionicons name="phone-portrait-outline" size={15} color={COLORS.textSecondary} />
            <Text style={s.webNoteText}>
              Compras são concluídas pelo app no iPhone ou Android.
            </Text>
          </RAnimated.View>
        )}

        {/* Em que gastar */}
        <RAnimated.View entering={FadeInDown.duration(260).delay(340)} style={s.sinksCard}>
          <Text style={s.sinksTitle}>Suas coins valem por:</Text>
          <View style={s.sinksRow}>
            {SINKS.map((sk) => (
              <View key={sk.label} style={s.sinkChip}>
                <Ionicons name={sk.icon as any} size={13} color={COLORS.primaryLight} />
                <Text style={s.sinkText}>{sk.label}</Text>
              </View>
            ))}
          </View>
          <Text style={s.sinksHint}>
            Você também ganha coins de graça nas missões da Jornada, completando o
            perfil e comprovando encontros do Trato.
          </Text>
        </RAnimated.View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SIZES.padding.md,
    height: 52,
  },
  backBtn: { width: 40, height: 40, justifyContent: "center" },
  headerTitle: {
    fontSize: 18,
    fontFamily: FONTS.displayBold,
    color: COLORS.text,
  },
  scroll: {
    padding: SIZES.padding.lg,
    paddingBottom: 48,
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
  },

  balanceCard: {
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: "rgba(252,211,77,0.3)",
    padding: 18,
    marginBottom: 18,
  },
  balanceLabel: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: GOLD,
    letterSpacing: 1.6,
    marginBottom: 6,
  },
  balanceRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  balanceCoin: { fontSize: 26 },
  balanceValue: {
    fontSize: 34,
    fontFamily: FONTS.displayBold,
    color: COLORS.text,
  },

  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  cardWrap: { width: "48%", flexGrow: 1 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    alignItems: "center",
    paddingVertical: 18,
    paddingHorizontal: 12,
    gap: 4,
  },
  cardFeatured: {
    borderColor: "rgba(252,211,77,0.5)",
    backgroundColor: "rgba(252,211,77,0.05)",
    shadowColor: GOLD,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 4,
  },
  featuredBadge: {
    position: "absolute",
    top: -9,
    backgroundColor: GOLD,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  featuredText: {
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#0E0E12",
    letterSpacing: 0.8,
  },
  cardCoin: { fontSize: 30, marginTop: 6 },
  cardAmount: {
    fontSize: 26,
    fontFamily: FONTS.displayBold,
    color: COLORS.text,
  },
  cardLabel: {
    fontSize: 11,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  priceBtn: {
    marginTop: 10,
    backgroundColor: COLORS.surfaceHigh,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 18,
    paddingVertical: 9,
    minWidth: 96,
    alignItems: "center",
  },
  priceBtnFeatured: { backgroundColor: GOLD },
  priceText: {
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
  },
  priceTextFeatured: { color: "#0E0E12" },

  webNote: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    marginTop: 18,
  },
  webNoteText: { fontSize: 12, color: COLORS.textSecondary },

  sinksCard: {
    marginTop: 24,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 16,
  },
  sinksTitle: {
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    marginBottom: 10,
  },
  sinksRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  sinkChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.primarySurface,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  sinkText: {
    fontSize: 11.5,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  sinksHint: {
    fontSize: 11.5,
    color: COLORS.textDisabled,
    lineHeight: 17,
    marginTop: 12,
  },
});
