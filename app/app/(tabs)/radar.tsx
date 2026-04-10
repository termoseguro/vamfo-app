import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  TextInput,
  Modal,
  Alert,
  ActivityIndicator,
  Image,
} from "react-native";
import * as Location from "expo-location";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS } from "../../lib/theme";

type CheckinUser = {
  id: string;
  name: string;
  is_verified: boolean;
  aura_score: number;
  is_top_rated: boolean;
  city: string | null;
  job_title: string | null;
};

// Estrutura unificada: serve tanto para crossed_paths quanto para o
// check-in proprio do usuario. user_id e o ID do "outro", id e estavel
// para FlatList key, location_name traz o contexto (rua/distancia/local).
type Checkin = {
  id: string;
  user_id: string;
  location_name: string;
  expires_at: string; // crossed_at para crossings, expires_at para checkins
  user: CheckinUser;
  main_photo_url: string | null;
};

function timeRemaining(expiresAt: string): string {
  const diff = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0) return "Expirado";
  const hours = Math.floor(diff / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  if (hours > 0) return `${hours}h ${minutes}min`;
  return `${minutes}min`;
}

// Tempo relativo: "agora", "5min atras", "2h atras"
function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000)       return "agora há pouco";
  const min = Math.floor(diff / 60_000);
  if (min < 60)            return `${min}min atrás`;
  const hours = Math.floor(min / 60);
  if (hours < 24)          return `${hours}h atrás`;
  const days = Math.floor(hours / 24);
  return `${days}d atrás`;
}

export default function Radar() {
  const { user, profile } = useAuth();
  const router = useRouter();
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [boostModalVisible, setBoostModalVisible] = useState(false);
  const [locationName, setLocationName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [myCheckin, setMyCheckin] = useState<Checkin | null>(null);
  const [coins, setCoins] = useState(0);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [isHotZone, setIsHotZone] = useState(false);
  const [radarPrices, setRadarPrices] = useState({ reveal: 50, boost4h: 30, boost6h: 50 });

  async function fetchCoins() {
    if (!user) return;
    const { data } = await supabase
      .from("wallet")
      .select("vamfo_coins_balance")
      .eq("user_id", user.id)
      .single();
    setCoins(data?.vamfo_coins_balance ?? 0);
  }

  async function fetchCheckins() {
    if (!user) { setLoading(false); return; }
    setLoading(true);

    // ── 1. Consome RPC get_crossed_paths (Radar de Cruzamento) ──
    // Detecta usuarios que cruzaram fisicamente com o logado
    // num raio de 250m nas ultimas 24h, via location_logs.
    const { data: crossings, error: crossErr } = await supabase.rpc(
      "get_crossed_paths",
      { p_radius_m: 250, p_hours: 24, p_limit: 50 }
    );

    if (crossErr) {
      console.error("get_crossed_paths error:", crossErr);
      setCheckins([]);
      setLoading(false);
      return;
    }

    const crossedList: any[] = crossings ?? [];
    const userIds = crossedList.map((c: any) => c.id).filter(Boolean);

    // ── 2. Busca fotos dos usuarios cruzados ──
    let photoMap: Record<string, string> = {};
    if (userIds.length > 0) {
      const { data: photosData } = await supabase
        .from("profile_photos")
        .select("user_id, photo_path")
        .in("user_id", userIds)
        .eq("position", 1);

      photosData?.forEach((p: any) => {
        const { data: urlData } = supabase.storage
          .from("profile-photos")
          .getPublicUrl(p.photo_path);
        photoMap[p.user_id] = urlData.publicUrl;
      });
    }

    // ── 3. Busca likes ja enviados (para mostrar "Curtido") ──
    const { data: myLikes } = await supabase
      .from("radar_likes")
      .select("liked_id")
      .eq("liker_id", user!.id);

    setLikedIds(new Set(myLikes?.map((l: any) => l.liked_id) ?? []));

    // ── 4. Mapeia para a estrutura Checkin (mantem layout intacto) ──
    // location_name vira contexto: "Cruzou perto · Xm · Yh atras"
    // expires_at = crossed_at + 24h: o cruzamento "vive" 24h no radar,
    // entao o filtro de interval e o timeRemaining funcionam naturalmente.
    const parsed: Checkin[] = crossedList.map((c: any) => ({
      id: `cross-${c.id}-${c.crossed_at}`, // chave estavel para FlatList
      user_id: c.id,
      location_name: `${c.distance_m}m de você · ${timeAgo(c.crossed_at)}`,
      expires_at: new Date(
        new Date(c.crossed_at).getTime() + 24 * 60 * 60 * 1000
      ).toISOString(),
      user: {
        id: c.id,
        name: c.name,
        is_verified: !!c.is_verified,
        aura_score: Number(c.aura_score ?? 0),
        is_top_rated: !!c.is_top_rated,
        city: c.city,
        job_title: c.job_title,
      },
      main_photo_url: photoMap[c.id] ?? null,
    }));

    setCheckins(parsed);

    // ── 5. Busca check-in manual ativo do proprio usuario (se houver) ──
    // Mantido para o botao "Sair do Radar" / Boost continuar funcionando.
    const { data: myCheckinRow } = await supabase
      .from("live_checkins")
      .select("id, user_id, location_name, expires_at")
      .eq("user_id", user.id)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (myCheckinRow) {
      setMyCheckin({
        id: myCheckinRow.id,
        user_id: myCheckinRow.user_id,
        location_name: myCheckinRow.location_name,
        expires_at: myCheckinRow.expires_at,
        user: {
          id: user.id,
          name: profile?.name ?? "Você",
          is_verified: true,
          aura_score: 0,
          is_top_rated: false,
          city: null,
          job_title: null,
        },
        main_photo_url: null,
      });
    } else {
      setMyCheckin(null);
    }

    setLoading(false);
  }

  async function requestLocationAndCheckHotZone() {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") return;
    try {
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const { data } = await supabase.rpc("get_current_radar_price", {
        p_lat: loc.coords.latitude,
        p_lng: loc.coords.longitude,
        p_action_type: "radar_boost_4h",
      });
      if (data?.success) {
        setIsHotZone(data.is_hot_zone === true);
        const m: number = data.multiplier ?? 1;
        setRadarPrices({
          reveal: Math.ceil(50 * m),
          boost4h: Math.ceil(30 * m),
          boost6h: Math.ceil(50 * m),
        });
      }
    } catch {
      // silently ignore GPS errors
    }
  }

  useFocusEffect(
    useCallback(() => {
      fetchCheckins();
      fetchCoins();
      requestLocationAndCheckHotZone();
    }, [])
  );

  useEffect(() => {
    const interval = setInterval(() => {
      setCheckins((prev) =>
        prev.filter((c) => new Date(c.expires_at).getTime() > Date.now())
      );
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  async function handleCheckin() {
    if (!locationName.trim()) {
      Alert.alert("Atenção", "Informe o nome do local.");
      return;
    }
    if (!profile?.is_verified) {
      Alert.alert("Perfil não verificado", "Verifique seu perfil antes de usar o radar.");
      return;
    }

    setSubmitting(true);
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permissão necessária", "Precisamos da sua localização para o check-in.");
      setSubmitting(false);
      return;
    }

    const location = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });

    const { error } = await supabase.from("live_checkins").insert({
      user_id: user!.id,
      location_name: locationName.trim(),
      lat: location.coords.latitude,
      lng: location.coords.longitude,
    });

    setSubmitting(false);
    if (error) {
      Alert.alert("Erro", error.message);
    } else {
      setLocationName("");
      setModalVisible(false);
      fetchCheckins();
    }
  }

  async function handleLeaveRadar() {
    if (!myCheckin) return;
    await supabase.from("live_checkins").delete().eq("id", myCheckin.id);
    setMyCheckin(null);
    fetchCheckins();
  }

  async function handleLike(checkin: Checkin) {
    // 1. Registra o like no radar
    const { error } = await supabase.from("radar_likes").insert({
      liker_id: user!.id,
      liked_id: checkin.user_id,
      checkin_id: checkin.id,
    });

    if (error) {
      if (error.code === "23505") {
        Alert.alert("Ops", "Você já curtiu essa pessoa.");
      } else {
        Alert.alert("Erro", error.message);
      }
      return;
    }

    setLikedIds((prev) => new Set(prev).add(checkin.user_id));

    // 2. Registra no sistema de matches (detecta mutualidade)
    const { data: matchData, error: matchErr } = await supabase.rpc("like_user", {
      p_liked_id: checkin.user_id,
      p_blind: false,
    });

    if (matchErr) console.error("radar like_user error:", matchErr);

    if (!matchErr && matchData?.is_match) {
      Alert.alert(
        "Deu VAMFO!",
        `Você e ${checkin.user.name} se curtiram! Vá para Matches para conversar.`,
      );
    } else {
      Alert.alert("Like enviado!", `${checkin.user.name} vai saber que alguém a(o) curtiu.`);
    }
  }

  async function handleReveal(checkin: Checkin) {
    // Primeiro cria o like se ainda não existe
    const likeResult = await supabase.from("radar_likes").insert({
      liker_id: user!.id,
      liked_id: checkin.user_id,
      checkin_id: checkin.id,
    }).select("id").single();

    const likeId = likeResult.data?.id;
    if (!likeId && likeResult.error?.code !== "23505") {
      Alert.alert("Erro", likeResult.error?.message ?? "Erro desconhecido");
      return;
    }

    // Se já tem like, busca o id existente
    let finalLikeId = likeId;
    if (!finalLikeId) {
      const { data } = await supabase
        .from("radar_likes")
        .select("id")
        .eq("liker_id", user!.id)
        .eq("liked_id", checkin.user_id)
        .single();
      finalLikeId = data?.id;
    }

    const { data, error } = await supabase.rpc("reveal_radar_profile", {
      p_liked_user_id: checkin.user_id,
      p_like_id: finalLikeId,
    });

    if (error) {
      Alert.alert("Erro", error.message);
      return;
    }

    if (!data.success) {
      if (data.error === "insufficient_coins") {
        Alert.alert(
          "Coins insuficientes",
          `Você tem ${data.balance} coins. Precisa de 50 para revelar.`,
          [{ text: "Ok" }]
        );
      }
      return;
    }

    setLikedIds((prev) => new Set(prev).add(checkin.user_id));
    fetchCoins();

    // Registra no sistema de matches (detecta mutualidade)
    const { data: matchData } = await supabase.rpc("like_user", {
      p_liked_id: checkin.user_id,
      p_blind: false,
    });

    if (matchData?.is_match) {
      Alert.alert(
        "Deu VAMFO!",
        `Você e ${data.profile.name} se curtiram! Vá para Matches para conversar.`,
      );
    } else {
      Alert.alert(
        "Perfil revelado!",
        `${data.profile.name}${data.profile.city ? `, ${data.profile.city}` : ""}${data.profile.job_title ? ` - ${data.profile.job_title}` : ""}`,
      );
    }
  }

  async function handleBoost(hours: number) {
    if (!myCheckin) return;
    const { data, error } = await supabase.rpc("boost_radar_checkin", {
      p_checkin_id: myCheckin.id,
      p_hours: hours,
    });

    if (error) {
      Alert.alert("Erro", error.message);
      return;
    }

    if (!data.success) {
      if (data.error === "insufficient_coins") {
        Alert.alert("Coins insuficientes", `Você tem ${data.balance} coins.`);
      }
      return;
    }

    setBoostModalVisible(false);
    fetchCoins();
    fetchCheckins();
    Alert.alert("Boost ativado!", `Você ficará no radar por ${hours} horas.`);
  }

  // ---- CARD DO USUÁRIO ----
  function renderCheckin({ item }: { item: Checkin }) {
    const isMe = item.user_id === user?.id;
    const alreadyLiked = likedIds.has(item.user_id);

    // Premium (is_top_rated) vê tudo, free vê blur
    const canSeePhoto = isMe || profile?.is_top_rated;
    const showBlur = !canSeePhoto && item.main_photo_url;

    return (
      <View style={styles.card}>
        {/* Foto */}
        <TouchableOpacity
          style={styles.photoContainer}
          onPress={() => !isMe && router.push(`/user/${item.user_id}`)}
          activeOpacity={isMe ? 1 : 0.85}
          disabled={isMe}
        >
          {item.main_photo_url ? (
            <View>
              <Image
                source={{ uri: item.main_photo_url }}
                style={styles.cardPhoto}
                blurRadius={showBlur ? 25 : 0}
              />
              {showBlur && (
                <View style={styles.lockOverlay}>
                  <Text style={styles.lockIcon}>🔒</Text>
                  <TouchableOpacity
                    style={styles.revealButton}
                    onPress={() => handleReveal(item)}
                  >
                    <Text style={styles.revealText}>Revelar - {radarPrices.reveal} coins{isHotZone ? " 🔥" : ""}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ) : (
            <View style={[styles.cardPhoto, styles.noPhoto]}>
              <Text style={styles.noPhotoText}>Sem foto</Text>
            </View>
          )}
        </TouchableOpacity>

        {/* Info */}
        <View style={styles.cardInfo}>
          <TouchableOpacity
            style={styles.cardHeader}
            onPress={() => !isMe && router.push(`/user/${item.user_id}`)}
            disabled={isMe}
            activeOpacity={isMe ? 1 : 0.7}
          >
            <Text style={styles.cardName}>
              {isMe ? `${item.user.name} (Você)` : item.user.name}
            </Text>
            {item.user.aura_score > 0 && (
              <View style={styles.auraBadge}>
                <Text style={styles.auraText}>
                  {Number(item.user.aura_score).toFixed(1)}
                </Text>
              </View>
            )}
          </TouchableOpacity>

          {item.user.job_title && (
            <Text style={styles.cardDetail}>{item.user.job_title}</Text>
          )}
          <Text style={styles.cardLocation}>{item.location_name}</Text>
          <Text style={styles.cardTime}>{timeRemaining(item.expires_at)}</Text>

          {/* Botão de like */}
          {!isMe && (
            <TouchableOpacity
              style={[
                styles.likeButton,
                alreadyLiked && styles.likeButtonDone,
              ]}
              onPress={() => !alreadyLiked && handleLike(item)}
              disabled={alreadyLiked}
            >
              <Text style={[styles.likeText, alreadyLiked && styles.likeTextDone]}>
                {alreadyLiked ? "Curtido" : "Curtir"}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerInner}>
          <View style={styles.headerRow}>
            <View>
              <Text style={styles.title}>Radar</Text>
              <Text style={styles.subtitle}>
                {checkins.length} {checkins.length === 1 ? "pessoa" : "pessoas"} por perto
              </Text>
            </View>
            <View style={styles.coinBadge}>
              <Text style={styles.coinText}>{coins} coins</Text>
            </View>
          </View>
          {isHotZone && (
            <View style={styles.hotZoneBadge}>
              <Text style={styles.hotZoneText}>🔥 Zona de Calor · preços 2×</Text>
            </View>
          )}
        </View>
      </View>

      {/* Lista */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : checkins.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.emptyText}>Ninguém no radar por enquanto.</Text>
          <Text style={styles.emptyHint}>Seja o primeiro a fazer check-in!</Text>
        </View>
      ) : (
        <FlatList
          data={checkins}
          keyExtractor={(item) => item.id}
          renderItem={renderCheckin}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
        />
      )}

      {/* Bottom bar */}
      <View style={styles.bottomBar}>
        <View style={styles.bottomInner}>
          {myCheckin ? (
            <View style={styles.bottomButtons}>
              <TouchableOpacity
                style={styles.boostButton}
                onPress={() => setBoostModalVisible(true)}
              >
                <Text style={styles.boostText}>Boost</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.leaveButton} onPress={handleLeaveRadar}>
                <Text style={styles.leaveText}>Sair do Radar</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.checkinButton}
              onPress={() => setModalVisible(true)}
            >
              <Text style={styles.checkinButtonText}>Fazer Check-in</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Modal de check-in */}
      <Modal visible={modalVisible} transparent animationType="slide" onRequestClose={() => setModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Onde você está?</Text>
            <Text style={styles.modalHint}>Seu check-in dura 2 horas (free). Use Boost pra estender.</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Ex: Shopping Center Norte"
              placeholderTextColor={COLORS.textSecondary}
              maxLength={120}
              value={locationName}
              onChangeText={setLocationName}
              autoFocus
            />
            <TouchableOpacity
              style={[styles.checkinButton, submitting && styles.buttonDisabled]}
              onPress={handleCheckin}
              disabled={submitting}
            >
              <Text style={styles.checkinButtonText}>
                {submitting ? "Localizando..." : "Confirmar Check-in"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setModalVisible(false)}>
              <Text style={styles.modalCancelText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Modal de boost */}
      <Modal visible={boostModalVisible} transparent animationType="slide" onRequestClose={() => setBoostModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Estender tempo no Radar</Text>
            <Text style={styles.modalHint}>Você tem {coins} coins.</Text>

            <TouchableOpacity style={styles.boostOption} onPress={() => handleBoost(4)}>
              <Text style={styles.boostOptionTitle}>4 horas</Text>
              <Text style={styles.boostOptionPrice}>{radarPrices.boost4h} coins{isHotZone ? " 🔥" : ""}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.boostOption} onPress={() => handleBoost(6)}>
              <Text style={styles.boostOptionTitle}>6 horas</Text>
              <Text style={styles.boostOptionPrice}>{radarPrices.boost6h} coins{isHotZone ? " 🔥" : ""}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.modalCancel} onPress={() => setBoostModalVisible(false)}>
              <Text style={styles.modalCancelText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  header: {
    backgroundColor: COLORS.primary,
    paddingTop: 12,
    paddingBottom: 20,
    alignItems: "center",
  },
  headerInner: { width: "100%", maxWidth: 480, paddingHorizontal: 24 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { fontSize: 28, fontWeight: "bold", color: "#FFF" },
  subtitle: { fontSize: 14, color: "rgba(255,255,255,0.8)", marginTop: 4 },
  coinBadge: {
    backgroundColor: "rgba(255,255,255,0.2)",
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  coinText: { color: "#FFF", fontWeight: "600", fontSize: 13 },
  hotZoneBadge: {
    backgroundColor: "rgba(255,255,255,0.25)",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 5,
    marginTop: 10,
    alignSelf: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.4)",
  },
  hotZoneText: { color: "#FFF", fontWeight: "800", fontSize: 13 },
  // Lista
  list: {
    paddingVertical: 16,
    paddingHorizontal: 24,
    alignSelf: "center",
    width: "100%",
    maxWidth: 480,
  },
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
  emptyText: { fontSize: 16, color: COLORS.text, fontWeight: "600" },
  emptyHint: { fontSize: 14, color: COLORS.textSecondary, marginTop: 4 },
  // Card
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  photoContainer: { width: "100%" },
  cardPhoto: {
    width: "100%",
    aspectRatio: 4 / 5,
    backgroundColor: COLORS.border,
  },
  noPhoto: { justifyContent: "center", alignItems: "center" },
  noPhotoText: { color: COLORS.textSecondary, fontSize: 14 },
  lockOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.1)",
  },
  lockIcon: { fontSize: 40, marginBottom: 8 },
  revealButton: {
    backgroundColor: COLORS.primary,
    borderRadius: 20,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  revealText: { color: "#FFF", fontWeight: "bold", fontSize: 14 },
  cardInfo: { padding: 16 },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardName: { fontSize: 18, fontWeight: "bold", color: COLORS.text },
  auraBadge: {
    backgroundColor: COLORS.primaryLight,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  auraText: { fontSize: 12, fontWeight: "bold", color: COLORS.primary },
  cardDetail: { fontSize: 13, color: COLORS.textSecondary, marginTop: 4 },
  cardLocation: { fontSize: 14, color: COLORS.text, marginTop: 6 },
  cardTime: { fontSize: 12, color: COLORS.primary, marginTop: 2, fontWeight: "500" },
  likeButton: {
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    padding: 12,
    alignItems: "center",
    marginTop: 12,
  },
  likeButtonDone: { backgroundColor: COLORS.border },
  likeText: { color: "#FFF", fontWeight: "600", fontSize: 15 },
  likeTextDone: { color: COLORS.textSecondary },
  // Bottom bar
  bottomBar: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    padding: 16,
    alignItems: "center",
  },
  bottomInner: { width: "100%", maxWidth: 480 },
  bottomButtons: { flexDirection: "row", gap: 12 },
  checkinButton: {
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
    flex: 1,
  },
  checkinButtonText: { color: "#FFF", fontSize: 16, fontWeight: "600" },
  boostButton: {
    backgroundColor: "#FFF3CD",
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
    flex: 1,
  },
  boostText: { color: "#856404", fontSize: 16, fontWeight: "600" },
  leaveButton: {
    borderWidth: 1,
    borderColor: COLORS.error,
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
    flex: 1,
  },
  leaveText: { color: COLORS.error, fontSize: 16, fontWeight: "500" },
  buttonDisabled: { opacity: 0.6 },
  // Modals
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
    alignItems: "center",
  },
  modalContent: {
    backgroundColor: COLORS.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    width: "100%",
    maxWidth: 480,
  },
  modalTitle: { fontSize: 20, fontWeight: "bold", color: COLORS.text },
  modalHint: { fontSize: 14, color: COLORS.textSecondary, marginTop: 8, marginBottom: 20 },
  modalInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 16,
    fontSize: 16,
    color: COLORS.text,
    backgroundColor: COLORS.surface,
    marginBottom: 16,
  },
  modalCancel: { padding: 12, alignItems: "center", marginTop: 4 },
  modalCancelText: { color: COLORS.textSecondary, fontSize: 14 },
  boostOption: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  boostOptionTitle: { fontSize: 16, fontWeight: "600", color: COLORS.text },
  boostOptionPrice: { fontSize: 14, fontWeight: "bold", color: COLORS.primary },
});
