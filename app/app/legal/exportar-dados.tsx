/**
 * legal/exportar-dados.tsx — Portabilidade de Dados (LGPD Art. 18 V)
 *
 * Permite ao usuário baixar/visualizar todos os seus dados em JSON.
 * No web: dispara download de arquivo .json
 * No mobile: mostra o JSON em scroll com aviso pra usar a web pra
 * baixar (evita dependência nova de expo-file-system + sharing).
 *
 * Fonte: RPC export_my_data (migration 051).
 */

import { useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  SafeAreaView,
  Platform,
  Dimensions,
  Alert,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

const { width: SCREEN_W } = Dimensions.get("window");
const MAX_W = Math.min(SCREEN_W, 600);

export default function ExportData() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [exported, setExported] = useState<any>(null);

  async function handleExport() {
    setLoading(true);
    const { data, error } = await supabase.rpc("export_my_data");
    setLoading(false);

    if (error || !data?.success) {
      Alert.alert("Erro", "Não foi possível exportar seus dados agora. Tente novamente em alguns segundos.");
      return;
    }

    setExported(data);

    // No web, dispara download imediato
    if (Platform.OS === "web") {
      try {
        const json = JSON.stringify(data, null, 2);
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `vamfo-meus-dados-${new Date().toISOString().slice(0,10)}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } catch (e) {
        console.error("[exportar-dados] download failed:", e);
      }
    }
  }

  const prettyJSON = exported ? JSON.stringify(exported, null, 2) : "";
  const counts = exported?.data ? {
    photos:  exported.data.photos?.length ?? 0,
    tratos:  exported.data.tratos?.length ?? 0,
    reviews: exported.data.reviews_i_wrote?.length ?? 0,
    checkins: exported.data.checkins?.length ?? 0,
  } : null;

  return (
    <SafeAreaView style={styles.root}>
      {/* Header */}
      <View style={styles.headerOuter}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={24} color={COLORS.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Exportar Meus Dados</Text>
            <Text style={styles.headerSub}>LGPD Art. 18 V — Portabilidade</Text>
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* Explicação */}
        <View style={styles.explanation}>
          <View style={styles.iconCircle}>
            <Ionicons name="download-outline" size={32} color={COLORS.primaryLight} />
          </View>
          <Text style={styles.title}>Seus dados são seus.</Text>
          <Text style={styles.body}>
            Você pode levar uma cópia de tudo que armazenamos sobre você a qualquer momento.
            O arquivo inclui:
          </Text>
          <View style={styles.bullets}>
            <Bullet text="Seu perfil completo (nome, bio, fotos, preferências)" />
            <Bullet text="Histórico de O Trato (proposto/aceito/revogado)" />
            <Bullet text="Reviews que você escreveu" />
            <Bullet text="Check-ins de Radar que você registrou" />
          </View>
          <Text style={styles.note}>
            ℹ️ Reviews que outras pessoas escreveram sobre você não estão incluídas — elas
            pertencem aos autores e são protegidas pelo direito de expressão anônima da
            comunidade. Você pode contestar uma review específica pelo suporte.
          </Text>
        </View>

        {/* Botão Exportar */}
        {!exported ? (
          <TouchableOpacity
            style={[styles.cta, loading && { opacity: 0.6 }]}
            onPress={handleExport}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <>
                <Ionicons name="download" size={18} color="#FFF" />
                <Text style={styles.ctaText}>
                  {Platform.OS === "web" ? "Baixar JSON" : "Gerar exportação"}
                </Text>
              </>
            )}
          </TouchableOpacity>
        ) : (
          <View style={styles.successBlock}>
            <View style={styles.successHeader}>
              <Ionicons name="checkmark-circle" size={28} color={COLORS.success} />
              <Text style={styles.successTitle}>
                {Platform.OS === "web" ? "Download iniciado!" : "Exportação pronta!"}
              </Text>
            </View>

            {counts && (
              <View style={styles.statsGrid}>
                <StatPill label="Fotos"     value={counts.photos} />
                <StatPill label="Tratos"    value={counts.tratos} />
                <StatPill label="Reviews"   value={counts.reviews} />
                <StatPill label="Check-ins" value={counts.checkins} />
              </View>
            )}

            {Platform.OS !== "web" && (
              <View style={styles.previewBox}>
                <Text style={styles.previewLabel}>
                  Pré-visualização do JSON (use a versão web para baixar como arquivo):
                </Text>
                <ScrollView
                  style={styles.preview}
                  horizontal
                  showsHorizontalScrollIndicator
                >
                  <Text style={styles.previewText} selectable>
                    {prettyJSON.slice(0, 3000)}
                    {prettyJSON.length > 3000 ? "\n\n[... truncado para visualização ...]" : ""}
                  </Text>
                </ScrollView>
              </View>
            )}

            <TouchableOpacity
              style={[styles.cta, styles.ctaOutline]}
              onPress={() => { setExported(null); handleExport(); }}
              activeOpacity={0.85}
            >
              <Ionicons name="refresh" size={16} color={COLORS.primary} />
              <Text style={[styles.ctaText, { color: COLORS.primary }]}>Gerar novamente</Text>
            </TouchableOpacity>
          </View>
        )}

        <Text style={styles.legalFooter}>
          Esta funcionalidade atende ao Art. 18, V da Lei Geral de Proteção de Dados
          (Lei 13.709/2018). O arquivo gerado é uma cópia momentânea — não substitui o
          acesso permanente que você tem pelo próprio app.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Bullet({ text }: { text: string }) {
  return (
    <View style={styles.bulletRow}>
      <View style={styles.bulletDot} />
      <Text style={styles.bulletText}>{text}</Text>
    </View>
  );
}

function StatPill({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.statPill}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },

  // Header
  headerOuter: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    alignItems: "center",
  },
  header: {
    width: "100%",
    maxWidth: MAX_W,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 4,
  },
  backBtn: { padding: 6 },
  headerTitle: {
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },
  headerSub: {
    fontSize: 11,
    color: COLORS.textDisabled,
    marginTop: 1,
  },

  scroll: {
    alignItems: "center",
    paddingBottom: 40,
    paddingHorizontal: SIZES.padding.md,
  },

  explanation: {
    width: "100%",
    maxWidth: MAX_W,
    alignItems: "center",
    paddingTop: SIZES.padding.xl,
    paddingBottom: SIZES.padding.lg,
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.primaryGlow,
    borderWidth: 1,
    borderColor: COLORS.primary + "55",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SIZES.padding.md,
  },
  title: {
    fontSize: SIZES.font.xxl,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    textAlign: "center",
    letterSpacing: -0.5,
    marginBottom: SIZES.gap.sm,
  },
  body: {
    fontSize: SIZES.font.md,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 23,
    paddingHorizontal: SIZES.padding.sm,
    marginBottom: SIZES.padding.md,
  },

  bullets: {
    width: "100%",
    gap: SIZES.gap.sm,
    paddingHorizontal: SIZES.padding.sm,
    marginBottom: SIZES.padding.md,
  },
  bulletRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.primary,
    marginTop: 8,
  },
  bulletText: {
    flex: 1,
    fontSize: SIZES.font.sm,
    color: COLORS.text,
    lineHeight: 21,
  },

  note: {
    fontSize: SIZES.font.sm - 1,
    color: COLORS.textDisabled,
    fontStyle: "italic",
    textAlign: "center",
    lineHeight: 19,
    paddingHorizontal: SIZES.padding.sm,
    marginTop: SIZES.padding.sm,
  },

  // CTA
  cta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SIZES.gap.sm,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.lg,
    paddingVertical: 16,
    paddingHorizontal: 32,
    width: "100%",
    maxWidth: MAX_W,
    marginTop: SIZES.padding.md,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 14,
    elevation: 10,
  },
  ctaOutline: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: COLORS.primary,
    shadowOpacity: 0,
    elevation: 0,
  },
  ctaText: {
    color: "#FFF",
    fontSize: SIZES.font.md,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: 0.3,
  },

  // Success
  successBlock: {
    width: "100%",
    maxWidth: MAX_W,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: COLORS.success + "33",
    padding: SIZES.padding.md,
    marginTop: SIZES.padding.md,
    gap: SIZES.padding.sm,
  },
  successHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.gap.sm,
  },
  successTitle: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },
  statsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SIZES.gap.sm,
    marginTop: SIZES.gap.sm,
  },
  statPill: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.md,
    paddingHorizontal: SIZES.padding.md,
    paddingVertical: SIZES.padding.sm,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    minWidth: 80,
    alignItems: "center",
  },
  statValue: {
    fontSize: SIZES.font.xl,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    letterSpacing: -0.5,
  },
  statLabel: {
    fontSize: 10,
    color: COLORS.textDisabled,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 2,
  },

  previewBox: {
    marginTop: SIZES.padding.sm,
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.md,
    padding: SIZES.padding.sm,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  previewLabel: {
    fontSize: 11,
    color: COLORS.textDisabled,
    marginBottom: 6,
    fontStyle: "italic",
  },
  preview: {
    maxHeight: 240,
  },
  previewText: {
    fontSize: 10,
    color: COLORS.textSecondary,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    lineHeight: 14,
  },

  legalFooter: {
    fontSize: 11,
    color: COLORS.textDisabled,
    textAlign: "center",
    lineHeight: 17,
    paddingHorizontal: SIZES.padding.md,
    marginTop: SIZES.padding.lg,
    maxWidth: MAX_W,
    fontStyle: "italic",
  },
});
