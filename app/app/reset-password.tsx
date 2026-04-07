/**
 * app/reset-password.tsx
 *
 * Nova senha — VAMFO
 * Esta tela é acessada quando o usuário clica no link de reset de senha.
 * O Supabase (detectSessionInUrl: true) detecta o ?code= na URL,
 * troca por uma sessão e dispara o evento PASSWORD_RECOVERY.
 * O _layout.tsx escuta esse evento e redireciona para cá.
 */

import { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from "react-native";
import { useRouter } from "expo-router";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/AuthProvider";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";

function ErrorBox({ message }: { message: string }) {
  if (!message) return null;
  return (
    <View style={s.errorBox}>
      <Text style={s.errorText}>{message}</Text>
    </View>
  );
}

export default function ResetPassword() {
  const { profile, refreshProfile } = useAuth();
  const router = useRouter();

  const [password,        setPassword]        = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass,        setShowPass]        = useState(false);
  const [showConfirm,     setShowConfirm]     = useState(false);
  const [loading,         setLoading]         = useState(false);
  const [error,           setError]           = useState("");
  const [done,            setDone]            = useState(false);

  async function handleReset() {
    setError("");

    if (password.length < 6) {
      setError("A senha deve ter pelo menos 6 caracteres.");
      return;
    }
    if (password !== confirmPassword) {
      setError("As senhas não coincidem. Verifique e tente novamente.");
      return;
    }

    setLoading(true);
    try {
      const { error: err } = await supabase.auth.updateUser({ password });
      if (err) {
        setError("Não foi possível atualizar a senha. O link pode ter expirado. Solicite um novo.");
      } else {
        setDone(true);
      }
    } catch {
      setError("Sem conexão com a internet. Verifique sua rede.");
    } finally {
      setLoading(false);
    }
  }

  async function handleContinue() {
    await refreshProfile();
    // Se já tinha perfil, vai pra home; senão, onboarding
    router.replace(profile ? "/(tabs)" : "/onboarding");
  }

  // ── Concluído ─────────────────────────────────────────────────
  if (done) {
    return (
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
          <View style={s.inner}>
            <View style={s.doneCircle}>
              <Text style={s.doneMark}>✓</Text>
            </View>
            <Text style={s.title}>Senha{"\n"}atualizada!</Text>
            <Text style={s.subtitle}>
              Sua nova senha foi salva com sucesso.
            </Text>
            <TouchableOpacity style={s.btn} onPress={handleContinue}>
              <Text style={s.btnText}>Continuar</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ── Formulário ────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
        <View style={s.inner}>
          <Text style={s.eyebrow}>VAMFO</Text>
          <Text style={s.title}>Criar nova{"\n"}senha</Text>
          <Text style={s.subtitle}>
            Escolha uma senha segura com pelo menos 6 caracteres.
          </Text>

          <View style={s.form}>
            {/* Nova senha */}
            <View style={s.inputWrap}>
              <TextInput
                style={[s.input, { paddingRight: 70 }]}
                placeholder="Nova senha"
                placeholderTextColor={COLORS.textDisabled}
                value={password}
                onChangeText={(v) => { setPassword(v); setError(""); }}
                secureTextEntry={!showPass}
                autoCapitalize="none"
                autoComplete="new-password"
                autoCorrect={false}
                selectionColor={COLORS.primary}
              />
              <TouchableOpacity
                style={s.inputRight}
                onPress={() => setShowPass((p) => !p)}
                hitSlop={8}
              >
                <Text style={s.eyeText}>{showPass ? "Ocultar" : "Ver"}</Text>
              </TouchableOpacity>
            </View>

            {/* Confirmar */}
            <View style={s.inputWrap}>
              <TextInput
                style={[s.input, { paddingRight: 70 }]}
                placeholder="Confirmar nova senha"
                placeholderTextColor={COLORS.textDisabled}
                value={confirmPassword}
                onChangeText={(v) => { setConfirmPassword(v); setError(""); }}
                secureTextEntry={!showConfirm}
                autoCapitalize="none"
                autoComplete="new-password"
                autoCorrect={false}
                selectionColor={COLORS.primary}
              />
              <TouchableOpacity
                style={s.inputRight}
                onPress={() => setShowConfirm((p) => !p)}
                hitSlop={8}
              >
                <Text style={s.eyeText}>{showConfirm ? "Ocultar" : "Ver"}</Text>
              </TouchableOpacity>
            </View>

            <ErrorBox message={error} />

            <TouchableOpacity
              style={[s.btn, loading && s.btnDisabled]}
              onPress={handleReset}
              disabled={loading}
            >
              {loading
                ? <ActivityIndicator color="#FFF" size="small" />
                : <Text style={s.btnText}>Salvar nova senha</Text>
              }
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ─── Estilos ──────────────────────────────────────────────────
const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  scroll: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  inner: {
    width: "100%",
    maxWidth: 480,
    paddingHorizontal: SIZES.padding.lg,
    paddingVertical: SIZES.padding.xl,
  },

  eyebrow: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.primary,
    letterSpacing: 3,
    marginBottom: SIZES.padding.lg,
  },
  title: {
    fontSize: 36,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    lineHeight: 44,
    letterSpacing: -0.5,
    marginBottom: SIZES.padding.sm,
  },
  subtitle: {
    fontSize: SIZES.font.md,
    color: COLORS.textSecondary,
    lineHeight: 22,
    marginBottom: SIZES.padding.xl,
  },

  form: {
    gap: SIZES.gap.md,
  },

  inputWrap: {
    position: "relative",
  },
  input: {
    height: SIZES.component.input,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.md,
    paddingHorizontal: SIZES.padding.md,
    fontSize: SIZES.font.lg,
    color: COLORS.text,
  },
  inputRight: {
    position: "absolute",
    right: SIZES.padding.md,
    top: 0,
    bottom: 0,
    justifyContent: "center",
  },
  eyeText: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.medium,
  },

  errorBox: {
    backgroundColor: COLORS.errorSurface,
    borderWidth: 1,
    borderColor: COLORS.error,
    borderRadius: SIZES.radius.sm,
    paddingHorizontal: SIZES.padding.md,
    paddingVertical: SIZES.padding.sm,
  },
  errorText: {
    color: COLORS.error,
    fontSize: SIZES.font.sm,
    lineHeight: 20,
  },

  btn: {
    height: SIZES.component.buttonLg,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.xl,
    alignItems: "center",
    justifyContent: "center",
  },
  btnDisabled: { opacity: 0.5 },
  btnText: {
    color: "#FFF",
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    letterSpacing: 0.2,
  },

  // Done state
  doneCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.successSurface,
    borderWidth: 1.5,
    borderColor: COLORS.success,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: SIZES.padding.lg,
  },
  doneMark: {
    fontSize: 32,
    color: COLORS.success,
    lineHeight: 38,
  },
});
