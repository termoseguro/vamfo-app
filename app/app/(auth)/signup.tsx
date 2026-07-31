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

import { useEffect, useState } from "react";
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

WebBrowser.maybeCompleteAuthSession();

type ViewMode = "form" | "sent";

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
  const { signUp, resendConfirmation } = useAuth();
  const router     = useRouter();

  const [view,            setView]            = useState<ViewMode>("form");
  const [email,           setEmail]           = useState("");
  const [password,        setPassword]        = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass,        setShowPass]        = useState(false);
  const [showConfirm,     setShowConfirm]     = useState(false);
  const [loading,         setLoading]         = useState(false);
  const [error,           setError]           = useState("");

  // Reenvio do email de confirmação (view "sent") com cooldown de 60s
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending,      setResending]      = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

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
        setResendCooldown(60);
        setView("sent");
      }
    } catch {
      setError("Sem conexão com a internet. Verifique sua rede.");
    } finally {
      setLoading(false);
    }
  }

  // ── Reenviar confirmação (view "sent") ──────────────────────
  async function handleResend() {
    if (resendCooldown > 0 || resending) return;
    setResending(true);
    try {
      await resendConfirmation(email.trim(), getRedirectUrl());
      setResendCooldown(60);
    } catch {
      // falha silenciosa — não expor detalhes
    } finally {
      setResending(false);
    }
  }

  // ── OAuth (cadastro em 2 toques) ────────────────────────────
  // No Supabase, signInWithOAuth cria a conta automaticamente se
  // ela não existir — mesmo fluxo serve para cadastro e login.
  async function handleSocialSignup(provider: "google" | "apple") {
    setError("");
    const { data, error: err } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: getRedirectUrl() },
    });
    if (err) { setError(mapError(err.message)); return; }
    if (data.url) await WebBrowser.openAuthSessionAsync(data.url, "vamfo://");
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

            {/* Reenviar — sem beco sem saída se o email não chegar */}
            <TouchableOpacity
              style={s.resendBtn}
              onPress={handleResend}
              disabled={resendCooldown > 0 || resending}
            >
              {resending ? (
                <ActivityIndicator color={COLORS.primary} size="small" />
              ) : (
                <Text style={[s.resendText, resendCooldown > 0 && s.resendTextDim]}>
                  {resendCooldown > 0
                    ? `Reenviar email (${resendCooldown}s)`
                    : "Reenviar email de confirmação"}
                </Text>
              )}
            </TouchableOpacity>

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

            {/* Consentimento — LGPD Art. 8º + exigência das lojas */}
            <Text style={s.consent}>
              Ao criar sua conta, você declara ter 18 anos ou mais e concorda com os{" "}
              <Text style={s.consentLink} onPress={() => router.push("/legal/termos" as any)}>
                Termos de Uso
              </Text>{" "}
              e a{" "}
              <Text style={s.consentLink} onPress={() => router.push("/legal/privacidade" as any)}>
                Política de Privacidade
              </Text>
              , incluindo o tratamento de dados sensíveis necessário para as conexões.
            </Text>
          </View>

          {/* Divisor */}
          <View style={s.divider}>
            <View style={s.dividerLine} />
            <Text style={s.dividerText}>ou</Text>
            <View style={s.dividerLine} />
          </View>

          {/* Social — cadastro em 2 toques */}
          <TouchableOpacity
            style={s.socialBtn}
            onPress={() => handleSocialSignup("google")}
          >
            <Text style={s.socialText}>Continuar com Google</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[s.socialBtn, s.appleBtn]}
            onPress={() => handleSocialSignup("apple")}
          >
            <Text style={[s.socialText, s.appleText]}>Continuar com Apple</Text>
          </TouchableOpacity>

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

  consent: {
    fontSize: 12,
    color: COLORS.textDisabled,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 4,
  },
  consentLink: {
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    textDecorationLine: "underline",
  },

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

  resendBtn: {
    alignItems: "center",
    paddingVertical: 12,
    marginBottom: SIZES.gap.md,
  },
  resendText: {
    color: COLORS.primary,
    fontSize: SIZES.font.sm,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    textDecorationLine: "underline",
  },
  resendTextDim: {
    color: COLORS.textDisabled,
    textDecorationLine: "none",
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
