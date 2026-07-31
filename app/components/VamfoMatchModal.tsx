/**
 * VamfoMatchModal — Tela "Deu VAMFO!" premium
 *
 * Substitui o Alert.alert("Deu VAMFO 🎉!") que aparecia em vários
 * lugares por uma celebração visual estilo Tinder match: gradient
 * dourado, fotos dos 2 users com glow, confetti, e 2 CTAs:
 *   • "Mandar mensagem" → leva pro chat
 *   • "Continuar swipando" → fecha
 *
 * Uso:
 *   <VamfoMatchModal
 *     visible={matchOpen}
 *     otherName="Júlia"
 *     otherPhotoUrl="https://..."
 *     myPhotoUrl="https://..."
 *     matchId="uuid"
 *     onSendMessage={() => router.push(`/chat/${matchId}`)}
 *     onClose={() => setMatchOpen(false)}
 *   />
 */

import { useEffect } from "react";
import {
  Modal,
  View,
  Text,
  Image,
  TouchableOpacity,
  StyleSheet,
  Dimensions,
  Platform,
} from "react-native";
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
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import { COLORS, SIZES, TYPOGRAPHY, FONTS, GRADIENTS } from "../lib/theme";

const { width: SCREEN_W } = Dimensions.get("window");
const PHOTO_SIZE = Math.min(SCREEN_W * 0.34, 140);

// ─── Helpers de cor e posições aleatórias ────────────────────────
const CONFETTI_COLORS = ["#FFD700", "#C2697A", "#D98898", "#FFFFFF", "#A78BFA"];

type Props = {
  visible: boolean;
  otherName: string;
  otherPhotoUrl?: string | null;
  myPhotoUrl?: string | null;
  onSendMessage: () => void;
  onClose: () => void;
};

export default function VamfoMatchModal({
  visible, otherName, otherPhotoUrl, myPhotoUrl,
  onSendMessage, onClose,
}: Props) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {visible && (
        <MatchContent
          otherName={otherName}
          otherPhotoUrl={otherPhotoUrl}
          myPhotoUrl={myPhotoUrl}
          onSendMessage={onSendMessage}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}

function MatchContent({
  otherName, otherPhotoUrl, myPhotoUrl, onSendMessage, onClose,
}: Omit<Props, "visible">) {
  // ── Animations ─────────────────────────────────────────────
  const titleOp     = useSharedValue(0);
  const titleScale  = useSharedValue(0.6);
  const photo1X     = useSharedValue(-PHOTO_SIZE);
  const photo2X     = useSharedValue(PHOTO_SIZE);
  const heartScale  = useSharedValue(0);
  const ctaOp       = useSharedValue(0);
  const glow        = useSharedValue(1);

  useEffect(() => {
    // O momento emocional do produto merece o haptic mais forte que existe
    if (Platform.OS !== "web") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }

    // Fotos entram dos dois lados
    photo1X.value = withSpring(0, { damping: 12, stiffness: 110 });
    photo2X.value = withSpring(0, { damping: 12, stiffness: 110 });

    // Heart no meio
    heartScale.value = withDelay(250, withSpring(1, { damping: 8, stiffness: 150 }));

    // Título com bounce
    titleOp.value    = withDelay(450, withTiming(1, { duration: 400 }));
    titleScale.value = withDelay(450, withSpring(1, { damping: 9, stiffness: 130 }));

    // CTAs
    ctaOp.value = withDelay(700, withTiming(1, { duration: 400 }));

    // Glow infinito
    glow.value = withRepeat(
      withSequence(
        withTiming(1.15, { duration: 1100 }),
        withTiming(1,    { duration: 1100 }),
      ),
      -1,
      false
    );
  }, []); // eslint-disable-line

  const photo1Style = useAnimatedStyle(() => ({
    transform: [{ translateX: photo1X.value }, { rotate: "-6deg" }],
  }));
  const photo2Style = useAnimatedStyle(() => ({
    transform: [{ translateX: photo2X.value }, { rotate: "6deg" }],
  }));
  const heartStyle = useAnimatedStyle(() => ({
    transform: [{ scale: heartScale.value }],
    opacity: heartScale.value,
  }));
  const titleStyle = useAnimatedStyle(() => ({
    opacity: titleOp.value,
    transform: [{ scale: titleScale.value }],
  }));
  const ctaStyle = useAnimatedStyle(() => ({
    opacity: ctaOp.value,
    transform: [{ translateY: interpolate(ctaOp.value, [0, 1], [16, 0], Extrapolation.CLAMP) }],
  }));
  const glowStyle = useAnimatedStyle(() => ({
    transform: [{ scale: glow.value }],
    opacity: interpolate(glow.value, [1, 1.15], [0.4, 0.7], Extrapolation.CLAMP),
  }));

  return (
    <View style={styles.root}>
      {/* Fundo: vinho profundo → quase preto (por cima do overlay translúcido) */}
      <LinearGradient
        colors={GRADIENTS.match}
        style={StyleSheet.absoluteFillObject}
        pointerEvents="none"
      />

      {/* Confetti dispersos no fundo */}
      <ConfettiLayer />

      <View style={styles.content}>
        {/* ── Fotos sobrepostas + heart ── */}
        <View style={styles.photosRow}>
          <Animated.View style={[styles.photoWrap, photo1Style]}>
            <Animated.View style={[styles.photoGlow, glowStyle]} />
            <PhotoCircle url={myPhotoUrl} />
          </Animated.View>

          <Animated.View style={[styles.heartCenter, heartStyle]}>
            <Ionicons name="heart" size={36} color="#FFF" />
          </Animated.View>

          <Animated.View style={[styles.photoWrap, photo2Style]}>
            <Animated.View style={[styles.photoGlow, glowStyle]} />
            <PhotoCircle url={otherPhotoUrl} />
          </Animated.View>
        </View>

        {/* ── Título ── */}
        <Animated.View style={titleStyle}>
          <Text style={styles.eyebrow}>É VAMFO!</Text>
          <Text style={styles.title}>
            Você e <Text style={styles.titleAccent}>{otherName}</Text>{"\n"}
            se curtiram.
          </Text>
          <Text style={styles.sub}>
            Manda o primeiro papo antes que esfrie.
          </Text>
        </Animated.View>

        {/* ── CTAs ── */}
        <Animated.View style={[styles.ctaWrap, ctaStyle]}>
          <TouchableOpacity
            style={styles.ctaPrimary}
            onPress={() => { onSendMessage(); onClose(); }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Mandar mensagem agora"
          >
            <Ionicons name="chatbubble" size={18} color="#FFF" />
            <Text style={styles.ctaPrimaryText}>Mandar mensagem</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.ctaGhost}
            onPress={onClose}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Continuar swipando"
          >
            <Text style={styles.ctaGhostText}>Continuar swipando</Text>
          </TouchableOpacity>
        </Animated.View>
      </View>

      {/* Fechar no canto */}
      <TouchableOpacity
        style={styles.closeBtn}
        onPress={onClose}
        accessibilityLabel="Fechar"
      >
        <Ionicons name="close" size={22} color={COLORS.text} />
      </TouchableOpacity>
    </View>
  );
}

function PhotoCircle({ url }: { url?: string | null }) {
  if (!url) {
    return (
      <View style={[styles.photo, styles.photoEmpty]}>
        <Ionicons name="person" size={48} color={COLORS.textDisabled} />
      </View>
    );
  }
  return <Image source={{ uri: url }} style={styles.photo} />;
}

// ════════════════════════════════════════════════════════════════
//  CONFETTI LAYER (dispersos animados)
// ════════════════════════════════════════════════════════════════
function ConfettiLayer() {
  const pieces = Array.from({ length: 24 });
  return (
    <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
      {pieces.map((_, i) => (
        <ConfettiPiece key={i} index={i} />
      ))}
    </View>
  );
}

function ConfettiPiece({ index }: { index: number }) {
  const dropY  = useSharedValue(-40);
  const driftX = useSharedValue((Math.random() - 0.5) * 80);
  const rot    = useSharedValue(Math.random() * 360);
  const op     = useSharedValue(0);

  const left  = `${Math.random() * 100}%`;
  const size  = 6 + Math.random() * 8;
  const color = CONFETTI_COLORS[index % CONFETTI_COLORS.length];
  const delay = index * 60;
  const fallDuration = 2200 + Math.random() * 1400;

  useEffect(() => {
    op.value    = withDelay(delay, withTiming(1, { duration: 200 }));
    dropY.value = withDelay(delay, withTiming(700, { duration: fallDuration }));
    rot.value   = withDelay(delay, withTiming(rot.value + 720, { duration: fallDuration }));
  }, []); // eslint-disable-line

  const style = useAnimatedStyle(() => ({
    opacity: op.value,
    transform: [
      { translateY: dropY.value },
      { translateX: driftX.value },
      { rotate: `${rot.value}deg` },
    ],
  }));

  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          top: 0,
          left: left as any,
          width: size,
          height: size * 0.45,
          backgroundColor: color,
          borderRadius: 2,
        },
        style,
      ]}
    />
  );
}

// ════════════════════════════════════════════════════════════════
//  STYLES
// ════════════════════════════════════════════════════════════════
const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: SIZES.padding.lg,
  },
  content: {
    width: "100%",
    maxWidth: 440,
    alignItems: "center",
  },

  // ── Fotos ───────────────────────────────────────────────────
  photosRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: PHOTO_SIZE + 20,
    marginBottom: 36,
  },
  photoWrap: {
    width: PHOTO_SIZE,
    height: PHOTO_SIZE,
    position: "relative",
  },
  photoGlow: {
    position: "absolute",
    top: -8,
    left: -8,
    right: -8,
    bottom: -8,
    borderRadius: (PHOTO_SIZE + 16) / 2,
    backgroundColor: "transparent",
    borderWidth: 4,
    borderColor: "#FFD700",
    shadowColor: "#FFD700",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 24,
  },
  photo: {
    width: PHOTO_SIZE,
    height: PHOTO_SIZE,
    borderRadius: PHOTO_SIZE / 2,
    borderWidth: 4,
    borderColor: "#FFF",
    backgroundColor: COLORS.surfaceHigh,
  },
  photoEmpty: {
    alignItems: "center",
    justifyContent: "center",
  },
  heartCenter: {
    position: "absolute",
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: "#FFD700",
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.7,
    shadowRadius: 16,
    elevation: 10,
    zIndex: 10,
  },

  // ── Título ──────────────────────────────────────────────────
  eyebrow: {
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#FFD700",
    letterSpacing: 4,
    textAlign: "center",
    marginBottom: 8,
  },
  title: {
    fontSize: 32,
    fontFamily: FONTS.displayBlack,
    color: "#FFF",
    textAlign: "center",
    letterSpacing: -0.8,
    lineHeight: 40,
  },
  titleAccent: {
    color: "#FFD700",
  },
  sub: {
    fontSize: 14,
    color: "#9B9BAD",
    textAlign: "center",
    marginTop: 10,
    lineHeight: 20,
  },

  // ── CTAs ────────────────────────────────────────────────────
  ctaWrap: {
    width: "100%",
    marginTop: 36,
    gap: 12,
  },
  ctaPrimary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: COLORS.primary,
    paddingVertical: 16,
    borderRadius: SIZES.radius.xl,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.6,
    shadowRadius: 18,
    elevation: 10,
  },
  ctaPrimaryText: {
    color: "#FFF",
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: 0.2,
  },
  ctaGhost: {
    paddingVertical: 14,
    alignItems: "center",
  },
  ctaGhostText: {
    color: "#9B9BAD",
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weight.medium,
  },

  // ── Close ───────────────────────────────────────────────────
  closeBtn: {
    position: "absolute",
    top: 50,
    right: 20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
});
