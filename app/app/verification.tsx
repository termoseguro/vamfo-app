/**
 * app/app/verification.tsx
 *
 * Verificação de Identidade — VAMFO
 * Clean & Trustworthy. Sem elementos gamer ou neon.
 *
 * Fluxo:
 *  "camera"    → câmera dentro de um oval estático, desafio aleatório, botão "Capturar"
 *  "uploading" → botão passa a "Enviando para análise..." + ActivityIndicator
 *  "done"      → confirmação + CTA para entrar no app
 */

import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Platform,
  Dimensions,
  ScrollView,
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAuth } from "../lib/AuthProvider";
import { supabase } from "../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";

// ─── Haptics ──────────────────────────────────────────────────
let Haptics: any = null;
try { Haptics = require("expo-haptics"); } catch (_) {}

// ─── Constantes ───────────────────────────────────────────────
const { width: W } = Dimensions.get("window");
// Oval com proporção 3:4 — sóbrio, não exagerado
const OVAL_W = Math.min(W - 80, 240);
const OVAL_H = OVAL_W * 1.33;

const CHALLENGES = [
  "Faça o sinal de Paz e Amor ✌️",
  "Sorria de orelha a orelha 😁",
  "Dê uma joinha para cima 👍",
  "Acene com a mão direita 👋",
  "Coloque a mão no queixo pensativo 🤔",
];

type Step = "camera" | "uploading" | "done";

// ─── Tela de câmera negada ────────────────────────────────────
function PermissionDenied({ onSkip }: { onSkip: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[vs.root, vs.centered, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <Text style={vs.eyebrow}>CÂMERA NECESSÁRIA</Text>
      <Text style={vs.mainTitle}>Acesso à câmera{"\n"}negado.</Text>
      <Text style={vs.subtitle}>
        Ative o acesso à câmera nas configurações do dispositivo para continuar com a verificação.
      </Text>
      <TouchableOpacity style={vs.cta} onPress={onSkip} activeOpacity={0.85}>
        <Text style={vs.ctaText}>Entrar sem verificar</Text>
      </TouchableOpacity>
    </View>
  );
}

// ─── Tela de conclusão ────────────────────────────────────────
function DoneScreen({ onEnter }: { onEnter: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[vs.root, vs.centered, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <View style={vs.doneIconCircle}>
        <Text style={vs.doneCheck}>✓</Text>
      </View>
      <Text style={vs.eyebrow}>ENVIADO COM SUCESSO</Text>
      <Text style={vs.mainTitle}>Foto{"\n"}recebida.</Text>
      <Text style={vs.subtitle}>
        Sua verificação está em análise.{"\n"}
        Você já pode explorar o VAMFO enquanto isso.
      </Text>
      <TouchableOpacity style={vs.cta} onPress={onEnter} activeOpacity={0.85}>
        <Text style={vs.ctaText}>Entrar na Pista</Text>
      </TouchableOpacity>
    </View>
  );
}

// ─── Componente principal ─────────────────────────────────────
export default function Verification() {
  const { user }   = useAuth();
  const router     = useRouter();
  const insets     = useSafeAreaInsets();
  const cameraRef  = useRef<CameraView>(null);

  const [permission, requestPermission] = useCameraPermissions();
  const [step,       setStep]           = useState<Step>("camera");
  const [challenge]                     = useState(
    () => CHALLENGES[Math.floor(Math.random() * CHALLENGES.length)]
  );

  // Solicita permissão ao montar, se ainda não foi decidida
  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) {
      requestPermission();
    }
  }, [permission]);

  // Se já tem verificação pendente ou aprovada, entra direto
  useEffect(() => {
    if (!user) return;
    supabase
      .from("verification_requests")
      .select("status")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.status === "pending" || data?.status === "approved") {
          router.replace("/(tabs)");
        }
      });
  }, [user]);

  // ── Captura + upload ─────────────────────────────────────────
  async function handleCapture() {
    if (!cameraRef.current || !user || step !== "camera") return;

    Haptics?.impactAsync("medium").catch(() => {});
    setStep("uploading"); // ← botão muda para "Enviando..."

    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.78,
        base64: false,
      });

      if (!photo?.uri) throw new Error("Falha ao capturar foto.");

      // Upload para Supabase Storage
      const response = await fetch(photo.uri);
      const blob     = await response.blob();
      const filePath = `${user.id}/selfie_${Date.now()}.jpg`;

      const { error: uploadErr } = await supabase.storage
        .from("verification-selfies")
        .upload(filePath, blob, { contentType: "image/jpeg", upsert: true });

      if (uploadErr) throw new Error(uploadErr.message);

      // Registra pedido de verificação (status = 'pending' por padrão)
      const { error: insertErr } = await supabase
        .from("verification_requests")
        .insert({
          user_id:        user.id,
          challenge_text: challenge,
          photo_path:     filePath,
        });

      if (insertErr) throw new Error(insertErr.message);

      Haptics?.notificationAsync("success").catch(() => {});
      setStep("done");

    } catch (err: any) {
      Alert.alert("Ops", err.message ?? "Tente novamente.");
      setStep("camera");
    }
  }

  // ── Câmera negada permanentemente ───────────────────────────
  if (permission && !permission.granted && !permission.canAskAgain) {
    return <PermissionDenied onSkip={() => router.replace("/(tabs)")} />;
  }

  // ── Concluído ────────────────────────────────────────────────
  if (step === "done") {
    return <DoneScreen onEnter={() => router.replace("/(tabs)")} />;
  }

  // ── Câmera / Uploading ────────────────────────────────────────
  const isUploading = step === "uploading";

  return (
    <View style={[vs.root, { paddingTop: insets.top }]}>
      <ScrollView
        contentContainerStyle={[
          vs.inner,
          { paddingBottom: Math.max(insets.bottom, 16) + 16 },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEnabled={false}
      >
        {/* ── Header ── */}
        <Text style={vs.eyebrow}>VERIFICAÇÃO DE IDENTIDADE</Text>
        <Text style={vs.mainTitle}>Confirme que{"\n"}você é real.</Text>
        <Text style={vs.subtitle}>
          Copie o gesto abaixo para confirmarmos que você é real.
        </Text>

        {/* ── Desafio ── */}
        <Text style={vs.challenge}>{challenge}</Text>

        {/* ── Oval — câmera estática sem scan nem HUD ── */}
        <View style={vs.ovalContainer}>
          {permission?.granted ? (
            <CameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              facing="front"
            />
          ) : (
            // Enquanto aguarda permissão
            <View style={[StyleSheet.absoluteFill, vs.ovalPlaceholder]}>
              <ActivityIndicator color={COLORS.textDisabled} />
            </View>
          )}
        </View>

        {/* ── CTA: Capturar / Enviando ── */}
        <TouchableOpacity
          style={[vs.cta, isUploading && vs.ctaUploading]}
          onPress={handleCapture}
          disabled={isUploading}
          activeOpacity={0.85}
        >
          {isUploading ? (
            <View style={vs.loadingRow}>
              <ActivityIndicator color="#FFF" size="small" />
              <Text style={[vs.ctaText, { marginLeft: 10 }]}>
                Enviando para análise...
              </Text>
            </View>
          ) : (
            <Text style={vs.ctaText}>Capturar foto</Text>
          )}
        </TouchableOpacity>

        {/* ── Skip ── */}
        {!isUploading && (
          <TouchableOpacity
            style={vs.skipBtn}
            onPress={() => router.replace("/(tabs)")}
          >
            <Text style={vs.skipText}>Verificar depois</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </View>
  );
}

// ─── Estilos ─────────────────────────────────────────────────
const vs = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  centered: {
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: SIZES.padding.lg,
  },
  inner: {
    alignItems: "center",
    paddingHorizontal: SIZES.padding.lg,
    paddingTop: SIZES.padding.lg,
    flexGrow: 1,
    maxWidth: 420,
    alignSelf: "center",
    width: "100%",
  },

  // Tipografia
  eyebrow: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textDisabled,
    letterSpacing: 2,
    textTransform: "uppercase",
    marginBottom: 12,
    textAlign: "center",
  },
  mainTitle: {
    fontSize: 34,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    textAlign: "center",
    lineHeight: 42,
    letterSpacing: -0.5,
    marginBottom: 10,
  },
  subtitle: {
    fontSize: 15,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 23,
    marginBottom: 20,
  },
  challenge: {
    fontSize: 20,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
    textAlign: "center",
    marginBottom: 28,
  },

  // Oval — borda simples, sem glow
  ovalContainer: {
    width: OVAL_W,
    height: OVAL_H,
    borderRadius: OVAL_W / 2,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: COLORS.textSecondary,   // conforme spec: 2px textSecondary, sem neon
    backgroundColor: COLORS.surface,
    marginBottom: 32,
  },
  ovalPlaceholder: {
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: COLORS.surface,
  },

  // Botão CTA
  cta: {
    width: "100%",
    height: SIZES.component.buttonLg,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.xl,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaUploading: {
    opacity: 0.75,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  ctaText: {
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: "#FFF",
    letterSpacing: 0.2,
  },

  // Skip
  skipBtn: {
    paddingVertical: 14,
    paddingHorizontal: 24,
    marginTop: 4,
  },
  skipText: {
    fontSize: 13,
    color: COLORS.textDisabled,
    textAlign: "center",
  },

  // Done screen
  doneIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.successSurface,
    borderWidth: 1.5,
    borderColor: COLORS.success,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 24,
  },
  doneCheck: {
    fontSize: 32,
    color: COLORS.success,
    lineHeight: 38,
  },
});
