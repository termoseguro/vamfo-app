/**
 * StaminaSheet — Bottom sheet bonito pra recarregar stamina da IA
 *
 * Substitui Alert.alert("Stamina zerada 🪫") por uma sheet animada
 * com preço destacado, saldo do user, e CTA principal claro.
 */

import { useEffect } from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  withDelay,
  withRepeat,
  withSequence,
  interpolate,
  Extrapolation,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";

type Props = {
  visible: boolean;
  used: number;
  dailyLimit: number;
  cost: number;
  accent: string; // cor da persona (vinda de personaVisuals)
  buying: boolean;
  onBuy: () => void;
  onClose: () => void;
};

export default function StaminaSheet({
  visible, used, dailyLimit, cost, accent, buying, onBuy, onClose,
}: Props) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {visible && (
        <Content
          used={used}
          dailyLimit={dailyLimit}
          cost={cost}
          accent={accent}
          buying={buying}
          onBuy={onBuy}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}

function Content({
  used, dailyLimit, cost, accent, buying, onBuy, onClose,
}: Omit<Props, "visible">) {
  const insets = useSafeAreaInsets();

  const iconScale = useSharedValue(0.4);
  const iconPulse = useSharedValue(1);
  const titleOp   = useSharedValue(0);

  useEffect(() => {
    iconScale.value = withSpring(1, { damping: 9, stiffness: 130 });
    titleOp.value   = withDelay(200, withTiming(1, { duration: 400 }));
    iconPulse.value = withRepeat(
      withSequence(
        withTiming(1.12, { duration: 900 }),
        withTiming(1,    { duration: 900 }),
      ),
      -1,
      false
    );
  }, []); // eslint-disable-line

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: iconScale.value * iconPulse.value }],
  }));
  const titleStyle = useAnimatedStyle(() => ({
    opacity: titleOp.value,
    transform: [{ translateY: interpolate(titleOp.value, [0, 1], [12, 0], Extrapolation.CLAMP) }],
  }));

  return (
    <View style={styles.root}>
      <TouchableOpacity
        style={StyleSheet.absoluteFill}
        activeOpacity={1}
        onPress={onClose}
      />

      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
        <View style={styles.handle} />

        {/* Ícone bateria animado */}
        <Animated.View style={[styles.iconCircle, { backgroundColor: accent + "22", borderColor: accent }, iconStyle]}>
          <Ionicons name="battery-charging" size={36} color={accent} />
        </Animated.View>

        <Animated.View style={titleStyle}>
          <Text style={styles.eyebrow}>STAMINA ESGOTADA</Text>
          <Text style={styles.title}>
            Hoje você já usou{"\n"}
            <Text style={[styles.titleAccent, { color: accent }]}>
              {used}/{dailyLimit}
            </Text>{" "}
            mensagens
          </Text>
          <Text style={styles.sub}>
            A IA precisa descansar. Mas se a vibe tá boa,{"\n"}
            você pode <Text style={styles.subAccent}>recarregar com Vamfo Coins</Text>.
          </Text>
        </Animated.View>

        <View style={styles.rewardBox}>
          <View style={styles.rewardLeft}>
            <Text style={styles.rewardIcon}>🔋</Text>
            <View>
              <Text style={styles.rewardLabel}>+10 mensagens</Text>
              <Text style={styles.rewardHint}>Recarga instantânea</Text>
            </View>
          </View>
          <View style={[styles.rewardPrice, { borderColor: accent + "55" }]}>
            <Ionicons name="wallet" size={13} color={accent} />
            <Text style={[styles.rewardPriceText, { color: accent }]}>{cost}</Text>
          </View>
        </View>

        <TouchableOpacity
          style={[styles.cta, { backgroundColor: accent }, buying && { opacity: 0.6 }]}
          onPress={onBuy}
          disabled={buying}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          {buying ? (
            <ActivityIndicator color="#FFF" />
          ) : (
            <>
              <Ionicons name="flash" size={18} color="#FFF" />
              <Text style={styles.ctaText}>Recarregar Stamina</Text>
            </>
          )}
        </TouchableOpacity>

        <TouchableOpacity style={styles.ghost} onPress={onClose} disabled={buying}>
          <Text style={styles.ghostText}>Agora não</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.6)",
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
    marginBottom: 22,
  },

  iconCircle: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },

  eyebrow: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.textDisabled,
    letterSpacing: 1.6,
    textAlign: "center",
    marginBottom: 8,
  },
  title: {
    fontSize: 22,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    textAlign: "center",
    letterSpacing: -0.4,
    lineHeight: 28,
  },
  titleAccent: { letterSpacing: -0.6 },
  sub: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 21,
    marginTop: 12,
    marginBottom: 22,
  },
  subAccent: {
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },

  rewardBox: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: SIZES.radius.lg,
    padding: 14,
    marginBottom: 16,
  },
  rewardLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  rewardIcon: { fontSize: 26 },
  rewardLabel: {
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },
  rewardHint: {
    fontSize: 11,
    color: COLORS.textDisabled,
    marginTop: 1,
  },
  rewardPrice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: SIZES.radius.full,
    backgroundColor: COLORS.surface,
  },
  rewardPriceText: {
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weight.extraBold,
  },

  cta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    width: "100%",
    paddingVertical: 16,
    borderRadius: SIZES.radius.lg,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 14,
    elevation: 10,
  },
  ctaText: {
    color: "#FFF",
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: 0.2,
  },

  ghost: {
    paddingVertical: 12,
    alignItems: "center",
    marginTop: 4,
  },
  ghostText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
});
