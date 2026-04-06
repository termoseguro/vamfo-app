/**
 * PressableScale
 * ─────────────────────────────────────────────────────────────
 * Wrapper com efeito físico de botão: pressiona → escala (0.88)
 * solta → volta com spring realista. Usa Reanimated UI-thread.
 */
import React from "react";
import { Pressable, StyleProp, ViewStyle } from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from "react-native-reanimated";

type Props = {
  onPress?:     () => void;
  onLongPress?: () => void;
  disabled?:    boolean;
  style?:       StyleProp<ViewStyle>;
  scaleTo?:     number;
  children:     React.ReactNode;
};

const SPRING = { damping: 12, stiffness: 280, mass: 0.7 };

export default function PressableScale({
  onPress,
  onLongPress,
  disabled,
  style,
  scaleTo = 0.88,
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
      }}
      onPressOut={() => {
        scale.value = withSpring(1, SPRING);
      }}
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
    >
      <Animated.View style={[style, animStyle]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}
