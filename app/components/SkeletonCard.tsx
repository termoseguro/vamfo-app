/**
 * SkeletonCard — placeholder shimmer da Pista
 * ─────────────────────────────────────────────────────────────
 * Espelha a geometria real do SwipeCard (mesma largura/altura,
 * barras onde ficam nome/cidade/tags) com um sweep de luz
 * diagonal em loop. Percepção de velocidade > spinner genérico.
 */

import React, { useEffect } from "react";
import { View, StyleSheet } from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { COLORS, SIZES } from "../lib/theme";
import { CARD_W, CARD_H } from "./SwipeCard";

const SWEEP_W = CARD_W * 0.9;

export default function SkeletonCard() {
  const sweep = useSharedValue(-SWEEP_W);

  useEffect(() => {
    sweep.value = withRepeat(
      withTiming(CARD_W + SWEEP_W, { duration: 1300 }),
      -1,
      false
    );
  }, []); // eslint-disable-line

  const sweepStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: sweep.value }, { rotate: "12deg" }],
  }));

  return (
    <View style={styles.wrap}>
      <View style={styles.card}>
        {/* Conteúdo fantasma — mesma posição do SwipeCard real */}
        <View style={styles.content}>
          <View style={[styles.bar, { width: "38%", height: 22, borderRadius: 11 }]} />
          <View style={[styles.bar, { width: "62%", height: 30, marginTop: 12 }]} />
          <View style={[styles.bar, { width: "45%", height: 13, marginTop: 10 }]} />
          <View style={styles.tagsRow}>
            <View style={[styles.bar, { width: 72, height: 22, borderRadius: 11 }]} />
            <View style={[styles.bar, { width: 88, height: 22, borderRadius: 11 }]} />
            <View style={[styles.bar, { width: 60, height: 22, borderRadius: 11 }]} />
          </View>
        </View>

        {/* Sweep de luz */}
        <Animated.View style={[styles.sweep, sweepStyle]} pointerEvents="none">
          <LinearGradient
            colors={[
              "rgba(255,255,255,0)",
              "rgba(255,255,255,0.055)",
              "rgba(255,255,255,0)",
            ]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFillObject}
          />
        </Animated.View>
      </View>

      {/* Botões fantasma (nope · pique · vamfo) */}
      <View style={styles.actionsRow}>
        <View style={[styles.actionCircle, { width: 56, height: 56 }]} />
        <View style={[styles.actionCircle, { width: 68, height: 68 }]} />
        <View style={[styles.actionCircle, { width: 56, height: 56 }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
  },
  card: {
    width: CARD_W,
    height: CARD_H,
    borderRadius: SIZES.radius.xl,
    backgroundColor: COLORS.surface,
    overflow: "hidden",
  },
  content: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    padding: 20,
    paddingBottom: 26,
  },
  bar: {
    height: 16,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceHigh,
  },
  tagsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 14,
  },
  sweep: {
    position: "absolute",
    top: -CARD_H * 0.15,
    bottom: -CARD_H * 0.15,
    width: SWEEP_W,
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 22,
    marginTop: 18,
  },
  actionCircle: {
    borderRadius: 999,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
});
