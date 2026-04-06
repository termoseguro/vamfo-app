/**
 * lib/OTratoModal.tsx
 *
 * Bottom Sheet Premium — O Trato
 *
 * Fluxo de aceite (mobile com biometria):
 *   1. Lê os bullets de consentimento
 *   2. Toca "Selar com biometria" → OS mostra Face ID / fingerprint
 *   3. Sucesso → onAccept(biometricConfirmed: true)
 *
 * Fluxo de aceite (web / sem biometria):
 *   1. Lê os bullets
 *   2. Marca o checkbox de declaração
 *   3. Toca "Confirmar" → onAccept(biometricConfirmed: false)
 *
 * Proposta: só mostra estado de espera (nenhuma ação do proposer aqui).
 */

import { useEffect, useState } from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { COLORS, SIZES, TYPOGRAPHY } from "./theme";

// ── Importação graceful de expo-local-authentication ─────────
let LocalAuth: typeof import("expo-local-authentication") | null = null;
try { LocalAuth = require("expo-local-authentication"); } catch (_) {}

export const TRATO_VERSION = "v1.1";

// Texto canônico — deve ter hash SHA-256 idêntico ao de trato_terms.v1.1
export const TRATO_TEXT =
`VAMFO — O TRATO v1.1

Registro de Intenção Consensual e Segurança Mútua

Ao confirmar O Trato, você e a outra pessoa declaram conjuntamente que:

1. VOLUNTARIEDADE — Este encontro é inteiramente voluntário. Nenhuma das partes está sob coação, pressão ou qualquer forma de incapacidade mental ou física no momento da confirmação.

2. CONSENTIMENTO CONTÍNUO — O sim de agora não autoriza nenhum ato específico durante o encontro. O consentimento deve ser dado explicitamente a cada momento e pode ser retirado a qualquer hora, sem necessidade de justificativa.

3. REVOGAÇÃO — Qualquer uma das partes pode revogar este registro a qualquer momento pelo chat, inclusive durante o encontro. A revogação não apaga o histórico de boa-fé.

4. IDENTIFICAÇÃO BIOMÉTRICA — A confirmação por biometria (Face ID, leitura digital ou equivalente) vincula este aceite à pessoa física titular do dispositivo, constituindo assinatura eletrônica avançada nos termos do Art. 4°, II da Lei 14.063/2020.

5. VALIDADE JURÍDICA — Este log é armazenado de forma imutável e criptograficamente verificável (hash SHA-256). Pode ser utilizado como evidência de boa-fé em disputas legais conforme o Marco Civil da Internet (Lei 12.965/2014) e o CPC Art. 369.

6. PRIVACIDADE — Identidade, timestamps, endereço IP e informações do dispositivo são tratados exclusivamente conforme a LGPD (Lei 13.709/2018). Acessíveis apenas às partes envolvidas e, mediante ordem judicial, a autoridades competentes.

Este registro documenta a intenção mútua de um encontro consensual. Não substitui o consentimento contínuo durante o encontro.`;

// Bullets limpos (sem juridiquês) mostrados antes do aceite
const CONSENT_BULLETS = [
  'O seu "sim" agora não te obriga a nada no encontro.',
  "O consentimento é contínuo — você pode cancelar a qualquer momento por aqui.",
  "Nenhum ato específico é autorizado por este convite.",
];

// Ícone do método de biometria (Face ID vs fingerprint)
const AuthTypes = {
  FINGERPRINT: 1,
  FACIAL_RECOGNITION: 2,
  IRIS: 3,
} as const;

// ─────────────────────────────────────────────────────────────

type Props = {
  visible:    boolean;
  otherName:  string;
  mode:       "propose" | "accept";
  /** biometricConfirmed=true quando Face ID / fingerprint foi usado */
  onAccept?:  (biometricConfirmed: boolean) => Promise<void>;
  onClose:    () => void;
};

export function OTratoModal({ visible, otherName, mode, onAccept, onClose }: Props) {
  const insets = useSafeAreaInsets();

  const [loading,          setLoading]          = useState(false);
  const [legalOpen,        setLegalOpen]        = useState(false);
  const [bioAvailable,     setBioAvailable]     = useState<boolean | null>(null);
  const [bioType,          setBioType]          = useState<number>(AuthTypes.FINGERPRINT);
  const [bioError,         setBioError]         = useState(false);
  const [declaration,      setDeclaration]      = useState(false); // fallback web/sem bio

  // Detecta biometria disponível ao abrir o modal em modo accept
  useEffect(() => {
    if (!visible || mode !== "accept") return;
    setBioError(false);
    setDeclaration(false);
    setLegalOpen(false);

    if (!LocalAuth || Platform.OS === "web") {
      setBioAvailable(false);
      return;
    }

    (async () => {
      const hasHw = await LocalAuth!.hasHardwareAsync();
      if (!hasHw) { setBioAvailable(false); return; }

      const enrolled = await LocalAuth!.isEnrolledAsync();
      setBioAvailable(enrolled);

      if (enrolled) {
        const types = await LocalAuth!.supportedAuthenticationTypesAsync();
        if (types.includes(AuthTypes.FACIAL_RECOGNITION)) {
          setBioType(AuthTypes.FACIAL_RECOGNITION);
        } else {
          setBioType(AuthTypes.FINGERPRINT);
        }
      }
    })();
  }, [visible, mode]);

  // ── Label do CTA baseado no método de biometria ──────────────
  const bioLabel = bioType === AuthTypes.FACIAL_RECOGNITION
    ? "Selar com Face ID"
    : "Selar com Biometria";

  async function handleConfirm() {
    if (!onAccept) return;
    setBioError(false);
    setLoading(true);

    // Caminho 1: biometria disponível
    if (bioAvailable && LocalAuth) {
      const result = await LocalAuth.authenticateAsync({
        promptMessage: "Confirme para selar O Trato",
        cancelLabel:   "Cancelar",
        // Sem fallback de PIN — biometria é o requisito
        disableDeviceFallback: true,
      });

      if (!result.success) {
        setLoading(false);
        setBioError(true);
        return;
      }

      await onAccept(true);
      setLoading(false);
      return;
    }

    // Caminho 2: web / sem biometria — exige declaração explícita
    if (!declaration) {
      setLoading(false);
      return;
    }

    await onAccept(false);
    setLoading(false);
  }

  function handleClose() {
    if (loading) return; // bloqueia fechar durante a operação
    setLegalOpen(false);
    setBioError(false);
    setDeclaration(false);
    onClose();
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <View style={m.root}>
        {/* Tap fora fecha (exceto durante loading) */}
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={handleClose}
        />

        <View style={[m.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={m.handle} />

          {mode === "accept" ? (
            // ── ACCEPT ───────────────────────────────────────────
            <ScrollView
              showsVerticalScrollIndicator={false}
              bounces={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Header */}
              <Text style={m.eyebrow}>CONVITE</Text>
              <Text style={m.title}>Você foi{"\n"}convidado(a).</Text>
              <Text style={m.byLine}>
                por <Text style={m.byLineName}>{otherName}</Text>
              </Text>

              <View style={m.divider} />

              {/* Copy empoderador */}
              <Text style={m.sectionTitle}>O que é O Trato?</Text>
              <Text style={m.body}>
                É a nossa promessa de um encontro foda e seguro.{"\n"}
                A regra é simples:{" "}
                <Text style={m.bodyBold}>respeito mútuo do início ao fim.</Text>
              </Text>

              {/* Bullets */}
              <View style={m.bulletList}>
                {CONSENT_BULLETS.map((bullet, i) => (
                  <View key={i} style={m.bulletRow}>
                    <View style={m.bulletDot} />
                    <Text style={m.bulletText}>{bullet}</Text>
                  </View>
                ))}
              </View>

              {/* Erro de biometria */}
              {bioError && (
                <View style={m.bioErrorBox}>
                  <Text style={m.bioErrorText}>
                    Biometria necessária para selar O Trato. Tente novamente.
                  </Text>
                </View>
              )}

              {/* Fallback web / sem biometria: checkbox de declaração */}
              {bioAvailable === false && (
                <TouchableOpacity
                  style={m.declarationRow}
                  onPress={() => setDeclaration((v) => !v)}
                  activeOpacity={0.7}
                >
                  <View style={[m.checkbox, declaration && m.checkboxChecked]}>
                    {declaration && <Text style={m.checkmark}>✓</Text>}
                  </View>
                  <Text style={m.declarationText}>
                    Estou em plena capacidade e aceito este encontro de livre e espontânea vontade.
                  </Text>
                </TouchableOpacity>
              )}

              {/* CTA principal */}
              {bioAvailable !== null && (
                <TouchableOpacity
                  style={[
                    m.cta,
                    (loading || (bioAvailable === false && !declaration)) && m.ctaDim,
                  ]}
                  onPress={handleConfirm}
                  disabled={loading || (bioAvailable === false && !declaration)}
                  activeOpacity={0.85}
                >
                  {loading ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <Text style={m.ctaText}>
                      {bioAvailable ? bioLabel : "Confirmar Encontro"}
                    </Text>
                  )}
                </TouchableOpacity>
              )}

              {/* Skeleton enquanto detecta biometria */}
              {bioAvailable === null && (
                <View style={[m.cta, m.ctaDim]}>
                  <ActivityIndicator color="#FFF" />
                </View>
              )}

              {/* Legal micro-link */}
              <View style={m.legalMicroRow}>
                <Text style={m.legalMicro}>Ao confirmar, você concorda com as </Text>
                <TouchableOpacity onPress={() => setLegalOpen((v) => !v)}>
                  <Text style={m.legalLink}>
                    Diretrizes de Segurança{legalOpen ? " ▲" : " ▼"}
                  </Text>
                </TouchableOpacity>
                <Text style={m.legalMicro}>.</Text>
              </View>

              {/* Texto legal expansível */}
              {legalOpen && (
                <View style={m.legalBox}>
                  <ScrollView
                    style={{ maxHeight: 200 }}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator
                  >
                    <Text style={m.legalText}>{TRATO_TEXT}</Text>
                  </ScrollView>
                </View>
              )}

              {/* Declinar */}
              <TouchableOpacity style={m.declineBtn} onPress={handleClose} disabled={loading}>
                <Text style={m.declineText}>Agora não</Text>
              </TouchableOpacity>

              <View style={{ height: 8 }} />
            </ScrollView>
          ) : (
            // ── PROPOSE: estado de espera ─────────────────────────
            <View style={m.waitContent}>
              <Text style={m.waitEyebrow}>CONVITE ENVIADO</Text>
              <Text style={m.waitTitle}>Aguardando{"\n"}confirmação.</Text>
              <Text style={m.waitSub}>
                Assim que{" "}
                <Text style={m.waitName}>{otherName}</Text>
                {" "}confirmar, você será notificado(a).
              </Text>
              <TouchableOpacity
                style={m.waitCloseBtn}
                onPress={handleClose}
                activeOpacity={0.8}
              >
                <Text style={m.waitCloseBtnText}>Fechar</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

// ─── Styles ──────────────────────────────────────────────────
const m = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.50)",
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: SIZES.padding.lg,
    paddingTop: 12,
    maxHeight: "92%",
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: "center",
    marginBottom: 28,
  },

  // ── Header ──────────────────────────────────────────────────
  eyebrow: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.primary,
    letterSpacing: 2,
    textTransform: "uppercase",
    marginBottom: 10,
  },
  title: {
    fontSize: 36,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    lineHeight: 44,
    letterSpacing: -0.5,
    marginBottom: 6,
  },
  byLine: {
    fontSize: 16,
    color: COLORS.textSecondary,
    marginBottom: 24,
  },
  byLineName: {
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
  },

  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.border,
    marginBottom: 24,
  },

  // ── Copy ────────────────────────────────────────────────────
  sectionTitle: {
    fontSize: 18,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    marginBottom: 8,
  },
  body: {
    fontSize: 15,
    color: COLORS.textSecondary,
    lineHeight: 23,
    marginBottom: 20,
  },
  bodyBold: {
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
  },

  // ── Bullets ─────────────────────────────────────────────────
  bulletList: {
    marginBottom: 24,
    gap: 12,
  },
  bulletRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.primary,
    marginTop: 8,
    flexShrink: 0,
  },
  bulletText: {
    flex: 1,
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 21,
  },

  // ── Erro biometria ───────────────────────────────────────────
  bioErrorBox: {
    backgroundColor: COLORS.errorSurface,
    borderRadius: SIZES.radius.md,
    padding: 12,
    marginBottom: 16,
  },
  bioErrorText: {
    fontSize: 13,
    color: COLORS.error,
    lineHeight: 20,
    textAlign: "center",
  },

  // ── Fallback checkbox ────────────────────────────────────────
  declarationRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginBottom: 20,
    paddingHorizontal: 4,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    marginTop: 1,
  },
  checkboxChecked: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  checkmark: {
    fontSize: 13,
    color: "#FFF",
    fontWeight: TYPOGRAPHY.weight.bold,
    lineHeight: 16,
  },
  declarationText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 20,
  },

  // ── CTA ─────────────────────────────────────────────────────
  cta: {
    height: SIZES.component.buttonLg,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.xl,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  ctaDim: { opacity: 0.4 },
  ctaText: {
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: "#FFF",
    letterSpacing: 0.2,
  },

  // ── Legal micro ─────────────────────────────────────────────
  legalMicroRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8,
  },
  legalMicro: {
    fontSize: 11,
    color: COLORS.textDisabled,
  },
  legalLink: {
    fontSize: 11,
    color: COLORS.textSecondary,
    textDecorationLine: "underline",
  },
  legalBox: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.md,
    padding: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  legalText: {
    fontSize: 11,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },

  // ── Decline ─────────────────────────────────────────────────
  declineBtn: {
    alignItems: "center",
    paddingVertical: 14,
  },
  declineText: {
    fontSize: 14,
    color: COLORS.textDisabled,
  },

  // ── Propose waiting ──────────────────────────────────────────
  waitContent: {
    alignItems: "center",
    paddingVertical: 16,
    paddingBottom: 8,
  },
  waitEyebrow: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.primary,
    letterSpacing: 2,
    marginBottom: 14,
  },
  waitTitle: {
    fontSize: 32,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    textAlign: "center",
    lineHeight: 40,
    letterSpacing: -0.5,
    marginBottom: 12,
  },
  waitSub: {
    fontSize: 15,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 23,
    marginBottom: 32,
  },
  waitName: {
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
  },
  waitCloseBtn: {
    height: SIZES.component.button,
    paddingHorizontal: 48,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    justifyContent: "center",
    alignItems: "center",
  },
  waitCloseBtnText: {
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.medium,
    color: COLORS.textSecondary,
  },
});
