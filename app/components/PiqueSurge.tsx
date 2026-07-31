/**
 * PiqueSurge — Press-and-Hold Golden Surge Button
 *
 * Mechanic:
 *  - Press-in → dark overlay + golden arc fills over 2s + heavy haptics
 *  - Hold to end → particle explosion + callback (send_pique)
 *  - Release early → arc regresses, nothing charged
 *
 * Uses react-native-reanimated for the arc animation (UI thread),
 * react-native-svg for the circular progress ring, and
 * RN Animated for the one-shot particle explosion.
 */

import React, { useRef, useCallback, useState } from "react";
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Animated as RNAnimated,
  Dimensions,
} from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedProps,
  withTiming,
  withSequence,
  runOnJS,
  cancelAnimation,
  Easing,
} from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";
import { Ionicons } from "@expo/vector-icons";
import { COLORS } from "../lib/theme";

let Haptics: any = null;
try {
  Haptics = require("expo-haptics");
} catch {}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// ── Config ────────────────────────────────────────────────────
const SURGE_MS = 2000;
const BTN_SIZE = 74;
const RING_SIZE = 100;
const RING_R = 43;
const CIRC = 2 * Math.PI * RING_R;
const PARTICLE_N = 16;
const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get("window");

type Props = {
  onComplete: () => void;
  disabled?: boolean;
};

export default function PiqueSurge({ onComplete, disabled }: Props) {
  const [showParticles, setShowParticles] = useState(false);

  // Reanimated: arc progress + overlay + button scale
  const progress = useSharedValue(0);
  const overlayOp = useSharedValue(0);
  const btnScale = useSharedValue(1);
  const active = useRef(false);
  const hapticsRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // RN Animated: particles (one-shot, doesn't need UI thread)
  const particles = useRef(
    Array.from({ length: PARTICLE_N }, (_, i) => ({
      anim: new RNAnimated.Value(0),
      angle: (i / PARTICLE_N) * Math.PI * 2,
      dist: 40 + Math.random() * 50,
    }))
  ).current;

  // ── Haptics loop ──────────────────────────────────────────
  const startHaptics = useCallback(() => {
    Haptics?.impactAsync?.("heavy");
    hapticsRef.current = setInterval(() => {
      Haptics?.impactAsync?.("heavy");
    }, 120);
  }, []);

  const stopHaptics = useCallback(() => {
    if (hapticsRef.current) {
      clearInterval(hapticsRef.current);
      hapticsRef.current = null;
    }
  }, []);

  // ── Particle explosion ────────────────────────────────────
  const fireParticles = useCallback(() => {
    setShowParticles(true);
    Haptics?.impactAsync?.("heavy");
    particles.forEach((p) => {
      p.anim.setValue(0);
      RNAnimated.timing(p.anim, {
        toValue: 1,
        duration: 550 + Math.random() * 250,
        useNativeDriver: true,
      }).start();
    });
    setTimeout(() => setShowParticles(false), 900);
  }, []);

  // ── Surge complete ────────────────────────────────────────
  const handleComplete = useCallback(() => {
    stopHaptics();
    fireParticles();
    // Flash the button
    btnScale.value = withSequence(
      withTiming(1.3, { duration: 150 }),
      withTiming(1, { duration: 300 })
    );
    // Fade overlay
    overlayOp.value = withTiming(0, { duration: 400 });
    progress.value = withTiming(0, { duration: 400 });
    active.current = false;
    // Notify parent after explosion starts
    setTimeout(() => onComplete(), 200);
  }, [onComplete]);

  // ── Press handlers ────────────────────────────────────────
  const handlePressIn = useCallback(() => {
    if (disabled) return;
    active.current = true;
    overlayOp.value = withTiming(0.75, { duration: 300 });
    btnScale.value = withTiming(1.08, { duration: 300 });
    progress.value = withTiming(1, {
      duration: SURGE_MS,
      easing: Easing.out(Easing.quad),
    }, (finished) => {
      if (finished && active.current) {
        runOnJS(handleComplete)();
      }
    });
    startHaptics();
  }, [disabled, handleComplete]);

  const handlePressOut = useCallback(() => {
    if (!active.current) return;
    active.current = false;
    cancelAnimation(progress);
    progress.value = withTiming(0, { duration: 250 });
    overlayOp.value = withTiming(0, { duration: 250 });
    btnScale.value = withTiming(1, { duration: 200 });
    stopHaptics();
  }, []);

  // ── Animated styles ───────────────────────────────────────
  const overlayStyle = useAnimatedStyle(() => ({
    opacity: overlayOp.value,
    pointerEvents: overlayOp.value > 0.01 ? "auto" : "none",
  }));

  const btnAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: btnScale.value }],
  }));

  const circleProps = useAnimatedProps(() => ({
    strokeDashoffset: CIRC * (1 - progress.value),
  }));

  // ── Render ────────────────────────────────────────────────
  return (
    <>
      {/* Full-screen dark overlay */}
      <Animated.View
        style={[styles.overlay, overlayStyle]}
      />

      {/* The button + ring */}
      <Animated.View style={[styles.container, btnAnimStyle]}>
        {/* SVG progress ring */}
        <View style={styles.ringWrap}>
          <Svg
            width={RING_SIZE}
            height={RING_SIZE}
            style={styles.ringSvg}
          >
            {/* Background track */}
            <Circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_R}
              stroke="rgba(245,158,11,0.15)"
              strokeWidth={4}
              fill="none"
            />
            {/* Animated progress arc */}
            <AnimatedCircle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_R}
              stroke="#FFD700"
              strokeWidth={4.5}
              fill="none"
              strokeDasharray={`${CIRC} ${CIRC}`}
              animatedProps={circleProps}
              strokeLinecap="round"
              rotation={-90}
              origin={`${RING_SIZE / 2}, ${RING_SIZE / 2}`}
            />
          </Svg>
        </View>

        {/* Pressable golden button */}
        <Pressable
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          disabled={disabled}
          style={styles.pressable}
        >
          <View style={styles.btn}>
            <View style={styles.btnGloss} />
            <Ionicons name="flash" size={26} color="#FFF" style={styles.btnIcon} />
            <Text style={styles.btnLabel}>PIQUE</Text>
          </View>
        </Pressable>

        {/* Particles */}
        {showParticles &&
          particles.map((p, i) => {
            const tx = p.anim.interpolate({
              inputRange: [0, 1],
              outputRange: [0, Math.cos(p.angle) * p.dist],
            });
            const ty = p.anim.interpolate({
              inputRange: [0, 1],
              outputRange: [0, Math.sin(p.angle) * p.dist],
            });
            const op = p.anim.interpolate({
              inputRange: [0, 0.4, 1],
              outputRange: [1, 0.9, 0],
            });
            const sc = p.anim.interpolate({
              inputRange: [0, 0.2, 1],
              outputRange: [0.4, 1.2, 0],
            });
            return (
              <RNAnimated.View
                key={i}
                style={[
                  styles.particle,
                  {
                    transform: [
                      { translateX: tx },
                      { translateY: ty },
                      { scale: sc },
                    ],
                    opacity: op,
                  },
                ]}
              />
            );
          })}
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: -SCREEN_H,
    left: -SCREEN_W,
    width: SCREEN_W * 3,
    height: SCREEN_H * 3,
    backgroundColor: "#000",
    zIndex: 90,
  },
  container: {
    width: RING_SIZE,
    height: RING_SIZE,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 91,
  },
  ringWrap: {
    position: "absolute",
    width: RING_SIZE,
    height: RING_SIZE,
  },
  ringSvg: {
    position: "absolute",
  },
  pressable: {
    width: BTN_SIZE,
    height: BTN_SIZE,
    borderRadius: BTN_SIZE / 2,
  },
  btn: {
    width: BTN_SIZE,
    height: BTN_SIZE,
    borderRadius: BTN_SIZE / 2,
    backgroundColor: "#F59E0B",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "#FBBF24",
    shadowColor: "#F59E0B",
    shadowOffset: { width: 0, height: 0 },
    shadowRadius: 18,
    shadowOpacity: 0.6,
    elevation: 14,
    overflow: "hidden",
  },
  btnGloss: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: "50%",
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  btnIcon: { zIndex: 1 },
  btnLabel: {
    fontSize: 8,
    color: "#FFF",
    fontWeight: "900",
    letterSpacing: 1.5,
    zIndex: 1,
  },
  particle: {
    position: "absolute",
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#FFD700",
    shadowColor: "#FFD700",
    shadowOffset: { width: 0, height: 0 },
    shadowRadius: 4,
    shadowOpacity: 1,
  },
});
