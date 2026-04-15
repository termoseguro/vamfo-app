/**
 * app/chat/[matchId].tsx
 * ─────────────────────────────────────────────────────────────
 * Chat humano premium — VAMFO
 *
 * Fase 2: Interface do Chat Humano
 *  • SafeAreaView via useSafeAreaInsets (funciona em notch + Dynamic Island)
 *  • Header: ← avatar verif. badge nome · · ·
 *  • KeyboardAvoidingView correto por plataforma
 *  • Balões: primária (meu) vs surface (dele/a)
 *  • Botão "🔥 Propor O Trato" junto ao input
 *
 * Fase 3: O Trato integrado ao chat
 *  • TratoBubble: card de sistema no chat quando pendente
 *  • Progressive Disclosure: texto LGPD expandível antes de aceitar
 *  • Trato Banner (accepted/revoked) como antes
 */

import { useEffect, useRef, useState } from "react";
import * as Device from "expo-device";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  StyleSheet,
  Alert,
  Image,
  Modal,
  ScrollView,
  Pressable,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import DateTimePicker from "@react-native-community/datetimepicker";
import * as Location from "expo-location";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";
import { OTratoModal } from "../../lib/OTratoModal";

// ─── Quebra-Gelo ──────────────────────────────────────────────
const ICEBREAKERS: Record<string, string> = {
  "Música":       "Qual música você mais ouviu essa semana?",
  "Viagens":      "Qual foi o lugar mais incrível que já visitou?",
  "Cinema":       "Que filme você recomendaria que eu visse hoje?",
  "Gastronomia":  "Você cozinha ou prefere explorar restaurantes?",
  "Esportes":     "Você prefere assistir ou praticar?",
  "Fotografia":   "Qual é o segredo para uma boa foto?",
  "Leitura":      "Qual foi o último livro que não conseguiu largar?",
  "Yoga":         "Como você começou com yoga?",
  "Tecnologia":   "Qual app você não consegue viver sem?",
  "Arte":         "Tem alguma obra de arte que te marcou?",
  "Natureza":     "Praia, montanha ou campo?",
  "Dança":        "Você prefere dançar ou assistir?",
  "Games":        "Qual jogo você está jogando agora?",
  "Podcasts":     "Qual podcast você mais ouve?",
  "Fitness":      "Treina de manhã ou à noite?",
};

function IceBreaker({
  otherName,
  shared,
  otherPrompt,
  onUse,
}: {
  otherName: string;
  shared: string[];
  otherPrompt: { q: string; a: string } | null;
  onUse: (text: string) => void;
}) {
  const interest  = shared.find((i) => ICEBREAKERS[i]);
  const question  = interest ? ICEBREAKERS[interest] : null;

  if (question && interest) {
    return (
      <View style={ib.root}>
        <View style={ib.card}>
          <Text style={ib.emoji}>✨</Text>
          <Text style={ib.title}>
            Vocês têm <Text style={ib.bold}>{interest}</Text> em comum!
          </Text>
          <Text style={ib.hint}>Pergunta sugerida para começar:</Text>
          <Text style={ib.question}>"{question}"</Text>
          <TouchableOpacity style={ib.btn} onPress={() => onUse(question)}>
            <Text style={ib.btnText}>Usar esta pergunta →</Text>
          </TouchableOpacity>
        </View>
        <Text style={ib.or}>ou escreva a sua mensagem abaixo</Text>
      </View>
    );
  }

  if (otherPrompt) {
    return (
      <View style={ib.root}>
        <View style={ib.card}>
          <Text style={ib.emoji}>💭</Text>
          <Text style={ib.title}>{otherName} respondeu:</Text>
          <Text style={ib.promptQ}>{otherPrompt.q}</Text>
          <Text style={ib.promptA}>"{otherPrompt.a}"</Text>
          <TouchableOpacity
            style={ib.btn}
            onPress={() => onUse(
              `Vi que você respondeu "${otherPrompt.q}" — o que você quis dizer com isso?`
            )}
          >
            <Text style={ib.btnText}>Perguntar sobre isso →</Text>
          </TouchableOpacity>
        </View>
        <Text style={ib.or}>ou escreva a sua mensagem abaixo</Text>
      </View>
    );
  }

  return (
    <View style={ib.root}>
      <Text style={ib.emoji}>💬</Text>
      <Text style={ib.fallTitle}>Começa a conversa!</Text>
      <Text style={ib.fallSub}>Seja autêntico/a, {otherName} está esperando.</Text>
    </View>
  );
}

const ib = StyleSheet.create({
  root:      { alignItems: "center", paddingTop: 40, paddingHorizontal: 16 },
  card:      {
    width: "100%", maxWidth: 360,
    backgroundColor: COLORS.surface, borderRadius: 20,
    padding: 22, borderWidth: 1, borderColor: COLORS.border,
    alignItems: "center",
    shadowColor: "#000", shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08, shadowRadius: 8, elevation: 3,
  },
  emoji:     { fontSize: 36, marginBottom: 10 },
  title:     { fontSize: 15, color: COLORS.text, textAlign: "center", marginBottom: 12, lineHeight: 22 },
  bold:      { fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.primary },
  hint:      { fontSize: 12, color: COLORS.textSecondary, marginBottom: 8 },
  question:  { fontSize: 16, fontWeight: TYPOGRAPHY.weight.semiBold, color: COLORS.text, textAlign: "center", lineHeight: 24, marginBottom: 18 },
  btn:       { backgroundColor: COLORS.primary, borderRadius: 12, paddingHorizontal: 20, paddingVertical: 11, width: "100%", alignItems: "center" },
  btnText:   { color: "#FFF", fontWeight: TYPOGRAPHY.weight.bold, fontSize: 14 },
  or:        { fontSize: 12, color: COLORS.textSecondary, marginTop: 14 },
  promptQ:   { fontSize: 12, color: COLORS.primary, fontWeight: TYPOGRAPHY.weight.semiBold, marginBottom: 6, textAlign: "center" },
  promptA:   { fontSize: 15, color: COLORS.text, fontStyle: "italic", textAlign: "center", marginBottom: 16, lineHeight: 22 },
  fallTitle: { fontSize: 18, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.text, marginTop: 8, marginBottom: 6 },
  fallSub:   { fontSize: 14, color: COLORS.textSecondary, textAlign: "center" },
});

// ─── Trato Bubble — Apple Wallet Pass ─────────────────────────
// Aparece sticky quando trato.status === "pending" e eu preciso aceitar.
// Cartão clean sem texto legal inline — "Ver Convite" abre OTratoModal.
function TratoBubble({
  proposerName,
  proposedTime,
  proposedLocation,
  onViewInvite,
  onDecline,
  acting,
}: {
  proposerName:     string;
  proposedTime?:    string;
  proposedLocation?:string;
  onViewInvite:     () => void;
  onDecline:        () => void;
  acting:           boolean;
}) {
  return (
    <View style={tb.wrapper}>
      {/* Label de sistema */}
      <View style={tb.sysRow}>
        <View style={tb.sysLine} />
        <Text style={tb.sysLabel}>CONVITE</Text>
        <View style={tb.sysLine} />
      </View>

      {/* Card — Apple Wallet Pass */}
      <View style={tb.card}>
        {/* Barra de cor à esquerda */}
        <View style={tb.leftAccent} />

        <View style={tb.cardBody}>
          {/* Título do evento */}
          <Text style={tb.eventType}>O TRATO</Text>
          <Text style={tb.eventDesc}>
            {proposerName} quer se encontrar com você
          </Text>

          {/* Data + Local */}
          {(proposedTime || proposedLocation) ? (
            <View style={tb.infoGrid}>
              {proposedTime && (
                <View style={tb.infoItem}>
                  <Text style={tb.infoLabel}>QUANDO</Text>
                  <Text style={tb.infoValue} numberOfLines={2}>
                    {formatMeetDateTime(new Date(proposedTime))}
                  </Text>
                </View>
              )}
              {proposedLocation && (
                <View style={tb.infoItem}>
                  <Text style={tb.infoLabel}>ONDE</Text>
                  <Text style={tb.infoValue} numberOfLines={2}>
                    {proposedLocation}
                  </Text>
                </View>
              )}
            </View>
          ) : (
            <Text style={tb.infoPlaceholder}>Local e hora a combinar</Text>
          )}

          <View style={tb.cardDivider} />

          {/* CTA */}
          <TouchableOpacity
            style={[tb.viewBtn, acting && tb.viewBtnDim]}
            onPress={onViewInvite}
            disabled={acting}
            activeOpacity={0.85}
          >
            {acting ? (
              <ActivityIndicator color="#FFF" size="small" />
            ) : (
              <Text style={tb.viewBtnText}>Ver Convite →</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* Declinar */}
      <TouchableOpacity style={tb.declineRow} onPress={onDecline}>
        <Text style={tb.declineText}>Agora não</Text>
      </TouchableOpacity>
    </View>
  );
}

const tb = StyleSheet.create({
  wrapper: { paddingHorizontal: 16, paddingVertical: 8 },

  sysRow: {
    flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10,
  },
  sysLine: {
    flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: COLORS.border,
  },
  sysLabel: {
    fontSize: 10, fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textDisabled, letterSpacing: 2,
  },

  // Card
  card: {
    flexDirection: "row",
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  leftAccent: {
    width: 4,
    backgroundColor: COLORS.primary,
  },
  cardBody: {
    flex: 1,
    padding: 20,
  },

  eventType: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.primary,
    letterSpacing: 2,
    marginBottom: 6,
  },
  eventDesc: {
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    lineHeight: 24,
    marginBottom: 16,
  },

  infoGrid: {
    flexDirection: "row",
    gap: 16,
    marginBottom: 16,
  },
  infoItem: { flex: 1 },
  infoLabel: {
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textDisabled,
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  infoValue: {
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
    lineHeight: 18,
  },
  infoPlaceholder: {
    fontSize: 13,
    color: COLORS.textDisabled,
    fontStyle: "italic",
    marginBottom: 16,
  },

  cardDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.border,
    marginBottom: 16,
  },

  viewBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.lg,
    paddingVertical: 13,
    alignItems: "center",
  },
  viewBtnDim: { opacity: 0.5 },
  viewBtnText: {
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: "#FFF",
    letterSpacing: 0.2,
  },

  declineRow: { alignItems: "center", paddingVertical: 10 },
  declineText: { fontSize: 13, color: COLORS.textDisabled },
});

// ─── ProposeSheet — Propor Encontro ───────────────────────────
// Bottom sheet lançado quando o usuário toca em 🔥.
// Permite escolher data/hora e local antes de enviar o convite.
function ProposeSheet({
  visible,
  otherName,
  onConfirm,
  onClose,
}: {
  visible:   boolean;
  otherName: string;
  onConfirm: (date?: Date, location?: string) => void;
  onClose:   () => void;
}) {
  const insets = useSafeAreaInsets();
  const [date,            setDate]            = useState(
    () => new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
  );
  const [locationText,    setLocationText]    = useState("");
  const [addDetails,      setAddDetails]      = useState(false);
  const [showDatePicker,  setShowDatePicker]  = useState(false);

  function handleSend() {
    onConfirm(
      addDetails ? date : undefined,
      addDetails && locationText.trim() ? locationText.trim() : undefined
    );
    setLocationText("");
    setAddDetails(false);
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={ps.root}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={[ps.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={ps.handle} />

          {/* Header */}
          <Text style={ps.title}>Propor um Encontro</Text>
          <Text style={ps.sub}>
            com <Text style={ps.subName}>{otherName}</Text>
          </Text>

          <View style={ps.divider} />

          {/* Toggle de detalhes */}
          <TouchableOpacity
            style={ps.toggleRow}
            onPress={() => setAddDetails((v) => !v)}
            activeOpacity={0.75}
          >
            <View style={ps.toggleLeft}>
              <Text style={ps.toggleLabel}>Sugerir hora e local</Text>
              <Text style={ps.toggleSub}>Deixe a conversa fluir primeiro, ou já marque.</Text>
            </View>
            <View style={[ps.track, addDetails && ps.trackOn]}>
              <View style={[ps.thumb, addDetails && ps.thumbOn]} />
            </View>
          </TouchableOpacity>

          {addDetails && (
            <>
              {/* QUANDO */}
              <Text style={ps.fieldLabel}>QUANDO?</Text>
              {Platform.OS === "ios" ? (
                <DateTimePicker
                  value={date}
                  mode="datetime"
                  display="compact"
                  minimumDate={new Date()}
                  onChange={(_, d) => { if (d) setDate(d); }}
                  style={{ marginBottom: 16, alignSelf: "flex-start" }}
                />
              ) : Platform.OS === "android" ? (
                <>
                  <TouchableOpacity
                    style={ps.dateBtn}
                    onPress={() => setShowDatePicker(true)}
                  >
                    <Text style={ps.dateBtnText}>
                      📅 {formatMeetDateTime(date)}
                    </Text>
                  </TouchableOpacity>
                  {showDatePicker && (
                    <DateTimePicker
                      value={date}
                      mode="datetime"
                      display="default"
                      minimumDate={new Date()}
                      onChange={(_, d) => {
                        setShowDatePicker(false);
                        if (d) setDate(d);
                      }}
                    />
                  )}
                </>
              ) : (
                // Web: mostrar valor formatado (sem picker nativo)
                <View style={ps.dateBtn}>
                  <Text style={ps.dateBtnText}>📅 {formatMeetDateTime(date)}</Text>
                </View>
              )}

              {/* ONDE */}
              <Text style={[ps.fieldLabel, { marginTop: 8 }]}>ONDE? (opcional)</Text>
              <TextInput
                style={ps.locationInput}
                value={locationText}
                onChangeText={setLocationText}
                placeholder="Ex: Bar do João, Av. Paulista..."
                placeholderTextColor={COLORS.textDisabled}
                maxLength={120}
              />
            </>
          )}

          {/* CTA */}
          <TouchableOpacity style={ps.cta} onPress={handleSend} activeOpacity={0.85}>
            <Text style={ps.ctaText}>Enviar Convite</Text>
          </TouchableOpacity>

          <TouchableOpacity style={ps.cancelBtn} onPress={onClose}>
            <Text style={ps.cancelText}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const ps = StyleSheet.create({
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
    maxHeight: "88%",
  },
  handle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: "center",
    marginBottom: 24,
  },
  title: {
    fontSize: 26,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    marginBottom: 4,
  },
  sub: {
    fontSize: 16,
    color: COLORS.textSecondary,
    marginBottom: 20,
  },
  subName: {
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.border,
    marginBottom: 20,
  },

  // Toggle row
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    marginBottom: 20,
  },
  toggleLeft: { flex: 1, marginRight: 16 },
  toggleLabel: {
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weight.medium,
    color: COLORS.text,
  },
  toggleSub: {
    fontSize: 12,
    color: COLORS.textDisabled,
    marginTop: 2,
    lineHeight: 17,
  },
  track: {
    width: 44, height: 26, borderRadius: 13,
    backgroundColor: COLORS.border,
    padding: 2,
    justifyContent: "center",
  },
  trackOn: { backgroundColor: COLORS.primary },
  thumb: {
    width: 22, height: 22, borderRadius: 11,
    backgroundColor: "#FFF",
    alignSelf: "flex-start",
  },
  thumbOn: { alignSelf: "flex-end" },

  // Fields
  fieldLabel: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textDisabled,
    letterSpacing: 1.5,
    marginBottom: 8,
  },
  dateBtn: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.md,
    paddingVertical: 13, paddingHorizontal: 16,
    borderWidth: 1, borderColor: COLORS.border,
    marginBottom: 16,
  },
  dateBtnText: {
    fontSize: 15,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
  locationInput: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.md,
    paddingVertical: 13, paddingHorizontal: 16,
    fontSize: 15, color: COLORS.text,
    borderWidth: 1, borderColor: COLORS.border,
    marginBottom: 20,
  },

  // Buttons
  cta: {
    height: SIZES.component.buttonLg,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.xl,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  ctaText: {
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: "#FFF",
  },
  cancelBtn: {
    alignItems: "center",
    paddingVertical: 14,
  },
  cancelText: {
    fontSize: 14,
    color: COLORS.textDisabled,
  },
});

// ─────────────────────────────────────────────────────────────
//  EventCard — System message: Encontro Marcado
// ─────────────────────────────────────────────────────────────
function EventCard({
  schedule,
  canClaim,
  claiming,
  onClaim,
  onUpdateSchedule,
}: {
  schedule:          MeetingSchedule;
  canClaim:          boolean;
  claiming:          boolean;
  onClaim:           () => void;
  onUpdateSchedule:  () => void;
}) {
  const d      = new Date(schedule.scheduled_time);
  const isNear = Math.abs(Date.now() - d.getTime()) < 90 * 60 * 1000;

  const weekday  = d.toLocaleDateString("pt-BR", { weekday: "long" });
  const dayMonth = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "long" });
  const time     = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

  return (
    <View style={ec.wrapper}>
      {/* Linha de sistema */}
      <View style={ec.sysRow}>
        <View style={ec.sysLine} />
        <Text style={ec.sysLabel}>ENCONTRO MARCADO</Text>
        <View style={ec.sysLine} />
      </View>

      {/* Card */}
      <View style={ec.card}>
        {/* Accent top */}
        <View style={ec.topStripe} />

        <View style={ec.body}>
          {/* Weekday + date */}
          <Text style={ec.weekday}>{weekday.charAt(0).toUpperCase() + weekday.slice(1)}</Text>
          <Text style={ec.date}>{dayMonth}</Text>
          <Text style={ec.time}>{time}</Text>

          {/* Location */}
          {(schedule.location_name || schedule.lat_agreed !== null) && (
            <View style={ec.locationRow}>
              <Text style={ec.locationPin}>📍</Text>
              <Text style={ec.locationText} numberOfLines={2}>
                {schedule.location_name ?? "Local marcado no mapa"}
              </Text>
            </View>
          )}

          <View style={ec.divider} />

          {/* CTA */}
          {canClaim && isNear ? (
            <TouchableOpacity
              style={[ec.claimBtn, claiming && ec.claimBtnDim]}
              onPress={onClaim}
              disabled={claiming}
              activeOpacity={0.85}
            >
              {claiming ? (
                <ActivityIndicator color="#FFF" size="small" />
              ) : (
                <Text style={ec.claimBtnText}>🎁  Reivindicar +15 moedas</Text>
              )}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={ec.updateBtn}
              onPress={onUpdateSchedule}
              activeOpacity={0.7}
            >
              <Text style={ec.updateBtnText}>Alterar horário ou local</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
}

const ec = StyleSheet.create({
  wrapper: { paddingHorizontal: 16, paddingVertical: 8 },

  sysRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 },
  sysLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: COLORS.border },
  sysLabel: {
    fontSize: 10, fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textDisabled, letterSpacing: 2,
  },

  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.xl,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  topStripe: {
    height: 3,
    backgroundColor: COLORS.success,
  },
  body: {
    padding: 20,
  },

  weekday: {
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textSecondary,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  date: {
    fontSize: 28,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    lineHeight: 34,
    letterSpacing: -0.5,
  },
  time: {
    fontSize: 22,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.primary,
    marginTop: 2,
    marginBottom: 16,
  },

  locationRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginBottom: 4,
  },
  locationPin: { fontSize: 14, marginTop: 1 },
  locationText: {
    flex: 1,
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
    lineHeight: 21,
  },

  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.border,
    marginVertical: 16,
  },

  claimBtn: {
    backgroundColor: "#D97706",
    borderRadius: SIZES.radius.lg,
    paddingVertical: 14,
    alignItems: "center",
  },
  claimBtnDim: { opacity: 0.6 },
  claimBtnText: {
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: "#FFF",
    letterSpacing: 0.2,
  },
  updateBtn: { alignItems: "center", paddingVertical: 8 },
  updateBtnText: {
    fontSize: 13,
    color: COLORS.textDisabled,
    textDecorationLine: "underline",
  },
});

// ─────────────────────────────────────────────────────────────
//  TratoStatusSheet — todas as ações do trato em um lugar só
// ─────────────────────────────────────────────────────────────
function TratoStatusSheet({
  visible, trato, otherName, meetingSchedule,
  dateConfirmed, reviewed, starsGiven, tagsGiven,
  confirmingRevoke, confirmingDate, dateLoading, tratoActing,
  claimingReward, tick, matchId,
  onClose, onSchedule, onRevoke, onRevokeCancel, onRevokeConfirm,
  onConfirmDate, onConfirmDateCancel, onConfirmDateOk,
  onClaimReward, onReview, onPropose,
}: any) {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  if (!visible) return null;

  const expiry = computeExpiry(trato.expires_at);
  void tick;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={ss.root}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={[ss.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={ss.handle} />

          {/* ── Revoked state ── */}
          {trato.status === "revoked" && (
            <View style={ss.revokedBlock}>
              <Text style={ss.revokedTitle}>Trato encerrado.</Text>
              <Text style={ss.revokedSub}>
                Vocês podem propor um novo encontro quando quiserem.
              </Text>
              <TouchableOpacity style={ss.cta} onPress={onPropose} activeOpacity={0.85}>
                <Text style={ss.ctaText}>Propor novamente</Text>
              </TouchableOpacity>
              <TouchableOpacity style={ss.ghost} onPress={onClose}>
                <Text style={ss.ghostText}>Fechar</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* ── Pending (I proposed) ── */}
          {trato.status === "pending" && trato.i_am_requesting && (
            <View style={ss.waitBlock}>
              <Text style={ss.waitTitle}>Convite enviado.</Text>
              <Text style={ss.waitSub}>
                Quando {otherName} confirmar, você será notificado.
              </Text>
              <TouchableOpacity style={ss.ghost} onPress={onClose}>
                <Text style={ss.ghostText}>Fechar</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* ── Accepted state ── */}
          {trato.status === "accepted" && (
            <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
              {/* Status badge */}
              <View style={ss.statusRow}>
                <View style={[ss.badge, expiry.isUrgent && ss.badgeUrgent]}>
                  <Text style={[ss.badgeText, expiry.isUrgent && ss.badgeTextUrgent]}>
                    {expiry.isUrgent ? "⚡ Urgente" : "🔒 Trato ativo"}
                  </Text>
                </View>
                {expiry.label && (
                  <Text style={[ss.countdownText, expiry.isUrgent && ss.countdownUrgent]}>
                    {expiry.label} restantes
                  </Text>
                )}
              </View>

              <View style={ss.sectionDivider} />

              {/* Agendar / status do encontro */}
              {meetingSchedule ? (
                <View style={ss.schedBlock}>
                  <Text style={ss.schedTitle}>
                    {new Date(meetingSchedule.scheduled_time).toLocaleDateString("pt-BR", {
                      weekday: "long", day: "2-digit", month: "long",
                    })}
                  </Text>
                  <Text style={ss.schedTime}>
                    {new Date(meetingSchedule.scheduled_time).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                  </Text>
                  {meetingSchedule.location_name && (
                    <Text style={ss.schedLocation}>📍 {meetingSchedule.location_name}</Text>
                  )}
                  <TouchableOpacity style={ss.outlineBtn} onPress={onSchedule}>
                    <Text style={ss.outlineBtnText}>Alterar horário ou local</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity style={ss.cta} onPress={onSchedule} activeOpacity={0.85}>
                  <Text style={ss.ctaText}>Definir Local e Hora</Text>
                </TouchableOpacity>
              )}

              <View style={ss.sectionDivider} />

              {/* Confirmar date */}
              {!dateConfirmed ? (
                confirmingDate ? (
                  <View>
                    <Text style={ss.confirmQ}>O encontro aconteceu?</Text>
                    <View style={ss.confirmRow}>
                      <TouchableOpacity style={ss.confirmNo} onPress={onConfirmDateCancel} disabled={dateLoading}>
                        <Text style={ss.confirmNoText}>Ainda não</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={ss.confirmYes} onPress={onConfirmDateOk} disabled={dateLoading}>
                        {dateLoading
                          ? <ActivityIndicator size="small" color="#FFF" />
                          : <Text style={ss.confirmYesText}>Sim!</Text>
                        }
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity style={ss.outlineBtn} onPress={onConfirmDate}>
                    <Text style={ss.outlineBtnText}>O date aconteceu? Confirmar</Text>
                  </TouchableOpacity>
                )
              ) : reviewed ? (
                <View style={ss.reviewedBlock}>
                  <Text style={ss.reviewedText}>✓  Avaliado</Text>
                  <View style={ss.starsRow}>
                    {[1,2,3,4,5].map((n) => (
                      <Text key={n} style={[ss.star, starsGiven != null && n <= starsGiven && ss.starActive]}>★</Text>
                    ))}
                  </View>
                </View>
              ) : (
                <TouchableOpacity style={ss.cta} onPress={onReview} activeOpacity={0.85}>
                  <Text style={ss.ctaText}>Avaliar encontro ⭐</Text>
                </TouchableOpacity>
              )}

              <View style={ss.sectionDivider} />

              {/* Revogar */}
              {!confirmingRevoke ? (
                <TouchableOpacity style={ss.dangerBtn} onPress={onRevoke} disabled={tratoActing}>
                  <Text style={ss.dangerBtnText}>Cancelar O Trato</Text>
                </TouchableOpacity>
              ) : (
                <View>
                  <Text style={ss.confirmQ}>Cancelar o trato com {otherName}?</Text>
                  <View style={ss.confirmRow}>
                    <TouchableOpacity style={ss.confirmNo} onPress={onRevokeCancel}>
                      <Text style={ss.confirmNoText}>Não</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[ss.confirmYes, { backgroundColor: COLORS.error }]} onPress={onRevokeConfirm} disabled={tratoActing}>
                      <Text style={ss.confirmYesText}>Cancelar</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              <TouchableOpacity style={ss.ghost} onPress={onClose}>
                <Text style={ss.ghostText}>Fechar</Text>
              </TouchableOpacity>
              <View style={{ height: 8 }} />
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const ss = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: SIZES.padding.lg,
    paddingTop: 12,
    maxHeight: "80%",
  },
  handle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: "center",
    marginBottom: 24,
  },

  // Status badge
  statusRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 16 },
  badge: {
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20,
    backgroundColor: COLORS.successSurface,
    borderWidth: 1, borderColor: COLORS.success + "44",
  },
  badgeText: { fontSize: 12, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.success },
  badgeUrgent: { backgroundColor: "#2D1B00", borderColor: "#F59E0B44" },
  badgeTextUrgent: { color: "#F59E0B" },
  countdownText: { fontSize: 13, color: COLORS.textSecondary, fontWeight: TYPOGRAPHY.weight.medium },
  countdownUrgent: { color: "#F59E0B" },

  sectionDivider: { height: StyleSheet.hairlineWidth, backgroundColor: COLORS.border, marginVertical: 20 },

  // Schedule block
  schedBlock: { marginBottom: 4 },
  schedTitle: { fontSize: 18, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.text, lineHeight: 24, textTransform: "capitalize" },
  schedTime: { fontSize: 32, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.primary, letterSpacing: -0.5, marginBottom: 8 },
  schedLocation: { fontSize: 15, color: COLORS.textSecondary, marginBottom: 16 },

  // Buttons
  cta: {
    height: SIZES.component.buttonLg,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.xl,
    alignItems: "center", justifyContent: "center",
    marginBottom: 12,
  },
  ctaText: { fontSize: 17, fontWeight: TYPOGRAPHY.weight.semiBold, color: "#FFF" },
  outlineBtn: {
    height: SIZES.component.button,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1.5, borderColor: COLORS.border,
    alignItems: "center", justifyContent: "center",
    marginBottom: 12,
  },
  outlineBtnText: { fontSize: 15, fontWeight: TYPOGRAPHY.weight.medium, color: COLORS.textSecondary },
  dangerBtn: {
    height: SIZES.component.button,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1.5, borderColor: COLORS.error + "55",
    alignItems: "center", justifyContent: "center",
    marginBottom: 8,
  },
  dangerBtnText: { fontSize: 15, fontWeight: TYPOGRAPHY.weight.medium, color: COLORS.error },
  ghost: { alignItems: "center", paddingVertical: 14 },
  ghostText: { fontSize: 14, color: COLORS.textDisabled },

  // Confirm actions
  confirmQ: { fontSize: 15, color: COLORS.text, fontWeight: TYPOGRAPHY.weight.semiBold, marginBottom: 12, textAlign: "center" },
  confirmRow: { flexDirection: "row", gap: 10, marginBottom: 12 },
  confirmNo: { flex: 1, height: 44, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, alignItems: "center", justifyContent: "center" },
  confirmNoText: { fontSize: 15, color: COLORS.textSecondary, fontWeight: TYPOGRAPHY.weight.medium },
  confirmYes: { flex: 2, height: 44, borderRadius: 14, backgroundColor: COLORS.primary, alignItems: "center", justifyContent: "center" },
  confirmYesText: { fontSize: 15, color: "#FFF", fontWeight: TYPOGRAPHY.weight.bold },

  // Revoked/wait
  revokedBlock: { paddingBottom: 8 },
  revokedTitle: { fontSize: 26, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.text, marginBottom: 8 },
  revokedSub: { fontSize: 15, color: COLORS.textSecondary, lineHeight: 22, marginBottom: 24 },
  waitBlock: { paddingBottom: 8 },
  waitTitle: { fontSize: 26, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.text, marginBottom: 8 },
  waitSub: { fontSize: 15, color: COLORS.textSecondary, lineHeight: 22, marginBottom: 24 },

  // Reviewed
  reviewedBlock: { alignItems: "center", paddingVertical: 8, gap: 8 },
  reviewedText: { fontSize: 15, color: COLORS.success, fontWeight: TYPOGRAPHY.weight.semiBold },
  starsRow: { flexDirection: "row", gap: 4 },
  star: { fontSize: 22, color: COLORS.border },
  starActive: { color: "#FFB300" },
});

// ─────────────────────────────────────────────────────────────
//  SchedulingSheet — Premium bottom sheet de agendamento
// ─────────────────────────────────────────────────────────────
function SchedulingSheet({
  visible, scheduledAt, locationName, scheduleLat, fetchingGps,
  onChangeDate, onChangeLocation, onGetGps, onConfirm, onClose,
}: {
  visible:          boolean;
  scheduledAt:      Date;
  locationName:     string;
  scheduleLat:      number | null;
  fetchingGps:      boolean;
  onChangeDate:     (d: Date) => void;
  onChangeLocation: (t: string) => void;
  onGetGps:         () => void;
  onConfirm:        () => void;
  onClose:          () => void;
}) {
  const insets = useSafeAreaInsets();
  const [showPicker, setShowPicker] = useState(false);

  const canConfirm = locationName.trim().length > 0 || scheduleLat !== null;

  const dayLabel  = scheduledAt.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" });
  const timeLabel = scheduledAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={sh.root}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={[sh.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={sh.handle} />

          {/* Header */}
          <Text style={sh.title}>Definir Local e Hora</Text>
          <Text style={sh.sub}>Para onde vamos?</Text>

          <View style={sh.divider} />

          {/* QUANDO — card com valor grande */}
          <Text style={sh.fieldLabel}>QUANDO</Text>
          {Platform.OS === "ios" ? (
            /* iOS: inline compact picker — limpo e nativo */
            <View style={sh.pickerCard}>
              <View style={sh.pickerTextBlock}>
                <Text style={sh.pickerDay}>
                  {dayLabel.charAt(0).toUpperCase() + dayLabel.slice(1)}
                </Text>
                <Text style={sh.pickerTime}>{timeLabel}</Text>
              </View>
              <DateTimePicker
                value={scheduledAt}
                mode="datetime"
                display="compact"
                minimumDate={new Date()}
                onChange={(_, d) => { if (d) onChangeDate(d); }}
              />
            </View>
          ) : Platform.OS === "android" ? (
            <>
              <TouchableOpacity
                style={sh.pickerCard}
                onPress={() => setShowPicker(true)}
                activeOpacity={0.8}
              >
                <Text style={sh.pickerDay}>
                  {dayLabel.charAt(0).toUpperCase() + dayLabel.slice(1)}
                </Text>
                <Text style={sh.pickerTime}>{timeLabel}</Text>
              </TouchableOpacity>
              {showPicker && (
                <DateTimePicker
                  value={scheduledAt}
                  mode="datetime"
                  display="default"
                  minimumDate={new Date()}
                  onChange={(_, d) => { setShowPicker(false); if (d) onChangeDate(d); }}
                />
              )}
            </>
          ) : (
            /* Web */
            <View style={sh.pickerCard}>
              <Text style={sh.pickerDay}>{dayLabel}</Text>
              <Text style={sh.pickerTime}>{timeLabel}</Text>
            </View>
          )}

          {/* ONDE */}
          <Text style={[sh.fieldLabel, { marginTop: 24 }]}>ONDE</Text>
          <View style={sh.locationRow}>
            <Text style={sh.locationIcon}>🔍</Text>
            <TextInput
              style={sh.locationInput}
              value={locationName}
              onChangeText={onChangeLocation}
              placeholder="Buscar local ou endereço..."
              placeholderTextColor={COLORS.textDisabled}
              maxLength={120}
            />
          </View>
          {/* GPS invisível — capturado silenciosamente quando usuário toca */}
          <TouchableOpacity
            style={sh.gpsRow}
            onPress={onGetGps}
            disabled={fetchingGps}
          >
            {fetchingGps ? (
              <ActivityIndicator size="small" color={COLORS.textDisabled} />
            ) : (
              <Text style={sh.gpsText}>
                {scheduleLat !== null ? "📍 Localização GPS adicionada" : "Usar minha localização atual"}
              </Text>
            )}
          </TouchableOpacity>

          {/* CTA */}
          <TouchableOpacity
            style={[sh.cta, !canConfirm && sh.ctaDim]}
            onPress={onConfirm}
            disabled={!canConfirm}
            activeOpacity={0.85}
          >
            <Text style={sh.ctaText}>Enviar Convite</Text>
          </TouchableOpacity>

          <TouchableOpacity style={sh.cancelBtn} onPress={onClose}>
            <Text style={sh.cancelText}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const sh = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.55)" },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: SIZES.padding.lg,
    paddingTop: 12,
    maxHeight: "85%",
  },
  handle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: "center",
    marginBottom: 24,
  },
  title: {
    fontSize: 28,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    letterSpacing: -0.5,
    marginBottom: 4,
  },
  sub: {
    fontSize: 16,
    color: COLORS.textSecondary,
    marginBottom: 20,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.border,
    marginBottom: 24,
  },

  fieldLabel: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textDisabled,
    letterSpacing: 2,
    marginBottom: 10,
  },

  // Date picker card
  pickerCard: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  pickerTextBlock: { flex: 1 },
  pickerDay: {
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weight.medium,
    color: COLORS.textSecondary,
    textTransform: "capitalize",
    marginBottom: 2,
  },
  pickerTime: {
    fontSize: 26,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    letterSpacing: -0.5,
  },

  // Location
  locationRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.lg,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
    marginBottom: 8,
  },
  locationIcon: { fontSize: 16 },
  locationInput: {
    flex: 1,
    paddingVertical: 14,
    fontSize: 15,
    color: COLORS.text,
  },

  // GPS row — ghost, não intrusivo
  gpsRow: { paddingVertical: 8, paddingHorizontal: 4, marginBottom: 24 },
  gpsText: { fontSize: 13, color: COLORS.textDisabled },

  // CTA
  cta: {
    height: SIZES.component.buttonLg,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.xl,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  ctaDim: { opacity: 0.3 },
  ctaText: { fontSize: 17, fontWeight: TYPOGRAPHY.weight.semiBold, color: "#FFF" },

  cancelBtn: { alignItems: "center", paddingVertical: 14 },
  cancelText: { fontSize: 14, color: COLORS.textDisabled },
});

// ─── Helpers ──────────────────────────────────────────────────
function computeExpiry(expiresAt: string | undefined) {
  if (!expiresAt) return { label: null, isExpired: false, isUrgent: false };
  const diff      = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0)  return { label: null, isExpired: true, isUrgent: false };
  const totalMins = Math.floor(diff / 60000);
  const hours     = Math.floor(totalMins / 60);
  const mins      = totalMins % 60;
  const isUrgent  = hours < 12;
  if (hours >= 24) {
    const days   = Math.floor(hours / 24);
    const remHrs = hours % 24;
    return { label: `${days}d ${remHrs}h restantes`, isExpired: false, isUrgent: false };
  }
  if (hours > 0) return { label: `${hours}h ${mins}min restantes`, isExpired: false, isUrgent };
  return { label: `${mins}min restantes`, isExpired: false, isUrgent: true };
}

function formatTime(dateStr: string) {
  return new Date(dateStr).toLocaleTimeString("pt-BR", {
    hour: "2-digit", minute: "2-digit",
  });
}

function formatMeetDateTime(d: Date) {
  return d.toLocaleString("pt-BR", {
    weekday: "short", day: "2-digit", month: "short",
    hour: "2-digit", minute: "2-digit",
  });
}

// ─── Tipos ────────────────────────────────────────────────────
type Message = {
  id: string;
  match_id: string;
  sender_id: string;
  content: string;
  created_at: string;
};

type TratoInfo = {
  status: "none" | "pending" | "accepted" | "revoked";
  id?: string;
  i_am_requesting?: boolean;
  accepted_at?: string;
  expires_at?: string;
  revoked_at?: string;
  proposed_time?: string;
  proposed_location?: string;
};

type MeetingSchedule = {
  trato_id: string;
  scheduled_time: string;
  lat_agreed: number | null;
  lng_agreed: number | null;
  set_by: string;
  location_name: string | null;
};

// ════════════════════════════════════════════════════════════════
//  COMPONENTE PRINCIPAL
// ════════════════════════════════════════════════════════════════
export default function Chat() {
  const { matchId }       = useLocalSearchParams<{ matchId: string }>();
  const { user, profile } = useAuth();
  const router            = useRouter();
  const insets            = useSafeAreaInsets();

  // ── Estado ────────────────────────────────────────────────
  const [messages,       setMessages]       = useState<Message[]>([]);
  const [otherName,      setOtherName]      = useState("");
  const [otherPhoto,     setOtherPhoto]     = useState<string | null>(null);
  const [otherId,        setOtherId]        = useState<string | null>(null);
  const [isVerified,     setIsVerified]     = useState(false);
  const [text,           setText]           = useState("");
  const [loading,        setLoading]        = useState(true);
  const [sending,        setSending]        = useState(false);
  const [trato,          setTrato]          = useState<TratoInfo>({ status: "none" });
  const [tratoModal,     setTratoModal]     = useState(false);
  const [tratoActing,    setTratoActing]    = useState(false);
  const [dateConfirmed,  setDateConfirmed]  = useState(false);
  const [reviewed,       setReviewed]       = useState(false);
  const [starsGiven,     setStarsGiven]     = useState<number | null>(null);
  const [tagsGiven,      setTagsGiven]      = useState<string[]>([]);
  const [showReview,     setShowReview]     = useState(false);
  const [sharedInterests, setSharedInterests] = useState<string[]>([]);
  const [otherPrompt,    setOtherPrompt]    = useState<{ q: string; a: string } | null>(null);
  const [confirmingDate, setConfirmingDate] = useState(false);
  const [dateLoading,    setDateLoading]    = useState(false);
  const [confirmingRevoke, setConfirmingRevoke] = useState(false);
  const [tick,           setTick]           = useState(0);
  const [blindMode,      setBlindMode]      = useState(false);
  const [meetingSchedule, setMeetingSchedule] = useState<MeetingSchedule | null>(null);
  const [schedulingModal, setSchedulingModal] = useState(false);
  const [claimingReward,  setClaimingReward]  = useState(false);
  const [scheduledAt,    setScheduledAt]    = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [scheduleLat,    setScheduleLat]    = useState<number | null>(null);
  const [scheduleLng,    setScheduleLng]    = useState<number | null>(null);
  const [fetchingGps,    setFetchingGps]    = useState(false);
  // Menu 3 pontinhos
  const [showMenu,          setShowMenu]          = useState(false);
  // Propor Trato
  const [proposeSheet,      setProposeSheet]      = useState(false);
  const [locationNameInput, setLocationNameInput] = useState("");
  // Trato Status Sheet (substitui todos os banners do topo)
  const [showTratoSheet,    setShowTratoSheet]    = useState(false);

  const flatListRef = useRef<FlatList>(null);

  // ── Init ──────────────────────────────────────────────────
  useEffect(() => {
    if (!matchId || !user) return;
    loadChatData();
    loadTrato();
  }, [matchId]);

  async function loadChatData() {
    setLoading(true);

    const [{ data: matchData }, { data: reviewData }] = await Promise.all([
      supabase
        .from("matches")
        .select(`user1_id, user2_id, date_confirmed_at, blind_mode,
          user1:users!matches_user1_id_fkey(id, name, is_verified, interests, prompt1_question, prompt1_answer),
          user2:users!matches_user2_id_fkey(id, name, is_verified, interests, prompt1_question, prompt1_answer)`)
        .eq("id", matchId)
        .single(),
      supabase
        .from("reviews")
        .select("stars, tags")
        .eq("reviewer_id", user!.id)
        .eq("match_id", matchId)
        .maybeSingle(),
    ]);

    if (reviewData) {
      setReviewed(true);
      setStarsGiven(reviewData.stars ?? null);
      setTagsGiven(reviewData.tags ?? []);
    }

    if (matchData) {
      const isUser1 = matchData.user1_id === user!.id;
      const other   = isUser1
        ? (Array.isArray(matchData.user2) ? matchData.user2[0] : matchData.user2)
        : (Array.isArray(matchData.user1) ? matchData.user1[0] : matchData.user1);

      setOtherName(other?.name ?? "");
      setOtherId(other?.id ?? null);
      setIsVerified(!!(other?.is_verified));
      setDateConfirmed(!!(matchData as any).date_confirmed_at);
      setBlindMode(!!(matchData as any).blind_mode);

      const myInterests: string[]    = (profile as any)?.interests ?? [];
      const theirInterests: string[] = other?.interests ?? [];
      setSharedInterests(theirInterests.filter((i: string) => myInterests.includes(i)));

      if (other?.prompt1_question && other?.prompt1_answer) {
        setOtherPrompt({ q: other.prompt1_question, a: other.prompt1_answer });
      }

      if (other?.id) {
        const { data: photos } = await supabase
          .from("profile_photos")
          .select("photo_path")
          .eq("user_id", other.id)
          .eq("position", 1)
          .maybeSingle();
        if (photos?.photo_path) {
          const { data: url } = supabase.storage
            .from("profile-photos")
            .getPublicUrl(photos.photo_path);
          setOtherPhoto(url.publicUrl);
        }
      }
    }

    const { data: msgs } = await supabase
      .from("messages")
      .select("*")
      .eq("match_id", matchId)
      .order("created_at", { ascending: false })
      .limit(50);

    setMessages(msgs ?? []);
    setLoading(false);
    markAsRead();
  }

  async function markAsRead() {
    if (!matchId || !user) return;
    await supabase.from("chat_read_receipts").upsert(
      { user_id: user.id, match_id: matchId, last_read_at: new Date().toISOString() },
      { onConflict: "user_id,match_id" }
    );
  }

  async function loadTrato() {
    const { data } = await supabase.rpc("get_trato_status", { p_match_id: matchId });
    if (data) {
      setTrato(data as TratoInfo);
      setConfirmingRevoke(false);
    }
  }

  // Countdown
  useEffect(() => {
    if (trato.status !== "accepted") return;
    const t = setInterval(() => setTick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, [trato.status]);

  // Carrega agendamento quando trato é aceito
  useEffect(() => {
    if (trato.status === "accepted" && trato.id) {
      loadMeetingSchedule(trato.id);
    }
  }, [trato.id, trato.status]);

  // Realtime
  useEffect(() => {
    if (!matchId) return;
    const channel = supabase
      .channel(`chat:${matchId}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "messages",
        filter: `match_id=eq.${matchId}`,
      }, (payload) => {
        setMessages((prev) => [payload.new as Message, ...prev]);
        if ((payload.new as Message).sender_id !== user?.id) markAsRead();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [matchId]);

  // ── Ações ────────────────────────────────────────────────
  async function sendMessage() {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    const prevText = text;
    setText("");
    const { error } = await supabase.from("messages").insert({
      match_id: matchId, sender_id: user!.id, content: trimmed,
    });
    setSending(false);
    if (error) {
      setText(prevText);
      Alert.alert("Erro", "Mensagem não foi enviada. Tente novamente.");
    }
  }

  async function handleProposeTrato(pd?: Date, pl?: string) {
    setProposeSheet(false);
    setTratoActing(true);
    const params: Record<string, any> = {
      p_match_id:   matchId,
      p_user_agent: `${Platform.OS}/${Device.modelName ?? "unknown"}`,
    };
    if (pd) params.p_proposed_time = pd.toISOString();
    if (pl) params.p_proposed_location = pl;
    const { data, error } = await supabase.rpc("propose_trato", params);
    setTratoActing(false);
    if (error) {
      Alert.alert("Erro", "Não foi possível propor O Trato.");
      return;
    }
    if (data?.success || data?.error === "already_exists") {
      await loadTrato();
      setTratoModal(true);
    } else {
      Alert.alert("Erro", "Não foi possível propor O Trato.");
    }
  }

  async function handleAcceptTrato(biometricConfirmed: boolean) {
    if (!trato.id) return;
    const { data, error: rpcErr } = await supabase.rpc("accept_trato", {
      p_trato_id:             trato.id,
      p_user_agent:           `${Platform.OS}/${Device.modelName ?? "unknown"}`,
      p_biometric_confirmed:  biometricConfirmed,
      p_declaration_accepted: !biometricConfirmed, // web/sem bio usa declaração
    });
    if (rpcErr) {
      Alert.alert("Erro", "Não foi possível aceitar O Trato.");
      return;
    }
    if (data?.success) {
      // Recarrega trato para obter proposed_time / proposed_location
      const { data: updated } = await supabase.rpc("get_trato_status", { p_match_id: matchId });
      if (updated) {
        const t = updated as TratoInfo;
        setTrato(t);
        // Auto-agenda com os valores sugeridos na proposta
        if (t.proposed_time && t.id && new Date(t.proposed_time) > new Date()) {
          const rpc: Record<string, any> = {
            p_trato_id:       t.id,
            p_scheduled_time: t.proposed_time,
          };
          if (t.proposed_location) rpc.p_location_name = t.proposed_location;
          await supabase.rpc("set_trato_meeting", rpc);
          await loadMeetingSchedule(t.id);
        }
      }
      setTratoModal(false);
    } else {
      Alert.alert("Erro", "Não foi possível aceitar O Trato.");
    }
  }

  async function doRevokeTrato() {
    if (!trato.id) return;
    setTratoActing(true);
    setConfirmingRevoke(false);
    const { data, error } = await supabase.rpc("revoke_trato", { p_trato_id: trato.id });
    if (error || (data && !data.success)) {
      setTratoActing(false);
      Alert.alert("Erro", "Não foi possível revogar O Trato.");
      return;
    }
    await loadTrato();
    setTratoActing(false);
  }

  async function doConfirmDate() {
    setDateLoading(true);
    const { data, error } = await supabase.rpc("confirm_date", { p_match_id: matchId });
    setDateLoading(false);
    setConfirmingDate(false);
    if (error)          { Alert.alert("Erro", error.message); return; }
    if (data?.success)  setDateConfirmed(true);
    else Alert.alert("Erro", `Não foi possível confirmar. (${data?.error ?? "verifique o trato"})`);
  }

  async function loadMeetingSchedule(tratoId: string) {
    const { data } = await supabase
      .from("trato_meeting_schedule")
      .select("*")
      .eq("trato_id", tratoId)
      .maybeSingle();
    setMeetingSchedule(data ?? null);
    if (data) {
      setScheduledAt(new Date(data.scheduled_time));
      setScheduleLat(data.lat_agreed !== null ? Number(data.lat_agreed) : null);
      setScheduleLng(data.lng_agreed !== null ? Number(data.lng_agreed) : null);
      if (data.location_name) setLocationNameInput(data.location_name);
    }
  }

  async function fetchScheduleGps() {
    setFetchingGps(true);
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permissão necessária", "Precisamos da sua localização para marcar o local.");
      setFetchingGps(false);
      return;
    }
    const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    setScheduleLat(loc.coords.latitude);
    setScheduleLng(loc.coords.longitude);
    setFetchingGps(false);
  }

  async function handleScheduleMeeting() {
    if (!locationNameInput.trim() && scheduleLat === null) {
      Alert.alert("Localização necessária", "Adicione um nome de local ou use sua localização GPS.");
      return;
    }
    if (!trato.id) return;
    const rpcParams: Record<string, any> = {
      p_trato_id:       trato.id,
      p_scheduled_time: scheduledAt.toISOString(),
    };
    if (scheduleLat !== null) {
      rpcParams.p_lat = scheduleLat;
      rpcParams.p_lng = scheduleLng;
    }
    if (locationNameInput.trim()) rpcParams.p_location_name = locationNameInput.trim();
    const { data } = await supabase.rpc("set_trato_meeting", rpcParams);
    if (data?.success) {
      setSchedulingModal(false);
      await loadMeetingSchedule(trato.id);
    } else {
      const msgs: Record<string, string> = {
        unauthenticated:          "Sessão expirada.",
        trato_not_found:          "Trato não encontrado.",
        not_a_participant:        "Você não é participante deste trato.",
        trato_must_be_accepted:   "O trato precisa estar aceito para agendar.",
        scheduled_time_in_past:   "O horário escolhido já passou.",
        invalid_coordinates:      "Localização inválida.",
      };
      Alert.alert("Não foi possível agendar", msgs[data?.error] ?? data?.error ?? "Tente novamente.");
    }
  }

  async function handleClaimReward() {
    if (!trato.id) return;
    setClaimingReward(true);
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permissão necessária", "Precisamos da sua localização para verificar o encontro.");
      setClaimingReward(false);
      return;
    }
    const loc  = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const { data } = await supabase.rpc("claim_trato_reward", {
      p_trato_id:    trato.id,
      p_current_lat: loc.coords.latitude,
      p_current_lng: loc.coords.longitude,
    });
    setClaimingReward(false);
    if (data?.success) {
      Alert.alert("🎉 Recompensa!", `+${data.coins_awarded} moedas conquistadas!\n\nVocês se encontraram de verdade!`);
    } else {
      const msgs: Record<string, string> = {
        unauthenticated:                       "Sessão expirada.",
        trato_not_found:                       "Trato não encontrado.",
        not_a_participant:                     "Você não é participante deste trato.",
        trato_not_accepted:                    "O trato precisa estar aceito.",
        meet_not_scheduled:                    "Agende o encontro primeiro.",
        both_users_must_be_verified:           "Ambos precisam ter perfil verificado.",
        reward_already_claimed_for_this_pair:  "Recompensa já resgatada para esta dupla.",
        weekly_reward_limit_exceeded:          "Limite semanal de 2 recompensas atingido.",
        outside_scheduled_time_window:         "Fora da janela de horário (±90 min do agendado).",
        caller_too_far_from_location:          `Você está longe do local combinado (${data?.distance_meters}m · máx. ${data?.max_meters}m).`,
        other_user_not_checked_in:             `${otherName} ainda não fez check-in no Radar.`,
        other_user_too_far_from_location:      `${otherName} está longe do local combinado (${data?.distance_meters}m).`,
      };
      Alert.alert("Não foi possível", msgs[data?.error] ?? data?.error ?? "Tente novamente.");
    }
  }

  function openTratoModal() {
    if (trato.status === "none") {
      setProposeSheet(true);
    } else if (trato.status === "accepted") {
      setShowTratoSheet(true);
    } else if (trato.status === "pending" && !trato.i_am_requesting) {
      setTratoModal(true);
    } else if (trato.status === "pending" && trato.i_am_requesting) {
      setTratoModal(true);
    } else if (trato.status === "revoked") {
      setShowTratoSheet(true);
    }
  }

  function handleReport() {
    setShowMenu(false);
    router.push(`/user/${otherId}` as any);
  }

  function handleUnmatch() {
    setShowMenu(false);
    Alert.alert(
      "Desfazer match?",
      `Você e ${otherName} deixarão de se ver. Esta ação não pode ser desfeita.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Desfazer",
          style: "destructive",
          onPress: async () => {
            const { error } = await supabase
              .from("matches")
              .update({ status: "expired" })
              .eq("id", matchId);
            if (error) {
              Alert.alert("Erro", "Não foi possível desfazer o match.");
              return;
            }
            router.back();
          },
        },
      ]
    );
  }

  // ── Compact countdown bar — só aparece quando urgente ───────
  function renderUrgentBanner() {
    if (trato.status !== "accepted") return null;
    void tick;
    const expiry = computeExpiry(trato.expires_at);
    if (!expiry.label || !expiry.isUrgent) return null;
    return (
      <TouchableOpacity
        style={s.urgentBar}
        onPress={() => setShowTratoSheet(true)}
        activeOpacity={0.85}
      >
        <Text style={s.urgentBarText}>
          ⚡ {expiry.label} restantes para confirmar o encontro
        </Text>
      </TouchableOpacity>
    );
  }

  // ── Render mensagem ───────────────────────────────────────
  function renderMessage({ item }: { item: Message }) {
    const isMine = item.sender_id === user?.id;
    return (
      <View style={[s.bubbleWrapper, isMine ? s.wrapperMine : s.wrapperTheirs]}>
        <View style={[s.bubble, isMine ? s.bubbleMine : s.bubbleTheirs]}>
          <Text style={[s.bubbleText, isMine ? s.textMine : s.textTheirs]}>
            {item.content}
          </Text>
          <Text style={[s.bubbleTime, isMine ? s.timeMine : s.timeTheirs]}>
            {formatTime(item.created_at)}
          </Text>
        </View>
      </View>
    );
  }

  // TratoBubble visível: pendente E eu preciso aceitar
  const showTratoBubble =
    trato.status === "pending" && !trato.i_am_requesting;

  // ── JSX ───────────────────────────────────────────────────
  return (
    <View style={[s.root, { paddingTop: insets.top }]}>

      {/* ── Header ───────────────────────────────────────── */}
      <View style={s.headerOuter}>
        <View style={s.header}>

          {/* ← Voltar */}
          <TouchableOpacity onPress={() => router.back()} style={s.backBtn} hitSlop={8}>
            <Text style={s.backIcon}>‹</Text>
          </TouchableOpacity>

          {/* Avatar + nome + badge → abre perfil */}
          <TouchableOpacity
            style={s.headerProfile}
            activeOpacity={0.8}
            onPress={() => otherId && router.push(`/user/${otherId}` as any)}
          >
            <View style={s.avatarWrap}>
              {otherPhoto && !(blindMode && messages.length < 5) ? (
                <Image source={{ uri: otherPhoto }} style={s.headerAvatar} />
              ) : (
                <View style={[s.headerAvatar, s.headerAvatarEmpty]}>
                  <Text style={s.headerAvatarLetter}>
                    {blindMode && messages.length < 5
                      ? "👁️"
                      : otherName.charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}
              {/* Indicador online (sempre verde enquanto o chat está aberto) */}
              <View style={s.onlineDot} />
            </View>

            <View style={s.headerText}>
              <View style={s.nameRow}>
                <Text style={s.headerName} numberOfLines={1}>
                  {blindMode && messages.length < 5 ? "Às Cegas" : otherName}
                </Text>
                {/* Selo de verificação azul */}
                {isVerified && !blindMode && (
                  <View style={s.verifiedBadge}>
                    <Text style={s.verifiedBadgeText}>✓</Text>
                  </View>
                )}
              </View>
              <Text style={s.headerSub}>
                {trato.status === "accepted" ? "Encontro confirmado" :
                 trato.status === "pending"  ? "Resposta pendente" :
                 "Match ativo"}
              </Text>
            </View>
          </TouchableOpacity>

          {/* Pill do Trato — ícone + label legível */}
          <TouchableOpacity
            style={[
              s.tratoPill,
              trato.status === "accepted" && s.tratoPillAccepted,
              trato.status === "pending"  && s.tratoPillPending,
            ]}
            onPress={openTratoModal}
            disabled={tratoActing}
            activeOpacity={0.75}
          >
            {tratoActing ? (
              <ActivityIndicator size="small" color={COLORS.primary} />
            ) : (
              <>
                <Text style={s.tratoPillIcon}>
                  {trato.status === "accepted" ? "🤝" :
                   trato.status === "pending"  ? "⏳" : "🤝"}
                </Text>
                <Text style={[
                  s.tratoPillLabel,
                  trato.status === "accepted" && s.tratoPillLabelAccepted,
                ]}>
                  {trato.status === "accepted" ? "Trato" :
                   trato.status === "pending" && trato.i_am_requesting ? "Aguardando" :
                   trato.status === "pending" ? "Responder" :
                   "O Trato"}
                </Text>
              </>
            )}
          </TouchableOpacity>

          {/* · · · Menu */}
          <TouchableOpacity
            onPress={() => setShowMenu(true)}
            style={s.menuBtn}
            hitSlop={8}
          >
            <Text style={s.menuDots}>⋮</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Countdown urgente (único banner persistente) ───── */}
      {renderUrgentBanner()}

      {/* ── Blind mode progress bar ──────────────────────── */}
      {blindMode && messages.length < 5 && (
        <View style={s.blindBar}>
          <View style={s.blindBarInner}>
            <Text style={s.blindBarText}>
              👁️ Modo Às Cegas · {messages.length}/5 mensagens para revelar
            </Text>
            <View style={s.blindProgress}>
              <View
                style={[
                  s.blindProgressFill,
                  { width: `${(messages.length / 5) * 100}%` as any },
                ]}
              />
            </View>
          </View>
        </View>
      )}

      {/* ── TratoBubble sticky (eu preciso aceitar) ──────── */}
      {showTratoBubble && (
        <TratoBubble
          proposerName={otherName}
          proposedTime={trato.proposed_time}
          proposedLocation={trato.proposed_location}
          onViewInvite={() => setTratoModal(true)}
          onDecline={() => setTrato({ status: "none" })}
          acting={tratoActing}
        />
      )}

      {/* ── Mensagens + input ────────────────────────────── */}
      {loading ? (
        <View style={s.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <KeyboardAvoidingView
          style={s.flex}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={0}
        >
          <FlatList
            ref={flatListRef}
            data={messages}
            keyExtractor={(item) => item.id}
            renderItem={renderMessage}
            inverted
            contentContainerStyle={s.messageList}
            showsVerticalScrollIndicator={false}
            ListHeaderComponent={
              meetingSchedule ? (
                <View style={s.invertedFix}>
                  <EventCard
                    schedule={meetingSchedule}
                    canClaim={trato.status === "accepted" && !dateConfirmed}
                    claiming={claimingReward}
                    onClaim={handleClaimReward}
                    onUpdateSchedule={() => setSchedulingModal(true)}
                  />
                </View>
              ) : null
            }
            ListEmptyComponent={
              <View style={s.invertedFix}>
                <IceBreaker
                  otherName={otherName}
                  shared={sharedInterests}
                  otherPrompt={otherPrompt}
                  onUse={(t) => setText(t)}
                />
              </View>
            }
          />

          {/* ── Input bar ─────────────────────────────────── */}
          <View style={[s.inputBarOuter, { paddingBottom: insets.bottom + 8 }]}>
            <View style={s.inputBar}>

              {/* "🛡️ Propor O Trato" — visível quando ainda não proposto */}
              {(trato.status === "none" || trato.status === "revoked") && (
                <TouchableOpacity
                  style={s.tratoInputBtn}
                  onPress={() => setProposeSheet(true)}
                  disabled={tratoActing}
                  activeOpacity={0.8}
                >
                  {tratoActing
                    ? <ActivityIndicator size="small" color={COLORS.primary} />
                    : <Text style={s.tratoInputBtnText}>🛡️</Text>
                  }
                </TouchableOpacity>
              )}

              <TextInput
                style={s.input}
                placeholder="Mensagem..."
                placeholderTextColor={COLORS.textDisabled}
                value={text}
                onChangeText={setText}
                multiline
                maxLength={1000}
                onSubmitEditing={Platform.OS === "web" ? sendMessage : undefined}
              />

              <TouchableOpacity
                style={[s.sendBtn, (!text.trim() || sending) && s.sendBtnDisabled]}
                onPress={sendMessage}
                disabled={!text.trim() || sending}
              >
                {sending
                  ? <ActivityIndicator size="small" color="#FFF" />
                  : <Text style={s.sendIcon}>↑</Text>
                }
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      )}

      {/* ── Modal legal O Trato ───────────────────────────── */}
      <OTratoModal
        visible={tratoModal}
        otherName={otherName}
        mode={trato.i_am_requesting ? "propose" : "accept"}
        onAccept={handleAcceptTrato}
        onClose={() => setTratoModal(false)}
      />

      {/* ── ProposeSheet — propor encontro com data/local ── */}
      <ProposeSheet
        visible={proposeSheet}
        otherName={otherName}
        onConfirm={(pd, pl) => handleProposeTrato(pd, pl)}
        onClose={() => setProposeSheet(false)}
      />

      {/* ── TratoStatusSheet ─────────────────────────────── */}
      <TratoStatusSheet
        visible={showTratoSheet}
        trato={trato}
        otherName={otherName}
        meetingSchedule={meetingSchedule}
        dateConfirmed={dateConfirmed}
        reviewed={reviewed}
        starsGiven={starsGiven}
        tagsGiven={tagsGiven}
        confirmingRevoke={confirmingRevoke}
        confirmingDate={confirmingDate}
        dateLoading={dateLoading}
        tratoActing={tratoActing}
        claimingReward={claimingReward}
        tick={tick}
        matchId={matchId as string}
        onClose={() => setShowTratoSheet(false)}
        onSchedule={() => { setShowTratoSheet(false); setSchedulingModal(true); }}
        onRevoke={() => setConfirmingRevoke(true)}
        onRevokeCancel={() => setConfirmingRevoke(false)}
        onRevokeConfirm={doRevokeTrato}
        onConfirmDate={() => setConfirmingDate(true)}
        onConfirmDateCancel={() => setConfirmingDate(false)}
        onConfirmDateOk={doConfirmDate}
        onClaimReward={handleClaimReward}
        onReview={() => { setShowTratoSheet(false); router.push(`/review/${matchId}`); }}
        onPropose={() => { setShowTratoSheet(false); setProposeSheet(true); }}
      />

      {/* ── Modal: Agendar Encontro (Premium) ────────────── */}
      <SchedulingSheet
        visible={schedulingModal}
        scheduledAt={scheduledAt}
        locationName={locationNameInput}
        scheduleLat={scheduleLat}
        fetchingGps={fetchingGps}
        onChangeDate={(d) => setScheduledAt(d)}
        onChangeLocation={(t) => setLocationNameInput(t)}
        onGetGps={fetchScheduleGps}
        onConfirm={handleScheduleMeeting}
        onClose={() => setSchedulingModal(false)}
      />

      {/* ── Menu 3 pontinhos ─────────────────────────────── */}
      <Modal
        visible={showMenu}
        transparent
        animationType="fade"
        onRequestClose={() => setShowMenu(false)}
      >
        <Pressable style={s.menuOverlay} onPress={() => setShowMenu(false)}>
          <View style={[s.menuSheet, { marginTop: insets.top + 60 }]}>
            <Text style={s.menuTitle}>{otherName}</Text>
            <TouchableOpacity style={s.menuItem} onPress={handleReport}>
              <Text style={s.menuItemIcon}>🚩</Text>
              <Text style={s.menuItemText}>Denunciar perfil</Text>
            </TouchableOpacity>
            <View style={s.menuDivider} />
            <TouchableOpacity style={s.menuItem} onPress={handleUnmatch}>
              <Text style={s.menuItemIcon}>💔</Text>
              <Text style={[s.menuItemText, { color: COLORS.error }]}>Desfazer match</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

// ════════════════════════════════════════════════════════════════
//  STYLES
// ════════════════════════════════════════════════════════════════
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },

  // ── Header ──────────────────────────────────────────────
  headerOuter: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 4,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 10,
    gap: 6,
  },
  backBtn:  { padding: 8, marginRight: 0 },
  backIcon: { fontSize: 30, color: COLORS.primary, lineHeight: 32 },

  headerProfile: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  avatarWrap: { position: "relative" },
  headerAvatar: {
    width: 42, height: 42, borderRadius: 21,
    backgroundColor: COLORS.surfaceHigh,
  },
  headerAvatarEmpty: {
    justifyContent: "center", alignItems: "center",
    backgroundColor: COLORS.primarySurface,
  },
  headerAvatarLetter: {
    fontSize: 17, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.primary,
  },
  onlineDot: {
    position: "absolute", bottom: 1, right: 1,
    width: 10, height: 10, borderRadius: 5,
    backgroundColor: COLORS.success,
    borderWidth: 1.5, borderColor: COLORS.surface,
  },

  headerText: { flex: 1 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  headerName: {
    fontSize: 16, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.text, flexShrink: 1,
  },
  verifiedBadge: {
    width: 16, height: 16, borderRadius: 8,
    backgroundColor: "#1D9BF0",
    justifyContent: "center", alignItems: "center",
  },
  verifiedBadgeText: { fontSize: 9, color: "#FFF", fontWeight: TYPOGRAPHY.weight.extraBold },
  headerSub: { fontSize: 11, color: COLORS.primary, marginTop: 1, fontWeight: TYPOGRAPHY.weight.medium },

  tratoPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: SIZES.radius.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  tratoPillAccepted: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primarySurface,
  },
  tratoPillPending: {
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceHigh,
  },
  tratoPillIcon: { fontSize: 13 },
  tratoPillLabel: {
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.textSecondary,
    letterSpacing: 0.1,
  },
  tratoPillLabelAccepted: { color: COLORS.primary },

  menuBtn:  { padding: 8 },
  menuDots: { fontSize: 22, color: COLORS.textSecondary, fontWeight: TYPOGRAPHY.weight.bold },

  // ── Urgent bar (único banner persistente) ────────────────
  urgentBar: {
    backgroundColor: "#1E1509",
    borderBottomWidth: 1, borderBottomColor: "#F59E0B33",
    paddingHorizontal: 16, paddingVertical: 10,
    alignItems: "center",
  },
  urgentBarText: {
    fontSize: 12, fontWeight: TYPOGRAPHY.weight.semiBold,
    color: "#F59E0B",
  },

  // ── Blind bar ────────────────────────────────────────────
  blindBar: {
    backgroundColor: "#15152A",
    paddingVertical: 8, paddingHorizontal: 16,
    alignItems: "center",
    borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.08)",
  },
  blindBarInner:    { width: "100%", maxWidth: 480, gap: 6 },
  blindBarText:     { fontSize: 12, color: "#A78BFA", fontWeight: TYPOGRAPHY.weight.semiBold, textAlign: "center" },
  blindProgress:    { height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.12)", overflow: "hidden" },
  blindProgressFill:{ height: 4, borderRadius: 2, backgroundColor: "#7C3AED" },

  // ── Mensagens ────────────────────────────────────────────
  messageList: {
    paddingHorizontal: 16, paddingVertical: 16,
    alignSelf: "center", width: "100%", maxWidth: 480,
  },
  invertedFix: {
    transform: [{ scaleY: -1 }],
  },
  bubbleWrapper: { marginBottom: 6, flexDirection: "row" },
  wrapperMine:   { justifyContent: "flex-end" },
  wrapperTheirs: { justifyContent: "flex-start" },
  bubble: {
    maxWidth: "76%",
    borderRadius: 20,
    paddingHorizontal: 14, paddingVertical: 9,
  },
  bubbleMine: {
    backgroundColor: COLORS.primary,
    borderBottomRightRadius: 4,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3, shadowRadius: 5, elevation: 3,
  },
  bubbleTheirs: {
    backgroundColor: COLORS.surface,
    borderBottomLeftRadius: 4,
    borderWidth: 1, borderColor: COLORS.border,
  },
  bubbleText: { fontSize: 15, lineHeight: 22 },
  textMine:   { color: "#FFF" },
  textTheirs: { color: COLORS.text },
  bubbleTime: { fontSize: 10, marginTop: 3 },
  timeMine:   { color: "rgba(255,255,255,0.55)", textAlign: "right" },
  timeTheirs: { color: COLORS.textDisabled },

  // ── Input bar ────────────────────────────────────────────
  inputBarOuter: {
    backgroundColor: COLORS.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.06, shadowRadius: 4, elevation: 4,
  },
  inputBar: {
    width: "100%", maxWidth: 480,
    flexDirection: "row", alignItems: "flex-end",
    paddingHorizontal: 12, paddingTop: 10, gap: 8,
  },

  // Botão "🛡️ Propor O Trato" — destaque visual com glow
  tratoInputBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: COLORS.primaryDark,
    borderWidth: 2, borderColor: COLORS.primary,
    justifyContent: "center", alignItems: "center",
    flexShrink: 0,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6, shadowRadius: 10, elevation: 6,
  },
  tratoInputBtnText: { fontSize: 20 },

  input: {
    flex: 1,
    backgroundColor: COLORS.background,
    borderRadius: 24,
    paddingHorizontal: 16, paddingVertical: 10,
    fontSize: 15, color: COLORS.text,
    maxHeight: 100,
    borderWidth: 1, borderColor: COLORS.border,
  },
  sendBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: COLORS.primary,
    justifyContent: "center", alignItems: "center",
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.4, shadowRadius: 7, elevation: 5,
  },
  sendBtnDisabled: { opacity: 0.3, shadowOpacity: 0 },
  sendIcon: { fontSize: 20, color: "#FFF", fontWeight: TYPOGRAPHY.weight.bold },

  // (scheduling modal moved to SchedulingSheet component)

  // ── Menu 3 pontinhos ─────────────────────────────────────
  menuOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)" },
  menuSheet: {
    position: "absolute",
    right: 12,
    backgroundColor: COLORS.surfaceHigh,
    borderRadius: SIZES.radius.lg,
    minWidth: 200,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 14,
    elevation: 12,
  },
  menuTitle:    { fontSize: 12, fontWeight: TYPOGRAPHY.weight.bold, color: COLORS.textDisabled, letterSpacing: 1.2, paddingHorizontal: 16, paddingVertical: 10 },
  menuItem:     { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 14, gap: 12 },
  menuItemIcon: { fontSize: 18 },
  menuItemText: { fontSize: 15, color: COLORS.text, fontWeight: TYPOGRAPHY.weight.medium },
  menuDivider:  { height: 1, backgroundColor: COLORS.border, marginHorizontal: 16 },
});
