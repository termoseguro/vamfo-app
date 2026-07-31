/**
 * MagnetSheet — ativação do Modo Ímã 🧲 (Fase 4, migration 060)
 *
 * Broadcast de atração (decisão do Rafa: NUNCA mira uma pessoa):
 * por 1h, quem cruzou seu caminho nas últimas 48h recebe um push
 * anônimo e vê seu card destacado em dourado no Radar.
 *
 * Estados:
 *  • inativo → explica + custo + CTA "Ligar o Ímã"
 *  • ativo   → countdown + CTA de estender (+1h)
 *  • sem coins → RPC devolve insufficient_coins e o caller manda
 *    pro paywall (que agora tem o atalho da Loja de Coins)
 */

import { useEffect, useState } from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import { COLORS, SIZES, TYPOGRAPHY, FONTS } from "../lib/theme";

const GOLD = "#FCD34D";

type Props = {
  visible: boolean;
  active: boolean;
  magnetUntil: string | null;
  cost: number;
  durationMin: number;
  activating: boolean;
  onActivate: () => void;
  onClose: () => void;
};

function remainingLabel(until: string | null): string {
  if (!until) return "";
  const diff = new Date(until).getTime() - Date.now();
  if (diff <= 0) return "encerrando...";
  const min = Math.ceil(diff / 60000);
  if (min >= 60) {
    const h = Math.floor(min / 60);
    return `${h}h ${min % 60}min restantes`;
  }
  return `${min}min restantes`;
}

export default function MagnetSheet({
  visible, active, magnetUntil, cost, durationMin, activating,
  onActivate, onClose,
}: Props) {
  const insets = useSafeAreaInsets();
  const [, forceTick] = useState(0);

  // Atualiza o countdown a cada 30s enquanto aberto e ativo
  useEffect(() => {
    if (!visible || !active) return;
    const t = setInterval(() => forceTick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [visible, active]);

  function handleActivate() {
    if (Platform.OS !== "web") {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
    onActivate();
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={s.root}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />

        <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 10 }]}>
          <View style={s.handle} />

          {/* Ícone hero */}
          <LinearGradient
            colors={["rgba(252,211,77,0.25)", "rgba(252,211,77,0.05)"]}
            style={s.heroCircle}
          >
            <Ionicons name="magnet" size={34} color={GOLD} />
          </LinearGradient>

          <Text style={s.title}>Modo Ímã</Text>

          {active ? (
            <>
              <View style={s.activePill}>
                <View style={s.activeDot} />
                <Text style={s.activePillText}>ATIVO · {remainingLabel(magnetUntil)}</Text>
              </View>
              <Text style={s.sub}>
                Quem cruzou seu caminho está te vendo em dourado no Radar.
                Quer esticar a janela?
              </Text>
            </>
          ) : (
            <Text style={s.sub}>
              Por {durationMin} minutos, todo mundo que cruzou seu caminho nas
              últimas 48h recebe um toque anônimo e vê seu card destacado em
              dourado no Radar. Aquela pessoa da academia? Ela vai saber que
              alguém do caminho dela está a fim de papo.
            </Text>
          )}

          {/* Como funciona */}
          <View style={s.rows}>
            <View style={s.row}>
              <Ionicons name="notifications-outline" size={15} color={COLORS.textSecondary} />
              <Text style={s.rowText}>Aviso anônimo — ninguém sabe que foi você até te ver no Radar</Text>
            </View>
            <View style={s.row}>
              <Ionicons name="shield-checkmark-outline" size={15} color={COLORS.textSecondary} />
              <Text style={s.rowText}>Só alcança perfis verificados que cruzaram com você de verdade</Text>
            </View>
            <View style={s.row}>
              <Ionicons name="time-outline" size={15} color={COLORS.textSecondary} />
              <Text style={s.rowText}>Ativar de novo soma +{durationMin} minutos à janela</Text>
            </View>
          </View>

          {/* CTA */}
          <TouchableOpacity
            style={[s.cta, activating && { opacity: 0.6 }]}
            onPress={handleActivate}
            disabled={activating}
            activeOpacity={0.85}
          >
            {activating ? (
              <ActivityIndicator color="#0E0E12" size="small" />
            ) : (
              <>
                <Ionicons name="magnet" size={17} color="#0E0E12" />
                <Text style={s.ctaText}>
                  {active ? `Estender +${durationMin}min` : "Ligar o Ímã"} · {cost} 🪙
                </Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity style={s.cancelBtn} onPress={onClose} disabled={activating}>
            <Text style={s.cancelText}>Agora não</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: SIZES.padding.lg,
    paddingTop: 8,
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
    alignItems: "center",
  },
  handle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: COLORS.border,
    marginBottom: 16,
  },
  heroCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(252,211,77,0.4)",
    marginBottom: 12,
  },
  title: {
    fontSize: 26,
    fontFamily: FONTS.displayBold,
    color: COLORS.text,
    marginBottom: 8,
  },
  activePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(252,211,77,0.1)",
    borderWidth: 1,
    borderColor: "rgba(252,211,77,0.4)",
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginBottom: 10,
  },
  activeDot: {
    width: 7, height: 7, borderRadius: 4,
    backgroundColor: GOLD,
  },
  activePillText: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: GOLD,
    letterSpacing: 0.6,
  },
  sub: {
    fontSize: 13.5,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 16,
  },
  rows: {
    alignSelf: "stretch",
    gap: 10,
    marginBottom: 20,
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
  },
  rowText: {
    flex: 1,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  cta: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: GOLD,
    borderRadius: SIZES.radius.xl,
    paddingVertical: 15,
    shadowColor: GOLD,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 14,
    elevation: 8,
  },
  ctaText: {
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#0E0E12",
  },
  cancelBtn: { paddingVertical: 13 },
  cancelText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
});
