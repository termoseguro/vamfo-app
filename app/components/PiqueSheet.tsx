import { useState } from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Image,
} from "react-native";
import { supabase } from "../lib/supabase";
import { COLORS } from "../lib/theme";

type Target = {
  id: string;
  name: string;
  aura_score: number;
  current_season_aura?: number;
  photo_url?: string | null;
};

type Props = {
  visible: boolean;
  target: Target | null;
  onClose: () => void;
  onSent: (amountPaid: number, amountReceived: number) => void;
};

const COSTS = [30, 50, 100] as const;

export default function PiqueSheet({ visible, target, onClose, onSent }: Props) {
  const [selected, setSelected] = useState<30 | 50 | 100>(50);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!target) return null;

  const aura = Number(target.current_season_aura ?? target.aura_score ?? 0);
  const isVip = aura >= 4.5;
  const comeback = Math.floor(selected / 2);

  async function handleSend() {
    if (sending) return;
    setSending(true);
    setError(null);

    const { data, error: rpcError } = await supabase.rpc("send_pique", {
      p_target_id: target!.id,
      p_cost: selected,
    });

    setSending(false);

    if (rpcError || !data?.success) {
      const msg = data?.error ?? rpcError?.message ?? "Erro desconhecido";
      if (msg === "insufficient_coins") setError("Moedas insuficientes.");
      else if (msg === "target_not_found") setError("Usuário não encontrado.");
      else setError("Não foi possível enviar. Tente novamente.");
      return;
    }

    onSent(data.amount_paid, data.amount_received);
    onClose();
  }

  function handleClose() {
    setError(null);
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="slide">
      <TouchableOpacity
        style={styles.overlay}
        activeOpacity={1}
        onPress={handleClose}
      >
        <TouchableOpacity activeOpacity={1} style={styles.sheet}>
          {/* ── Handle ── */}
          <View style={styles.handle} />

          {/* ── Título ── */}
          <Text style={styles.title}>⚡ Jogar o Pique</Text>
          <Text style={styles.sub}>
            Um sinal forte de interesse. Chama atenção garantida.
          </Text>

          {/* ── Alvo ── */}
          <View style={styles.targetRow}>
            {target.photo_url ? (
              <Image source={{ uri: target.photo_url }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatar, styles.avatarEmpty]}>
                <Text style={styles.avatarLetter}>
                  {target.name.charAt(0).toUpperCase()}
                </Text>
              </View>
            )}
            <View style={styles.targetInfo}>
              <Text style={styles.targetName}>{target.name}</Text>
              {isVip ? (
                <View style={styles.vipBadge}>
                  <Text style={styles.vipText}>⭐ VIP · devolve 50%</Text>
                </View>
              ) : (
                <Text style={styles.targetAura}>
                  ⭐ {aura.toFixed(1)} aura
                </Text>
              )}
            </View>
          </View>

          {/* ── Seletor de valor ── */}
          <Text style={styles.sectionLabel}>Escolha o peso do Pique</Text>
          <View style={styles.costsRow}>
            {COSTS.map((c) => (
              <TouchableOpacity
                key={c}
                style={[styles.costBtn, selected === c && styles.costBtnActive]}
                onPress={() => setSelected(c)}
              >
                <Text style={[styles.costIcon, selected === c && styles.costIconActive]}>
                  🪙
                </Text>
                <Text style={[styles.costValue, selected === c && styles.costValueActive]}>
                  {c}
                </Text>
                {isVip && (
                  <Text style={[styles.costBack, selected === c && styles.costBackActive]}>
                    +{Math.floor(c / 2)} volta
                  </Text>
                )}
              </TouchableOpacity>
            ))}
          </View>

          {/* ── Resumo ── */}
          <View style={styles.summary}>
            {isVip ? (
              <Text style={styles.summaryVip}>
                ⚡ Você gasta {selected} 🪙 · {comeback} 🪙 voltam pra você
              </Text>
            ) : (
              <Text style={styles.summaryText}>
                {selected} 🪙 serão debitadas do seu saldo
              </Text>
            )}
          </View>

          {/* ── Erro ── */}
          {error && <Text style={styles.errorText}>{error}</Text>}

          {/* ── Botão ── */}
          <TouchableOpacity
            style={[styles.sendBtn, sending && styles.sendBtnDisabled]}
            onPress={handleSend}
            disabled={sending}
          >
            {sending ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <Text style={styles.sendText}>⚡ Enviar Pique · {selected} 🪙</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity style={styles.cancelBtn} onPress={handleClose}>
            <Text style={styles.cancelText}>Cancelar</Text>
          </TouchableOpacity>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: COLORS.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 24,
    paddingBottom: 36,
    paddingTop: 12,
    alignItems: "center",
    maxWidth: 480,
    width: "100%",
    alignSelf: "center",
  },

  handle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: COLORS.border, marginBottom: 20,
  },

  title: { fontSize: 22, fontWeight: "800", color: COLORS.text, marginBottom: 4 },
  sub: { fontSize: 13, color: COLORS.textSecondary, textAlign: "center", marginBottom: 20 },

  // Alvo
  targetRow: {
    flexDirection: "row", alignItems: "center", gap: 14,
    backgroundColor: COLORS.surface, borderRadius: 16,
    padding: 14, width: "100%", marginBottom: 24,
    borderWidth: 1, borderColor: COLORS.border,
  },
  avatar: { width: 52, height: 52, borderRadius: 26 },
  avatarEmpty: {
    backgroundColor: COLORS.primaryLight,
    justifyContent: "center", alignItems: "center",
  },
  avatarLetter: { fontSize: 22, fontWeight: "bold", color: COLORS.primary },
  targetInfo: { flex: 1 },
  targetName: { fontSize: 17, fontWeight: "700", color: COLORS.text, marginBottom: 4 },
  vipBadge: {
    backgroundColor: "#FEF3C7", borderRadius: 8,
    paddingHorizontal: 8, paddingVertical: 3, alignSelf: "flex-start",
  },
  vipText: { fontSize: 12, fontWeight: "700", color: "#92400E" },
  targetAura: { fontSize: 13, color: COLORS.textSecondary },

  // Custos
  sectionLabel: {
    fontSize: 12, fontWeight: "600", color: COLORS.textSecondary,
    textTransform: "uppercase", letterSpacing: 0.5,
    alignSelf: "flex-start", marginBottom: 10,
  },
  costsRow: {
    flexDirection: "row", gap: 12, width: "100%", marginBottom: 16,
  },
  costBtn: {
    flex: 1, alignItems: "center", paddingVertical: 14,
    borderRadius: 14, borderWidth: 2, borderColor: COLORS.border,
    backgroundColor: COLORS.surface, gap: 2,
  },
  costBtnActive: { borderColor: "#F59E0B", backgroundColor: "#FFFBEB" },
  costIcon: { fontSize: 16 },
  costIconActive: {},
  costValue: { fontSize: 18, fontWeight: "800", color: COLORS.text },
  costValueActive: { color: "#B45309" },
  costBack: { fontSize: 10, color: COLORS.textSecondary, fontWeight: "600" },
  costBackActive: { color: "#92400E" },

  // Resumo
  summary: {
    backgroundColor: COLORS.surface, borderRadius: 12,
    paddingVertical: 10, paddingHorizontal: 16,
    width: "100%", marginBottom: 8,
    borderWidth: 1, borderColor: COLORS.border,
  },
  summaryText: { fontSize: 14, color: COLORS.textSecondary, textAlign: "center" },
  summaryVip: { fontSize: 14, color: "#92400E", fontWeight: "600", textAlign: "center" },

  errorText: {
    fontSize: 13, color: COLORS.error, marginBottom: 8, textAlign: "center",
  },

  // Botões
  sendBtn: {
    backgroundColor: "#F59E0B", borderRadius: 16,
    paddingVertical: 16, width: "100%", alignItems: "center",
    marginTop: 8, marginBottom: 10,
  },
  sendBtnDisabled: { opacity: 0.6 },
  sendText: { fontSize: 16, fontWeight: "800", color: "#FFF" },
  cancelBtn: { paddingVertical: 8 },
  cancelText: { fontSize: 14, color: COLORS.textSecondary },
});
