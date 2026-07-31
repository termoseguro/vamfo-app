/**
 * app/d/[token].tsx — Share My Date (página pública)
 *
 * O amigo/familiar abre este link SEM ter conta no VAMFO.
 * Mostra: quem avisou, com quem vai encontrar (só primeiro nome),
 * onde e quando — nada além disso.
 *
 * Privacidade por construção (migration 063):
 *  • sem foto, sem sobrenome, sem perfil da outra pessoa;
 *  • snapshot congelado no momento do compartilhamento;
 *  • expira 24h após o horário do encontro;
 *  • token de 128 bits (não enumerável) é a única credencial.
 */

import { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  TouchableOpacity,
  Linking,
  Platform,
} from "react-native";
import { useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY, FONTS } from "../../lib/theme";

type SharePayload = {
  shared_by: string | null;
  meeting_with: string | null;
  scheduled_time: string | null;
  location_name: string | null;
  lat: number | null;
  lng: number | null;
};

export default function DateShareView() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!token) return;
    supabase.rpc("get_date_share", { p_token: token }).then(
      ({ data }) => {
        if (data?.success) {
          setPayload(data.payload as SharePayload);
          setExpiresAt(data.expires_at ?? null);
        } else {
          setError(true);
        }
        setLoading(false);
      },
      () => { setError(true); setLoading(false); }
    );
  }, [token]);

  function openMap() {
    if (!payload?.lat || !payload?.lng) return;
    const url =
      Platform.OS === "ios"
        ? `https://maps.apple.com/?ll=${payload.lat},${payload.lng}`
        : `https://www.google.com/maps/search/?api=1&query=${payload.lat},${payload.lng}`;
    Linking.openURL(url).catch(() => {});
  }

  const when = payload?.scheduled_time
    ? new Date(payload.scheduled_time).toLocaleString("pt-BR", {
        weekday: "long", day: "2-digit", month: "long",
        hour: "2-digit", minute: "2-digit",
      })
    : null;

  if (loading) {
    return (
      <View style={[s.root, s.center]}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  if (error || !payload) {
    return (
      <View style={[s.root, s.center]}>
        <Ionicons name="time-outline" size={48} color={COLORS.textDisabled} />
        <Text style={s.errTitle}>Link expirado</Text>
        <Text style={s.errText}>
          Este link de segurança não existe mais ou já passou das 24 horas.
        </Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={s.scroll} style={s.root}>
      <View style={s.card}>
        <LinearGradient
          colors={["rgba(74,222,154,0.16)", "rgba(74,222,154,0.02)"]}
          style={s.hero}
        >
          <Ionicons name="shield-checkmark" size={30} color="#4ADE9A" />
          <Text style={s.heroLabel}>ALERTA DE SEGURANÇA · VAMFO</Text>
        </LinearGradient>

        <Text style={s.title}>
          {payload.shared_by ?? "Alguém"} compartilhou{"\n"}os detalhes de um encontro
        </Text>
        <Text style={s.sub}>
          Você recebeu isso porque {payload.shared_by ?? "essa pessoa"} confia em você.
          Se algo parecer errado, entre em contato.
        </Text>

        <View style={s.rows}>
          <Row icon="person-outline" label="Vai encontrar">
            {payload.meeting_with ?? "—"}
          </Row>

          {when && (
            <Row icon="calendar-outline" label="Quando">{when}</Row>
          )}

          {payload.location_name && (
            <Row icon="location-outline" label="Onde">{payload.location_name}</Row>
          )}
        </View>

        {payload.lat && payload.lng ? (
          <TouchableOpacity style={s.mapBtn} onPress={openMap} activeOpacity={0.85}>
            <Ionicons name="map" size={16} color="#0E0E12" />
            <Text style={s.mapBtnText}>Ver local no mapa</Text>
          </TouchableOpacity>
        ) : null}

        {expiresAt && (
          <Text style={s.expiry}>
            Este link se apaga em{" "}
            {new Date(expiresAt).toLocaleString("pt-BR", {
              day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
            })}
          </Text>
        )}

        <View style={s.privacy}>
          <Ionicons name="lock-closed" size={13} color={COLORS.textDisabled} />
          <Text style={s.privacyText}>
            Por privacidade, o VAMFO mostra apenas o primeiro nome e o ponto de
            encontro combinado. Nenhuma foto ou perfil é compartilhado.
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

function Row({
  icon, label, children,
}: { icon: any; label: string; children: React.ReactNode }) {
  return (
    <View style={s.row}>
      <View style={s.rowIcon}>
        <Ionicons name={icon} size={16} color={COLORS.primaryLight} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.rowLabel}>{label}</Text>
        <Text style={s.rowValue}>{children}</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  center: { alignItems: "center", justifyContent: "center", padding: 40, gap: 10 },
  scroll: {
    padding: SIZES.padding.lg,
    paddingTop: 48,
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.xl,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: SIZES.padding.lg,
    overflow: "hidden",
  },
  hero: {
    alignItems: "center",
    gap: 8,
    paddingVertical: 20,
    borderRadius: SIZES.radius.lg,
    marginBottom: 18,
  },
  heroLabel: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#4ADE9A",
    letterSpacing: 1.6,
  },
  title: {
    fontSize: 22,
    fontFamily: FONTS.displayBold,
    color: COLORS.text,
    lineHeight: 30,
    marginBottom: 8,
  },
  sub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 19,
    marginBottom: 20,
  },
  rows: { gap: 14, marginBottom: 18 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 11 },
  rowIcon: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: COLORS.primarySurface,
    alignItems: "center", justifyContent: "center",
  },
  rowLabel: {
    fontSize: 10.5,
    color: COLORS.textDisabled,
    textTransform: "uppercase",
    letterSpacing: 0.8,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  rowValue: {
    fontSize: 15,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    marginTop: 2,
    textTransform: "capitalize",
  },
  mapBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#4ADE9A",
    borderRadius: SIZES.radius.xl,
    paddingVertical: 13,
    marginBottom: 14,
  },
  mapBtnText: {
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: "#0E0E12",
  },
  expiry: {
    fontSize: 11.5,
    color: COLORS.textDisabled,
    textAlign: "center",
    marginBottom: 14,
  },
  privacy: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius.md,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 12,
  },
  privacyText: {
    flex: 1,
    fontSize: 11,
    color: COLORS.textSecondary,
    lineHeight: 16,
  },
  errTitle: {
    fontSize: 20,
    fontFamily: FONTS.displayBold,
    color: COLORS.text,
  },
  errText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 19,
  },
});
