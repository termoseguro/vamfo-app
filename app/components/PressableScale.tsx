/**
 * PressableScale
 * ─────────────────────────────────────────────────────────────
 * Wrapper com efeito físico de botão premium:
 *  • Press-in  → escala (0.86) com spring
 *  • Press-out → volta com spring + pulse opcional (1 → 1.14 → 1)
 *  • Haptic feedback opcional ao tocar
 * Tudo na UI-thread via Reanimated.
 */
import React from "react";
import { Pressable, StyleProp, ViewStyle } from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withSequence,
} from "react-native-reanimated";

let Haptics: any = null;
try { Haptics = require("expo-haptics"); } catch {}

type Props = {
  onPress?:     () => void;
  onLongPress?: () => void;
  disabled?:    boolean;
  style?:       StyleProp<ViewStyle>;
  scaleTo?:     number;
  /** Pulse: bounces to 1.14 then back to 1 after press */
  pulse?:       boolean;
  /** Haptic feedback style on press */
  haptic?:      "light" | "medium" | "heavy";
  /** Acessibilidade (WCAG / Apple Review / Play Console) */
  accessibilityLabel?: string;
  accessibilityHint?:  string;
  accessibilityRole?:  "button" | "link" | "imagebutton";
  children:     React.ReactNode;
};

const SPRING = { damping: 12, stiffness: 280, mass: 0.7 };
const PULSE_UP   = { damping: 8,  stiffness: 320, mass: 0.5 };
const PULSE_DOWN = { damping: 10, stiffness: 200, mass: 0.6 };

export default function PressableScale({
  onPress,
  onLongPress,
  disabled,
  style,
  scaleTo = 0.86,
  pulse = false,
  haptic,
  accessibilityLabel,
  accessibilityHint,
  accessibilityRole = "button",
  children,
}: Props) {
  const scale    = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Pressable
      onPressIn={() => {
        scale.value = withSpring(scaleTo, SPRING);
        if (haptic) Haptics?.impactAsync?.(haptic).catch(() => {});
      }}
      onPressOut={() => {
        if (pulse) {
          scale.value = withSequence(
            withSpring(1.14, PULSE_UP),
            withSpring(1, PULSE_DOWN),
          );
        } else {
          scale.value = withSpring(1, SPRING);
        }
      }}
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityRole={accessibilityRole}
      accessibilityState={{ disabled: !!disabled }}
    >
      <Animated.View style={[style, animStyle]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}
