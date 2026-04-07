/**
 * app/app/verification.tsx
 *
 * Verificação de Identidade — VAMFO
 * OBRIGATÓRIA. Sem pular. O app só funciona após verificação.
 *
 * Fluxo:
 *  "camera"    → câmera dentro de um oval, desafio aleatório, botão "Capturar"
 *  "uploading" → "Enviando para análise..." + ActivityIndicator
 *  "done"      → confirmação + CTA para entrar no app (aguardando aprovação)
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
  Linking as RNLinking,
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

// ─── Tela de câmera negada (SEM skip — obrigatória) ──────────
function PermissionDenied() {
  const insets = useSafeAreaInsets();

  function openSettings() {
    if (Platform.OS === "ios") {
      RNLinking.openURL("app-settings:");
    } else {
      RNLinking.openSettings();
    }
  }

  return (
    <View style={[vs.root, vs.centered, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <Text style={vs.eyebrow}>CÂMERA NECESSÁRIA</Text>
      <Text style={vs.mainTitle}>Ative o acesso{"\n"}à câmera.</Text>
      <Text style={vs.subtitle}>
        A verificação é obrigatória para usar o VAMFO.{"\n"}
        Isso garante que todos os perfis são de pessoas reais.
      </Text>
      <Text style={vs.instructionText}>
        Vá em Ajustes {">"} VAMFO {">"} Câmera e ative o acesso.{"\n"}
        Depois volte aqui.
      </Text>
      {Platform.OS !== "web" && (
        <TouchableOpacity style={vs.cta} onPress={openSettings} activeOpacity={0.85}>
          <Text style={vs.ctaText}>Abrir Ajustes</Text>
        </TouchableOpacity>
      )}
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
        Você será notificado assim que for aprovado.{"\n\n"}
        Enquanto isso, complete seu perfil para ter mais visibilidade.
      </Text>
      <TouchableOpacity style={vs.cta} onPress={onEnter} activeOpacity={0.85}>
        <Text style={vs.ctaText}>Continuar</Text>
      </TouchableOpacity>
    </View>
  );
}

// ─── Componente principal ─────────────────────────────────────
export default function Verification() {
  const { user, refreshProfile } = useAuth();
  const router     = useRouter();
  const insets     = useSafeAreaInsets();
  const cameraRef  = useRef<CameraView>(null);

  const [permission, requestPermission] = useCameraPermissions();
  const [step,       setStep]           = useState<Step>("camera");
  const [challenge]                     = useState(
    () => CHALLENGES[Math.floor(Math.random() * CHALLENGES.length)]
  );

  // Solicita permissão ao montar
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
          refreshProfile();
          router.replace("/(tabs)");
        }
      });
  }, [user]);

  // ── Captura + upload ─────────────────────────────────────────
  async function handleCapture() {
    if (!cameraRef.current || !user || step !== "camera") return;

    Haptics?.impactAsync("medium").catch(() => {});
    setStep("uploading");

    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.78,
        base64: false,
      });

      if (!photo?.uri) throw new Error("Falha ao capturar foto.");

      const response = await fetch(photo.uri);
      const blob     = await response.blob();
      const filePath = `${user.id}/selfie_${Date.now()}.jpg`;

      const { error: uploadErr } = await supabase.storage
        .from("verification-selfies")
        .upload(filePath, blob, { contentType: "image/jpeg", upsert: true });

      if (uploadErr) throw new Error(uploadErr.message);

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
    return <PermissionDenied />;
  }

  // ── Concluído ────────────────────────────────────────────────
  if (step === "done") {
    return (
      <DoneScreen
        onEnter={() => {
          refreshProfile();
          router.replace("/(tabs)");
        }}
      />
    );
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
          A verificação é obrigatória. Assim garantimos{"\n"}que todos no VAMFO são pessoas reais.
        </Text>

        {/* ── Desafio ── */}
        <Text style={vs.challenge}>{challenge}</Text>

        {/* ── Oval — câmera ── */}
        <View style={vs.ovalContainer}>
          {permission?.granted ? (
            <CameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              facing="front"
            />
          ) : (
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

        {/* Informativo — sem opção de pular */}
        <Text style={vs.infoText}>
          Sua selfie será revisada pela equipe VAMFO.{"\n"}
          Após aprovação, seu perfil aparecerá para outros usuários.
        </Text>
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

  // Oval
  ovalContainer: {
    width: OVAL_W,
    height: OVAL_H,
    borderRadius: OVAL_W / 2,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: COLORS.textSecondary,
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

  // Info text (substitui o skip)
  infoText: {
    fontSize: 12,
    color: COLORS.textDisabled,
    textAlign: "center",
    lineHeight: 18,
    marginTop: 16,
    paddingHorizontal: SIZES.padding.md,
  },

  // Instruction text (permission denied)
  instructionText: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 22,
    marginBottom: SIZES.padding.lg,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.md,
    paddingHorizontal: SIZES.padding.md,
    paddingVertical: SIZES.padding.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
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
