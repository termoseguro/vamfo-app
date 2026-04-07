/**
 * app/(auth)/signup.tsx
 *
 * Cadastro — VAMFO
 * Apenas cria a conta (email + senha) e pede confirmação de email.
 * O onboarding (nome, fotos, etc.) acontece APÓS o login, não aqui.
 *
 * Views:
 *   'form' → formulário de cadastro
 *   'sent' → instrução de verificação de email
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
import * as Linking from "expo-linking";
import { useAuth } from "../../lib/AuthProvider";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

type View = "form" | "sent";

// ── Tradução de erros do Supabase ─────────────────────────────
function mapError(msg: string): string {
  if (msg.includes("User already registered"))
    return "Este email já está cadastrado. Tente fazer login.";
  if (msg.includes("Password should be at least 6") || msg.includes("weak_password"))
    return "A senha deve ter pelo menos 6 caracteres.";
  if (msg.includes("Unable to validate email address") || msg.includes("invalid format"))
    return "Formato de email inválido.";
  if (msg.includes("rate limit") || msg.includes("over_email_send_rate_limit"))
    return "Muitas tentativas. Aguarde alguns minutos e tente novamente.";
  if (msg.includes("signup_disabled"))
    return "Cadastro temporariamente indisponível.";
  if (msg.includes("Network") || msg.includes("fetch"))
    return "Sem conexão com a internet. Verifique sua rede.";
  return "Algo deu errado. Tente novamente.";
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function ErrorBox({ message }: { message: string }) {
  if (!message) return null;
  return (
    <View style={s.errorBox}>
      <Text style={s.errorText}>{message}</Text>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────
export default function SignUp() {
  const { signUp } = useAuth();
  const router     = useRouter();

  const [view,            setView]            = useState<View>("form");
  const [email,           setEmail]           = useState("");
  const [password,        setPassword]        = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass,        setShowPass]        = useState(false);
  const [showConfirm,     setShowConfirm]     = useState(false);
  const [loading,         setLoading]         = useState(false);
  const [error,           setError]           = useState("");

  function clearError() { if (error) setError(""); }

  // emailRedirectTo: após confirmar email, o Supabase abre este URL.
  // Com detectSessionInUrl: true, o app detecta o ?code= e faz login
  // automaticamente, então o _layout.tsx redireciona para /onboarding.
  //
  // IMPORTANTE: adicione este URL no painel da Supabase em
  //   Authentication → URL Configuration → Redirect URLs:
  //   https://seu-app.vercel.app/**   e   vamfo://**
  function getRedirectUrl() {
    return Linking.createURL("/");
  }

  async function handleSignUp() {
    setError("");

    // Validação de frontend — falhas rápidas antes de bater na API
    if (!isValidEmail(email)) {
      setError("Informe um email válido.");
      return;
    }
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
      const { error: err } = await signUp(
        email.trim(),
        password,
        getRedirectUrl()
      );
      if (err) {
        setError(mapError(err));
      } else {
        setView("sent");
      }
    } catch {
      setError("Sem conexão com a internet. Verifique sua rede.");
    } finally {
      setLoading(false);
    }
  }

  // ─────────────────────────────────────────────────────────────
  // VIEW: Email enviado
  // ─────────────────────────────────────────────────────────────
  if (view === "sent") {
    return (
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
          <View style={s.inner}>
            <View style={s.sentIcon}>
              <Text style={s.sentEmoji}>✉</Text>
            </View>

            <Text style={s.sentTitle}>Confirme seu email</Text>
            <Text style={s.sentBody}>
              Enviamos um link de confirmação para{"\n"}
              <Text style={s.sentEmail}>{email}</Text>
            </Text>
            <Text style={s.sentHint}>
              Clique no link do email para ativar sua conta.{"\n"}
              Após confirmar, você será levado automaticamente para completar seu perfil.{"\n\n"}
              Não encontrou o email? Verifique a pasta de spam.
            </Text>

            <TouchableOpacity
              style={s.btn}
              onPress={() => router.replace("/(auth)/login")}
            >
              <Text style={s.btnText}>Ir para Login</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ─────────────────────────────────────────────────────────────
  // VIEW: Formulário de cadastro
  // ─────────────────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
        <View style={s.inner}>
          {/* Voltar */}
          <TouchableOpacity
            style={s.backBtn}
            onPress={() => router.back()}
          >
            <Text style={s.backText}>← Voltar</Text>
          </TouchableOpacity>

          {/* Marca */}
          <View style={s.header}>
            <Text style={s.logo}>VAMFO</Text>
            <Text style={s.logoSub}>Crie sua conta</Text>
          </View>

          {/* Formulário */}
          <View style={s.form}>
            {/* Email */}
            <View style={s.inputWrap}>
              <TextInput
                style={s.input}
                placeholder="Email"
                placeholderTextColor={COLORS.textDisabled}
                value={email}
                onChangeText={(v) => { setEmail(v); clearError(); }}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                selectionColor={COLORS.primary}
              />
            </View>

            {/* Senha */}
            <View style={s.inputWrap}>
              <TextInput
                style={[s.input, { paddingRight: 70 }]}
                placeholder="Senha (mínimo 6 caracteres)"
                placeholderTextColor={COLORS.textDisabled}
                value={password}
                onChangeText={(v) => { setPassword(v); clearError(); }}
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

            {/* Confirmar senha */}
            <View style={s.inputWrap}>
              <TextInput
                style={[s.input, { paddingRight: 70 }]}
                placeholder="Confirmar senha"
                placeholderTextColor={COLORS.textDisabled}
                value={confirmPassword}
                onChangeText={(v) => { setConfirmPassword(v); clearError(); }}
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
              onPress={handleSignUp}
              disabled={loading}
            >
              {loading
                ? <ActivityIndicator color="#FFF" size="small" />
                : <Text style={s.btnText}>Criar conta</Text>
              }
            </TouchableOpacity>
          </View>

          {/* Login */}
          <View style={s.footer}>
            <Text style={s.footerText}>Já tem conta? </Text>
            <TouchableOpacity onPress={() => router.replace("/(auth)/login")}>
              <Text style={s.footerLink}>Fazer login</Text>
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

  backBtn: {
    alignSelf: "flex-start",
    marginBottom: SIZES.padding.lg,
  },
  backText: {
    color: COLORS.textSecondary,
    fontSize: SIZES.font.md,
  },

  header: {
    alignItems: "center",
    marginBottom: SIZES.padding.xl,
  },
  logo: {
    fontSize: 52,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.primary,
    letterSpacing: -1,
  },
  logoSub: {
    fontSize: SIZES.font.md,
    color: COLORS.textSecondary,
    marginTop: 6,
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

  footer: {
    flexDirection: "row",
    justifyContent: "center",
    marginTop: SIZES.padding.lg,
  },
  footerText: {
    color: COLORS.textSecondary,
    fontSize: SIZES.font.sm,
  },
  footerLink: {
    color: COLORS.primary,
    fontSize: SIZES.font.sm,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },

  // Email sent view
  sentIcon: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: SIZES.padding.lg,
  },
  sentEmoji: {
    fontSize: 40,
  },
  sentTitle: {
    fontSize: 28,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    textAlign: "center",
    marginBottom: SIZES.padding.sm,
  },
  sentBody: {
    fontSize: SIZES.font.md,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 22,
    marginBottom: SIZES.padding.md,
  },
  sentEmail: {
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
  },
  sentHint: {
    fontSize: SIZES.font.sm,
    color: COLORS.textDisabled,
    textAlign: "center",
    lineHeight: 20,
    marginBottom: SIZES.padding.xl,
  },
});
