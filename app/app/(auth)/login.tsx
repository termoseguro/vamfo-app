/**
 * app/(auth)/login.tsx
 *
 * Login + Recuperação de Senha — VAMFO
 * Gerencia 3 views em estado local para não empilhar rotas desnecessárias:
 *   'login'       → formulário principal
 *   'forgot'      → envia link de reset por email
 *   'forgot_sent' → confirmação de envio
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
import * as WebBrowser from "expo-web-browser";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

const EMAIL_NOT_CONFIRMED = "EMAIL_NOT_CONFIRMED";

WebBrowser.maybeCompleteAuthSession();

type View = "login" | "forgot" | "forgot_sent";

// ── Tradução de erros do Supabase ─────────────────────────────
// Retorna string de mensagem OU o sentinel EMAIL_NOT_CONFIRMED
function mapError(msg: string): string {
  if (msg.includes("Invalid login credentials"))
    return "Email ou senha incorretos. Verifique e tente novamente.";
  if (msg.includes("Email not confirmed"))
    return EMAIL_NOT_CONFIRMED; // tratado de forma especial na UI
  if (msg.includes("rate limit") || msg.includes("too many") || msg.includes("over_email_send_rate_limit"))
    return "Muitas tentativas. Aguarde alguns minutos e tente novamente.";
  if (msg.includes("For security purposes"))
    return "Por segurança, aguarde alguns segundos antes de tentar novamente.";
  if (msg.includes("Unable to validate email address") || msg.includes("invalid format"))
    return "Formato de email inválido.";
  if (msg.includes("Network") || msg.includes("fetch"))
    return "Sem conexão com a internet. Verifique sua rede.";
  return "Algo deu errado. Tente novamente.";
}

// ── Validação de email simples ────────────────────────────────
function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

// ── Componente de caixa de erro ───────────────────────────────
function ErrorBox({
  message,
  onResend,
  resending,
  resendDone,
}: {
  message: string;
  onResend?: () => void;
  resending?: boolean;
  resendDone?: boolean;
}) {
  if (!message) return null;

  const isUnconfirmed = message === EMAIL_NOT_CONFIRMED;

  return (
    <View style={s.errorBox}>
      <Text style={s.errorText}>
        {isUnconfirmed
          ? "Você ainda não confirmou seu email. Verifique sua caixa de entrada."
          : message}
      </Text>
      {isUnconfirmed && onResend && (
        resendDone ? (
          <Text style={s.resendDone}>✓ Email de confirmação reenviado!</Text>
        ) : (
          <TouchableOpacity
            style={s.resendBtn}
            onPress={onResend}
            disabled={resending}
          >
            {resending
              ? <ActivityIndicator color={COLORS.primary} size="small" />
              : <Text style={s.resendText}>Reenviar email de confirmação</Text>
            }
          </TouchableOpacity>
        )
      )}
    </View>
  );
}

// ── Input reutilizável ────────────────────────────────────────
function Input({
  placeholder,
  value,
  onChangeText,
  secureTextEntry,
  keyboardType,
  autoCapitalize,
  autoComplete,
  rightElement,
}: {
  placeholder: string;
  value: string;
  onChangeText: (v: string) => void;
  secureTextEntry?: boolean;
  keyboardType?: any;
  autoCapitalize?: any;
  autoComplete?: any;
  rightElement?: React.ReactNode;
}) {
  return (
    <View style={s.inputWrap}>
      <TextInput
        style={[s.input, rightElement ? { paddingRight: 52 } : null]}
        placeholder={placeholder}
        placeholderTextColor={COLORS.textDisabled}
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={secureTextEntry}
        keyboardType={keyboardType ?? "default"}
        autoCapitalize={autoCapitalize ?? "none"}
        autoComplete={autoComplete}
        autoCorrect={false}
        selectionColor={COLORS.primary}
      />
      {rightElement ? <View style={s.inputRight}>{rightElement}</View> : null}
    </View>
  );
}

// ─────────────────────────────────────────────────────────────
export default function Login() {
  const { signIn, sendPasswordReset, resendConfirmation } = useAuth();
  const router = useRouter();

  const [view,        setView]        = useState<View>("login");
  const [email,       setEmail]       = useState("");
  const [password,    setPassword]    = useState("");
  const [showPass,    setShowPass]    = useState(false);
  const [loading,     setLoading]     = useState(false);
  const [error,       setError]       = useState("");
  const [resending,   setResending]   = useState(false);
  const [resendDone,  setResendDone]  = useState(false);

  // Limpa erro ao digitar
  function clearError() { if (error) setError(""); setResendDone(false); }

  // ── URL de redirect (Supabase precisa ter essa URL no dashboard) ──
  function getRedirectUrl() {
    return Linking.createURL("/");
  }

  // ── Login ─────────────────────────────────────────────────────
  async function handleLogin() {
    setError("");
    if (!isValidEmail(email)) {
      setError("Informe um email válido.");
      return;
    }
    if (password.length < 6) {
      setError("A senha deve ter pelo menos 6 caracteres.");
      return;
    }
    setLoading(true);
    try {
      const { error: err } = await signIn(email.trim(), password);
      if (err) setError(mapError(err));
      // Sucesso: onAuthStateChange + _layout.tsx cuidam do redirect
    } catch {
      setError("Sem conexão com a internet. Verifique sua rede.");
    } finally {
      setLoading(false);
    }
  }

  // ── Reenviar confirmação ──────────────────────────────────────
  async function handleResend() {
    if (!email) return;
    setResending(true);
    try {
      await resendConfirmation(email.trim(), getRedirectUrl());
      setResendDone(true);
    } catch {
      // falha silenciosa — não expor detalhes de segurança
    } finally {
      setResending(false);
    }
  }

  // ── Esqueceu a senha ──────────────────────────────────────────
  async function handleForgot() {
    setError("");
    if (!isValidEmail(email)) {
      setError("Informe um email válido.");
      return;
    }
    setLoading(true);
    try {
      const { error: err } = await sendPasswordReset(email.trim(), getRedirectUrl());
      if (err) {
        setError(mapError(err));
      } else {
        setView("forgot_sent");
      }
    } catch {
      setError("Sem conexão com a internet. Verifique sua rede.");
    } finally {
      setLoading(false);
    }
  }

  // ── OAuth ─────────────────────────────────────────────────────
  async function handleSocialLogin(provider: "google" | "apple") {
    setError("");
    const { data, error: err } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: getRedirectUrl() },
    });
    if (err) { setError(mapError(err.message)); return; }
    if (data.url) await WebBrowser.openAuthSessionAsync(data.url, "vamfo://");
  }

  // ─────────────────────────────────────────────────────────────
  // VIEW: Forgot sent
  // ─────────────────────────────────────────────────────────────
  if (view === "forgot_sent") {
    return (
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
          <View style={s.inner}>
            <View style={s.sentIcon}>
              <Text style={s.sentEmoji}>✉</Text>
            </View>
            <Text style={s.sentTitle}>Email enviado!</Text>
            <Text style={s.sentBody}>
              Enviamos um link de recuperação para{"\n"}
              <Text style={s.sentEmail}>{email}</Text>
            </Text>
            <Text style={s.sentHint}>
              Clique no link do email para criar uma nova senha. Verifique também a pasta de spam.
            </Text>
            <TouchableOpacity
              style={s.btn}
              onPress={() => { setView("login"); setError(""); }}
            >
              <Text style={s.btnText}>Voltar para Login</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ─────────────────────────────────────────────────────────────
  // VIEW: Forgot password
  // ─────────────────────────────────────────────────────────────
  if (view === "forgot") {
    return (
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
          <View style={s.inner}>
            {/* Voltar */}
            <TouchableOpacity
              style={s.backBtn}
              onPress={() => { setView("login"); setError(""); }}
            >
              <Text style={s.backText}>← Voltar</Text>
            </TouchableOpacity>

            <Text style={s.title}>Recuperar{"\n"}senha</Text>
            <Text style={s.subtitle}>
              Informe seu email e enviaremos um link para criar uma nova senha.
            </Text>

            <View style={s.form}>
              <Input
                placeholder="Seu email"
                value={email}
                onChangeText={(v) => { setEmail(v); clearError(); }}
                keyboardType="email-address"
                autoComplete="email"
              />
              <ErrorBox message={error} />
              <TouchableOpacity
                style={[s.btn, loading && s.btnDisabled]}
                onPress={handleForgot}
                disabled={loading}
              >
                {loading
                  ? <ActivityIndicator color="#FFF" size="small" />
                  : <Text style={s.btnText}>Enviar link de recuperação</Text>
                }
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ─────────────────────────────────────────────────────────────
  // VIEW: Login principal
  // ─────────────────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
        <View style={s.inner}>
          {/* Marca */}
          <View style={s.header}>
            <Text style={s.logo}>VAMFO</Text>
            <Text style={s.logoSub}>Encontre alguém especial</Text>
          </View>

          {/* Formulário */}
          <View style={s.form}>
            <Input
              placeholder="Email"
              value={email}
              onChangeText={(v) => { setEmail(v); clearError(); }}
              keyboardType="email-address"
              autoComplete="email"
            />
            <Input
              placeholder="Senha"
              value={password}
              onChangeText={(v) => { setPassword(v); clearError(); }}
              secureTextEntry={!showPass}
              autoComplete="password"
              rightElement={
                <TouchableOpacity onPress={() => setShowPass((p) => !p)} hitSlop={8}>
                  <Text style={s.eyeText}>{showPass ? "Ocultar" : "Ver"}</Text>
                </TouchableOpacity>
              }
            />

            {/* Esqueceu a senha */}
            <TouchableOpacity
              style={s.forgotWrap}
              onPress={() => { setError(""); setView("forgot"); }}
            >
              <Text style={s.forgotText}>Esqueceu a senha?</Text>
            </TouchableOpacity>

            <ErrorBox
              message={error}
              onResend={handleResend}
              resending={resending}
              resendDone={resendDone}
            />

            <TouchableOpacity
              style={[s.btn, loading && s.btnDisabled]}
              onPress={handleLogin}
              disabled={loading}
            >
              {loading
                ? <ActivityIndicator color="#FFF" size="small" />
                : <Text style={s.btnText}>Entrar</Text>
              }
            </TouchableOpacity>
          </View>

          {/* Divisor */}
          <View style={s.divider}>
            <View style={s.dividerLine} />
            <Text style={s.dividerText}>ou</Text>
            <View style={s.dividerLine} />
          </View>

          {/* Social */}
          <TouchableOpacity
            style={s.socialBtn}
            onPress={() => handleSocialLogin("google")}
          >
            <Text style={s.socialText}>Continuar com Google</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[s.socialBtn, s.appleBtn]}
            onPress={() => handleSocialLogin("apple")}
          >
            <Text style={[s.socialText, s.appleText]}>Continuar com Apple</Text>
          </TouchableOpacity>

          {/* Criar conta */}
          <View style={s.footer}>
            <Text style={s.footerText}>Não tem conta? </Text>
            <TouchableOpacity onPress={() => router.push("/(auth)/signup")}>
              <Text style={s.footerLink}>Criar conta</Text>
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

  // Header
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

  // Form
  form: {
    gap: SIZES.gap.md,
  },

  // Input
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

  // Reenvio de confirmação
  resendBtn: {
    marginTop: 8,
    paddingVertical: 6,
    alignSelf: "flex-start",
  },
  resendText: {
    color: COLORS.primary,
    fontSize: SIZES.font.sm,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    textDecorationLine: "underline",
  },
  resendDone: {
    color: COLORS.success,
    fontSize: SIZES.font.sm,
    fontWeight: TYPOGRAPHY.weight.medium,
    marginTop: 8,
  },

  // Esqueceu
  forgotWrap: {
    alignSelf: "flex-end",
  },
  forgotText: {
    fontSize: SIZES.font.sm,
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.medium,
  },

  // Erro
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

  // Botão primário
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

  // Divisor
  divider: {
    flexDirection: "row",
    alignItems: "center",
    marginVertical: SIZES.padding.lg,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.border,
  },
  dividerText: {
    marginHorizontal: SIZES.padding.sm,
    color: COLORS.textDisabled,
    fontSize: SIZES.font.sm,
  },

  // Social
  socialBtn: {
    height: SIZES.component.button,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.md,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SIZES.gap.md,
  },
  socialText: {
    fontSize: SIZES.font.md,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
  appleBtn: {
    backgroundColor: "#000",
    borderColor: "#000",
  },
  appleText: { color: "#FFF" },

  // Footer
  footer: {
    flexDirection: "row",
    justifyContent: "center",
    marginTop: SIZES.padding.md,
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

  // Back button (forgot view)
  backBtn: {
    alignSelf: "flex-start",
    marginBottom: SIZES.padding.lg,
  },
  backText: {
    color: COLORS.textSecondary,
    fontSize: SIZES.font.md,
  },

  // Title (forgot view)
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
    marginBottom: SIZES.padding.lg,
  },

  // Forgot sent
  sentIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: SIZES.padding.lg,
  },
  sentEmoji: {
    fontSize: 36,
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
