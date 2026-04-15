/**
 * VAMFO — A Pista (Discovery Screen)
 * app/(tabs)/index.tsx
 *
 * The dopamine machine. Cards 9:16, VIP story rings, neon Pique,
 * match modal, haptics, blind mode glass effect.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Image,
  ActivityIndicator,
  Modal,
  ScrollView,
  FlatList,
  Animated,
  Easing,
  Platform,
  Alert,
  TextInput,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import * as Location from "expo-location";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";
import PiqueSurge from "../../components/PiqueSurge";
import SwipeCard, { CARD_W, CARD_H } from "../../components/SwipeCard";
import AiTeaserCard, { type AiTeaserData } from "../../components/AiTeaserCard";
import { type SilhouetteGender } from "../../components/SilhouetteAvatar";
import PressableScale from "../../components/PressableScale";

// ─── Haptics (graceful degradation) ────────────────────────
let Haptics: { impactAsync: (s: any) => Promise<void> } | null = null;
try { Haptics = require("expo-haptics"); } catch (_) {}
const impact = (style: "light" | "medium" | "heavy" = "light") => {
  Haptics?.impactAsync(style as any).catch(() => {});
};

// CARD_W e CARD_H são importados de SwipeCard.tsx (4:5 ratio)

// ─── Types ───────────────────────────────────────────────────
type DiscoveryProfile = {
  id: string;
  name: string;
  bio: string | null;
  birthday: string | null;
  city: string | null;
  neighborhood: string | null;
  job_title: string | null;
  height_cm: number | null;
  education: string | null;
  looking_for: string | null;
  aura_score: number;
  is_top_rated: boolean;
  is_verified?: boolean;
  is_recently_active?: boolean;
  interests: string[];
  prompt1_question: string | null;
  prompt1_answer: string | null;
  prompt2_question: string | null;
  prompt2_answer: string | null;
  photo_url: string | null;
  availability_status: string | null;
  distance_km: number | null;
  is_blind_mode?: boolean;
  is_ai_teaser?: false;  // discriminante (sempre false/undefined em perfis humanos)
};

// Item de convite pra ResenhIA — injetado no feed da Pista
// a cada TEASER_EVERY perfis. Ephemeral: nunca vai pro banco.
type FeedTeaser = {
  id: string;          // "ai_teaser_<slug>_<timestamp>" — único por injecao
  is_ai_teaser: true;
  teaser: AiTeaserData;
};

type FeedItem = DiscoveryProfile | FeedTeaser;

// Injeta 1 teaser a cada N perfis humanos. Conversado com Rafa:
// 10 é o ponto de equilibrio "vende sem perturbar".
const TEASER_EVERY = 10;

type VipProfile = {
  id: string;
  name: string;
  aura_score: number;
  city: string | null;
  photo_url: string | null;
  is_top_rated: boolean;
};

// ─── Helpers ─────────────────────────────────────────────────
function calcAge(birthday: string | null): number | null {
  if (!birthday) return null;
  const birth = new Date(birthday);
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--;
  return age;
}

function distanceLabel(km: number): string {
  if (km < 1) return `< 1 km`;
  if (km <= 2) return `${km} km · ~${Math.round(km * 12)} min a pé`;
  if (km <= 15) return `${km} km · ~${Math.round(km * 2)} min de carro`;
  return `${km} km · ~${Math.round(km * 1.5)} min de carro`;
}

const EDUCATION_LABELS: Record<string, string> = {
  ensino_medio: "Ensino Médio",
  superior_incompleto: "Superior Incompleto",
  superior: "Superior",
  pos_graduacao: "Pós-Graduação",
  mestrado: "Mestrado",
  doutorado: "Doutorado",
};

const LOOKING_FOR_LABELS: Record<string, string> = {
  serious: "Algo sério",
  casual: "Casual",
  friendship: "Amizade",
  not_sure: "Ainda não sei",
};

const AVAILABILITY_CONFIG: Record<string, { label: string; color: string }> = {
  bora_hoje:      { label: "🟢 Bora Hoje",    color: "#22C55E" },
  so_no_fds:      { label: "🟡 Só no FDS",    color: "#EAB308" },
  tomar_um_drink: { label: "🔵 Um Drink",     color: "#3B82F6" },
};

const DISTANCE_OPTIONS: { label: string; km: number | null }[] = [
  { label: "A pé",     km: 3    },
  { label: "15 min",   km: 15   },
  { label: "30 min",   km: 30   },
  { label: "1h",       km: 60   },
  { label: "Qualquer", km: null },
];

const AVAILABILITY_FILTER_OPTIONS: { label: string; value: string | null }[] = [
  { label: "Todos",      value: null            },
  { label: "🟢 Hoje",   value: "bora_hoje"      },
  { label: "🟡 No FDS", value: "so_no_fds"      },
  { label: "🔵 Drink",  value: "tomar_um_drink" },
];

const STATUS_OPTIONS = [
  { value: "bora_hoje",      label: "🟢 Bora Hoje",     desc: "Pronto para fechar O Trato hoje!" },
  { value: "so_no_fds",      label: "🟡 Só no FDS",     desc: "Guardando energia para sexta ou sábado." },
  { value: "tomar_um_drink", label: "🔵 Tomar um Drink", desc: "Quer sair primeiro, sem pressa." },
];

// ─────────────────────────────────────────────────────────────
//  VIP AVATAR RING — pulsing gold border
// ─────────────────────────────────────────────────────────────
function VipRing({ item, onPress }: { item: VipProfile; onPress: () => void }) {
  const pulse = useRef(new Animated.Value(0.8)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.8, duration: 1000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, []);

  return (
    <TouchableOpacity style={styles.vipCard} onPress={onPress} activeOpacity={0.85}>
      <View style={styles.vipRingOuter}>
        <Animated.View style={[styles.vipRingInner, { transform: [{ scale: pulse }] }]} />
        <View style={styles.vipAvatarWrapper}>
          {item.photo_url ? (
            <Image source={{ uri: item.photo_url }} style={styles.vipAvatar} />
          ) : (
            <View style={[styles.vipAvatar, styles.vipAvatarEmpty]}>
              <Text style={styles.vipAvatarLetter}>{item.name.charAt(0)}</Text>
            </View>
          )}
          {item.is_top_rated && (
            <View style={styles.vipStarBadge}>
              <Text style={styles.vipStarText}>★</Text>
            </View>
          )}
        </View>
      </View>
      <Text style={styles.vipName} numberOfLines={1}>{item.name.split(" ")[0]}</Text>
      <Text style={styles.vipAuraLabel}>✨ {Number(item.aura_score).toFixed(1)}</Text>
    </TouchableOpacity>
  );
}

// ─────────────────────────────────────────────────────────────
//  RADAR PULSE — empty state animation
// ─────────────────────────────────────────────────────────────
function RadarPulse({ color }: { color: string }) {
  const ring1 = useRef(new Animated.Value(0)).current;
  const ring2 = useRef(new Animated.Value(0)).current;
  const ring3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const makeLoop = (val: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(val, { toValue: 0, duration: 0, useNativeDriver: true }),
          Animated.delay(delay),
          Animated.timing(val, {
            toValue: 1,
            duration: 2200,
            easing: Easing.out(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      );
    const a1 = makeLoop(ring1, 0);
    const a2 = makeLoop(ring2, 730);
    const a3 = makeLoop(ring3, 1460);
    a1.start(); a2.start(); a3.start();
    return () => { a1.stop(); a2.stop(); a3.stop(); };
  }, []);

  const rings = [ring1, ring2, ring3];
  return (
    <View style={radarStyles.wrap}>
      {rings.map((r, i) => {
        const scale   = r.interpolate({ inputRange: [0, 1], outputRange: [0.15, 1.5] });
        const opacity = r.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0.75, 0.3, 0] });
        return (
          <Animated.View
            key={i}
            style={{
              position: "absolute",
              top: 0, left: 0, right: 0, bottom: 0,
              borderRadius: 80,
              borderWidth: 1.5,
              borderColor: color,
              opacity,
              transform: [{ scale }],
            }}
          />
        );
      })}
      <View style={[radarStyles.core, { borderColor: color, backgroundColor: color + "18" }]}>
        <Text style={[radarStyles.coreIcon, { color }]}>◉</Text>
      </View>
    </View>
  );
}

const radarStyles = StyleSheet.create({
  wrap: {
    width: 140,
    height: 140,
    justifyContent: "center",
    alignItems: "center",
  },
  core: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    justifyContent: "center",
    alignItems: "center",
  },
  coreIcon: { fontSize: 20 },
});

// SwipeCard importado de components/SwipeCard.tsx

// ─────────────────────────────────────────────────────────────
//  MAIN COMPONENT
// ─────────────────────────────────────────────────────────────
export default function APista() {
  const { user, profile } = useAuth();
  const router   = useRouter();

  const [profiles, setProfiles]         = useState<FeedItem[]>([]);
  // currentIndex sempre 0 — advance() faz splice do topo (Optimistic UI)
  const [loading, setLoading]           = useState(true);

  // ── ResenhIA teaser (Fase 6) ────────────────────────────────
  // Lista de personas IA disponiveis (com info de unlock) pro sorteio
  // do teaser. Carregada 1x no mount e reusada. Se user troca de
  // plano, proxima sessao pega update via useFocusEffect.
  const [aiTeaserPool, setAiTeaserPool] = useState<AiTeaserData[]>([]);
  const [teaserSilhouette, setTeaserSilhouette] = useState<SilhouetteGender>(null);
  // Dismissed na sessao atual (ephemeral — nao persiste).
  // Evita que o user veja o mesmo convite 3x seguidas ao skipar.
  const dismissedTeasers = useRef<Set<string>>(new Set());
  const [matchModal, setMatchModal]     = useState<{ name: string; photoUrl: string | null; matchId: string } | null>(null);
  const [myPhotoUrl, setMyPhotoUrl]     = useState<string | null>(null);

  // VIP
  const [vipProfiles, setVipProfiles]   = useState<VipProfile[]>([]);

  // Location
  const [location, setLocation]         = useState<{ lat: number; lng: number } | null>(null);

  // Filters
  const [maxKm, setMaxKm]               = useState<number | null>(null);
  const [availFilter, setAvailFilter]   = useState<string | null>(null);
  const [showFilters, setShowFilters]   = useState(false);

  // My status
  const [myStatus, setMyStatus]         = useState<string | null>(null);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [settingStatus, setSettingStatus]     = useState(false);

  // ── Premium Powers (Fase 4) ─────────────────────────────────
  // Rewind: stack local dos ultimos 5 swipes para "voltar atras".
  // Cada item guarda o perfil + o tipo (like/blind/pass) para sabermos
  // o que desfazer caso o usuario peca undo. O servidor (undo_last_swipe)
  // escolhe o registro mais recente, mas mantemos o snapshot do card
  // pra re-injetar no topo da lista sem precisar refetch.
  type SwipeHistoryEntry = { profile: DiscoveryProfile; action: "like" | "blind" | "pass" };
  const [swipeHistory, setSwipeHistory] = useState<SwipeHistoryEntry[]>([]);
  const REWIND_LIMIT = 5;

  // Boost: estado local + animacao de pulso quando ativo
  const [boostExpiresAt, setBoostExpiresAt] = useState<string | null>(null);
  const [boostMinutesLeft, setBoostMinutesLeft] = useState<number>(0);
  const boostPulse = useRef(new Animated.Value(1)).current;

  // Passport: cidade ativa (label que vem do servidor)
  const [passportLabel, setPassportLabel]       = useState<string | null>(null);
  const [showPassportModal, setShowPassportModal] = useState(false);
  const [passportSearch, setPassportSearch]     = useState("");
  const [submittingPassport, setSubmittingPassport] = useState(false);

  // Match modal animation
  const matchScale = useRef(new Animated.Value(0.7)).current;
  const matchOp    = useRef(new Animated.Value(0)).current;

  // ── Effects ────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    let mounted = true;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted" || !mounted) return;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (!mounted) return;
      const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      setLocation(coords);
      await supabase.from("users").update({ default_lat: coords.lat, default_lng: coords.lng }).eq("id", user.id);
    })();
    return () => { mounted = false; };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    supabase.from("users").select("availability_status").eq("id", user.id).single()
      .then(({ data }) => setMyStatus(data?.availability_status ?? null));
  }, [user]);

  // Load own photo for the match modal
  useEffect(() => {
    if (!user) return;
    supabase.from("profile_photos").select("photo_path")
      .eq("user_id", user.id).eq("position", 1).maybeSingle()
      .then(({ data }) => {
        if (data?.photo_path) {
          const { data: u } = supabase.storage.from("profile-photos").getPublicUrl(data.photo_path);
          setMyPhotoUrl(u.publicUrl);
        }
      });
  }, [user]);

  // ── AI teaser pool: carrega personas + preference pra silhueta ──
  useEffect(() => {
    if (!user) return;
    Promise.all([
      supabase.rpc("get_ai_personas_for_feed"),
      supabase.from("users").select("preference").eq("id", user.id).single(),
    ]).then(([{ data: personasData }, { data: userData }]) => {
      if (Array.isArray(personasData)) {
        const pool: AiTeaserData[] = personasData.map((p: any) => ({
          slug:        p.slug,
          user_id:     p.user_id,
          archetype:   p.archetype,
          is_unlocked: Boolean(p.is_unlocked),
        }));
        setAiTeaserPool(pool);
      }
      const pref = (userData as any)?.preference ?? null;
      setTeaserSilhouette(
        pref === "male" || pref === "female" || pref === "non_binary" ? pref : null,
      );
    });
  }, [user?.id]);

  useEffect(() => {
    if (matchModal) {
      Animated.parallel([
        Animated.spring(matchScale, { toValue: 1, friction: 6, useNativeDriver: true }),
        Animated.timing(matchOp, { toValue: 1, duration: 200, useNativeDriver: true }),
      ]).start();
    } else {
      matchScale.setValue(0.7);
      matchOp.setValue(0);
    }
  }, [matchModal]);

  // ── Boost/Passport: carrega estado atual do servidor ──────────
  // Le boost_expires_at e passport_label da row em users.
  // Refresha quando o usuario volta pra Pista (useFocusEffect).
  async function loadPremiumState() {
    if (!user) return;
    const { data } = await supabase
      .from("users")
      .select("boost_expires_at, passport_label, passport_expires_at")
      .eq("id", user.id)
      .single();
    setBoostExpiresAt(data?.boost_expires_at ?? null);
    const passportActive =
      data?.passport_expires_at && new Date(data.passport_expires_at) > new Date();
    setPassportLabel(passportActive ? data?.passport_label ?? null : null);
  }

  useEffect(() => { loadPremiumState(); }, [user?.id]);

  // ── Boost: tick que atualiza "minutos restantes" + para quando expira
  useEffect(() => {
    if (!boostExpiresAt) {
      setBoostMinutesLeft(0);
      return;
    }
    function tick() {
      const diff = new Date(boostExpiresAt!).getTime() - Date.now();
      if (diff <= 0) {
        setBoostMinutesLeft(0);
        setBoostExpiresAt(null);
      } else {
        setBoostMinutesLeft(Math.ceil(diff / 60000));
      }
    }
    tick();
    const interval = setInterval(tick, 30000);
    return () => clearInterval(interval);
  }, [boostExpiresAt]);

  // ── Boost: pulso visual quando esta ativo (reusa Animated.Value)
  useEffect(() => {
    if (boostMinutesLeft > 0) {
      const anim = Animated.loop(
        Animated.sequence([
          Animated.timing(boostPulse, { toValue: 1.12, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          Animated.timing(boostPulse, { toValue: 1,    duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        ])
      );
      anim.start();
      return () => anim.stop();
    } else {
      boostPulse.stopAnimation();
      boostPulse.setValue(1);
    }
  }, [boostMinutesLeft]);

  // ── AI teaser injection ─────────────────────────────────────
  // Dado uma lista de perfis humanos, injeta 1 teaser a cada
  // TEASER_EVERY (rotacionando entre personas nao-dismissadas na
  // sessao). Se nao ha personas no pool, retorna a lista como esta.
  // Por que aqui: atuar no momento do fetch deixa a lista pronta e
  // evita re-render caro no render path.
  function injectTeasers(humanList: DiscoveryProfile[]): FeedItem[] {
    if (aiTeaserPool.length === 0 || humanList.length === 0) return humanList;

    const available = aiTeaserPool.filter(
      (p) => !dismissedTeasers.current.has(p.slug)
    );
    if (available.length === 0) return humanList;

    const out: FeedItem[] = [];
    let personaIdx = Math.floor(Math.random() * available.length);

    humanList.forEach((prof, i) => {
      out.push(prof);
      // A cada TEASER_EVERY perfis, insere um teaser ANTES do proximo
      if ((i + 1) % TEASER_EVERY === 0) {
        const persona = available[personaIdx % available.length];
        personaIdx += 1;
        out.push({
          id:           `ai_teaser_${persona.slug}_${Date.now()}_${i}`,
          is_ai_teaser: true,
          teaser:       persona,
        });
      }
    });

    return out;
  }

  // ── Fetch ───────────────────────────────────────────────────
  const fetchingRef = useRef(false);

  async function fetchProfiles(replace = false) {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    if (replace) setLoading(true);

    const params: Record<string, any> = { p_limit: 20 };
    if (location) {
      params.p_lat    = location.lat;
      params.p_lng    = location.lng;
      params.p_max_km = maxKm ?? 50;
    }
    if (availFilter) params.p_availability = availFilter;

    const { data, error } = await supabase.rpc("get_discovery_profiles", params);

    if (error || !data) {
      if (replace) setProfiles([]);
      setLoading(false);
      fetchingRef.current = false;
      return;
    }

    const ids = data.map((p: any) => p.id);
    const { data: photos } = await supabase
      .from("profile_photos").select("user_id, photo_path")
      .in("user_id", ids).eq("position", 1);

    const photoMap: Record<string, string> = {};
    photos?.forEach((p: any) => {
      const { data: u } = supabase.storage.from("profile-photos").getPublicUrl(p.photo_path);
      photoMap[p.user_id] = u.publicUrl;
    });

    const newProfiles: DiscoveryProfile[] = data.map((p: any) => ({
      ...p,
      photo_url: photoMap[p.id] ?? null,
    }));

    // Injeta os teasers da ResenhIA no batch recem-fetchado
    const withTeasers = injectTeasers(newProfiles);

    if (replace) {
      setProfiles(withTeasers);
    } else {
      // Append: adiciona ao final sem resetar a fila atual.
      // Deduplica pelo id (funciona pra humanos E teasers — cada teaser
      // tem id unico porque inclui timestamp).
      setProfiles((prev) => {
        const existingIds = new Set(prev.map((p: any) => p.id));
        const fresh = withTeasers.filter((p: any) => !existingIds.has(p.id));
        return [...prev, ...fresh];
      });
    }

    setLoading(false);
    fetchingRef.current = false;
  }

  async function fetchVip() {
    const { data } = await supabase.rpc("get_vip_profiles", { p_limit: 10 });
    if (!data?.length) return;

    const ids = data.map((p: any) => p.id);
    const { data: photos } = await supabase
      .from("profile_photos").select("user_id, photo_path")
      .in("user_id", ids).eq("position", 1);

    const photoMap: Record<string, string> = {};
    photos?.forEach((p: any) => {
      const { data: u } = supabase.storage.from("profile-photos").getPublicUrl(p.photo_path);
      photoMap[p.user_id] = u.publicUrl;
    });

    setVipProfiles(data.map((p: any) => ({ ...p, photo_url: photoMap[p.id] ?? null })));
  }

  useFocusEffect(
    useCallback(() => {
      if (!profile?.is_verified) return;
      fetchProfiles(true);
      fetchVip();
      loadPremiumState();
    }, [location, maxKm, availFilter, profile?.is_verified])
  );

  // ── Actions ─────────────────────────────────────────────────
  // pushHistory: empilha o swipe (FIFO, max REWIND_LIMIT) para o Rewind
  function pushHistory(profile: DiscoveryProfile, action: "like" | "blind" | "pass") {
    setSwipeHistory((prev) => {
      const next = [{ profile, action }, ...prev];
      return next.slice(0, REWIND_LIMIT);
    });
  }

  // Helper: true se o item atual é um teaser de IA (nao registra
  // nada no banco, nao conta pra historico de rewind).
  function isTeaser(item: FeedItem | undefined): item is FeedTeaser {
    return !!item && (item as FeedTeaser).is_ai_teaser === true;
  }

  async function handleLike() {
    const p = profiles[0];
    if (!p || isTeaser(p)) return;
    impact("light");
    pushHistory(p, "like");
    // Optimistic UI: remove card imediatamente, grava em background
    advance();
    const { data, error } = await supabase.rpc("like_user", {
      p_liked_id: p.id,
      p_blind: false,
    });
    if (error) console.error("like_user error:", error);
    if (!error && data?.is_match) setMatchModal({ name: p.name, photoUrl: p.photo_url ?? null, matchId: data.match_id });
  }

  async function handleBlindLike() {
    const p = profiles[0];
    if (!p || isTeaser(p)) return;
    impact("light");
    pushHistory(p, "blind");
    advance();
    const { data, error } = await supabase.rpc("like_user", {
      p_liked_id: p.id,
      p_blind: true,
    });
    if (error) console.error("like_user blind error:", error);
    if (!error && data?.is_match) setMatchModal({ name: p.name, photoUrl: p.photo_url ?? null, matchId: data.match_id });
  }

  async function handlePass() {
    const p = profiles[0];
    if (!p || isTeaser(p)) return;
    impact("light");
    pushHistory(p, "pass");
    advance();
    supabase.from("user_passes").insert({ passer_id: user!.id, passed_id: p.id })
      .then(({ error }) => { if (error) console.error("handlePass error:", error); });
  }

  // ── Teaser actions (ResenhIA) ───────────────────────────────
  // Tap "Conhecer": vai pra tab ResenhIA OU pro paywall se bloqueada.
  // Tap "Agora nao": marca como dismissed na sessao e avanca.
  function handleTeaserOpen(teaser: AiTeaserData) {
    impact("light");
    advance();
    if (teaser.is_unlocked) {
      router.push("/(tabs)/resenhia");
    } else {
      // Gatilho sutil: paywall ja tem copy especifica por persona
      router.push(
        `/paywall?reason=lock&feature=ai_persona_${teaser.slug}` as any
      );
    }
  }

  function handleTeaserSkip(teaser: AiTeaserData) {
    dismissedTeasers.current.add(teaser.slug);
    advance();
  }

  // ── Rewind ───────────────────────────────────────────────────
  // Desfaz o ultimo swipe: chama undo_last_swipe() (que cuida do delete
  // server-side e do debit de coins), pop do stack local e prepend do
  // perfil de volta ao topo da fila para o usuario re-decidir.
  async function handleRewind() {
    if (swipeHistory.length === 0) {
      Alert.alert("Nada para desfazer", "Faça um swipe antes de tentar voltar.");
      return;
    }
    impact("medium");
    const { data, error } = await supabase.rpc("undo_last_swipe");
    if (error) {
      Alert.alert("Erro", error.message);
      return;
    }
    if (!data?.success) {
      if (data?.error === "insufficient_coins") {
        router.push(`/paywall?reason=rewind&required=${data.required ?? 30}` as any);
        return;
      }
      if (data?.error === "match_already_created") {
        Alert.alert(
          "Tarde demais",
          "Esse like já virou um VAMFO! Você não pode desfazer um match — vá para a aba Matches para conversar."
        );
        return;
      }
      if (data?.error === "nothing_to_undo") {
        Alert.alert("Nada para desfazer", "Seu histórico está vazio.");
        return;
      }
      Alert.alert("Erro", data?.error ?? "Erro desconhecido.");
      return;
    }
    // Sucesso: tira do stack local + recoloca o perfil no topo da fila
    setSwipeHistory((prev) => prev.slice(1));
    const restored = swipeHistory[0].profile;
    setProfiles((prev) => {
      // Evita duplicar caso o servidor ja tenha refetchado
      if (prev.some((p) => p.id === restored.id)) return prev;
      return [restored, ...prev];
    });
  }

  // ── Boost ────────────────────────────────────────────────────
  // 30 min de prioridade no topo do feed por 100 coins.
  // Em caso de saldo insuficiente, redireciona para a Loja.
  async function handleBoost() {
    impact("medium");
    const { data, error } = await supabase.rpc("activate_boost", { p_minutes: 30 });
    if (error) {
      Alert.alert("Erro", error.message);
      return;
    }
    if (!data?.success) {
      if (data?.error === "insufficient_coins") {
        router.push(`/paywall?reason=boost&required=${data.required ?? 100}` as any);
        return;
      }
      Alert.alert("Erro", data?.error ?? "Não foi possível ativar o Boost.");
      return;
    }
    // Sucesso: dispara a animacao de pulso (via state que ja temos)
    setBoostExpiresAt(data.expires_at);
    Alert.alert("Boost ativado! ⚡", "Você está no topo do feed pelos próximos 30 minutos.");
  }

  // ── Passaporte ───────────────────────────────────────────────
  // Geocoding via Expo Location (gratis). Se nao achar a cidade, avisa.
  // 50 coins por 24h, debitado pela RPC set_passport.
  async function handleSetPassport() {
    const query = passportSearch.trim();
    if (query.length < 2) {
      Alert.alert("Atenção", "Digite uma cidade.");
      return;
    }
    setSubmittingPassport(true);
    try {
      // Geocoding nativo do expo-location (Apple/Google/Nominatim conforme OS)
      const results = await Location.geocodeAsync(query);
      if (!results.length) {
        Alert.alert("Cidade não encontrada", "Tente outro nome (ex: Rio de Janeiro, São Paulo).");
        setSubmittingPassport(false);
        return;
      }
      const { latitude, longitude } = results[0];
      const { data, error } = await supabase.rpc("set_passport", {
        p_lat:   latitude,
        p_lng:   longitude,
        p_label: query,
        p_hours: 24,
      });
      if (error) {
        Alert.alert("Erro", error.message);
        setSubmittingPassport(false);
        return;
      }
      if (!data?.success) {
        if (data?.error === "insufficient_coins") {
          setShowPassportModal(false);
          router.push(`/paywall?reason=passport&required=${data.required ?? 50}` as any);
          setSubmittingPassport(false);
          return;
        }
        Alert.alert("Erro", data?.error ?? "Não foi possível ativar o Passaporte.");
        setSubmittingPassport(false);
        return;
      }
      setPassportLabel(query);
      setPassportSearch("");
      setShowPassportModal(false);
      // Refetch usando a nova origem
      fetchProfiles(true);
      Alert.alert("Passaporte ativo! ✈️", `Mostrando pessoas em ${query} pelas próximas 24h.`);
    } catch (e: any) {
      Alert.alert("Erro", e?.message ?? "Falha ao buscar a cidade.");
    } finally {
      setSubmittingPassport(false);
    }
  }

  async function handleClearPassport() {
    await supabase.rpc("clear_passport");
    setPassportLabel(null);
    fetchProfiles(true);
  }

  async function handlePiqueSurge() {
    const p = profiles[0];
    if (!p || isTeaser(p)) return;
    // Surge completo → envia pique com custo padrão (50 coins)
    const { data, error } = await supabase.rpc("send_pique", {
      p_target_id: p.id,
      p_cost: 50,
    });
    if (!error && data?.success) {
      impact("heavy");
    }
  }

  async function handleVipLike(vip: VipProfile) {
    impact("light");
    const { error } = await supabase.rpc("like_user", {
      p_liked_id: vip.id,
      p_blind: false,
    });
    if (error) Alert.alert("Erro ao curtir", error.message);
    setVipProfiles((prev) => prev.filter((v) => v.id !== vip.id));
  }

  function advance() {
    setProfiles((prev) => {
      const next = prev.slice(1); // remove o card atual do topo
      if (next.length <= 3) fetchProfiles();
      return next;
    });
  }

  async function handleSetStatus(status: string | null) {
    setSettingStatus(true);
    await supabase.rpc("set_availability", { p_status: status });
    setMyStatus(status);
    setSettingStatus(false);
    setShowStatusModal(false);
  }

  const current = profiles[0];

  // ── Loading ─────────────────────────────────────────────────
  if (loading && profile?.is_verified) {
    return (
      <View style={styles.centerFull}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.loadingText}>Carregando a pista...</Text>
      </View>
    );
  }

  // ── Awaiting Verification ──────────────────────────────────
  if (profile && !profile.is_verified) {
    return (
      <View style={styles.centerFull}>
        <View style={styles.verifyIconCircle}>
          <Text style={styles.verifyIcon}>⏳</Text>
        </View>
        <Text style={styles.verifyTitle}>Verificação em análise</Text>
        <Text style={styles.verifyText}>
          Sua conta está sendo verificada pela equipe VAMFO.{"\n"}
          Você será notificado assim que for aprovado.
        </Text>
        <Text style={styles.verifySubtext}>
          Enquanto isso, complete seu perfil na aba Eu{"\n"}para ter mais visibilidade quando for aprovado.
        </Text>
        <TouchableOpacity
          style={styles.verifyProfileBtn}
          onPress={() => router.push("/(tabs)/profile")}
          activeOpacity={0.85}
        >
          <Text style={styles.verifyProfileBtnText}>Completar perfil</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Render ───────────────────────────────────────────────────
  return (
    <View style={styles.root}>

      {/* ── Header ── */}
      <View style={styles.headerOuter}>
        <View style={styles.header}>
          <View>
            <Text style={styles.headerTitle}>A Pista</Text>
            {myStatus && (
              <Text style={styles.headerStatusSub}>
                {AVAILABILITY_CONFIG[myStatus]?.label}
              </Text>
            )}
          </View>
          <View style={styles.headerActions}>
            {/* ── Boost ⚡ — pulsa quando ativo, abre alerta de ativacao quando off ── */}
            <Animated.View style={{ transform: [{ scale: boostMinutesLeft > 0 ? boostPulse : 1 }] }}>
              <TouchableOpacity
                style={[styles.boostBtn, boostMinutesLeft > 0 && styles.boostBtnActive]}
                onPress={() => {
                  if (boostMinutesLeft > 0) {
                    Alert.alert(
                      "Boost ativo ⚡",
                      `Você está no topo do feed por mais ${boostMinutesLeft} min.`
                    );
                  } else {
                    Alert.alert(
                      "Ativar Boost",
                      "Apareça no topo do feed por 30 min. Custa 100 coins.",
                      [
                        { text: "Cancelar", style: "cancel" },
                        { text: "Ativar",   onPress: handleBoost },
                      ]
                    );
                  }
                }}
              >
                <Text style={[styles.boostBtnIcon, boostMinutesLeft > 0 && styles.boostBtnIconActive]}>⚡</Text>
              </TouchableOpacity>
            </Animated.View>

            <TouchableOpacity
              style={[styles.statusBtn, myStatus && styles.statusBtnActive]}
              onPress={() => setShowStatusModal(true)}
            >
              <Text style={styles.statusBtnText}>
                {myStatus ? AVAILABILITY_CONFIG[myStatus]?.label : "Meu Status"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.filterToggle, showFilters && styles.filterToggleActive]}
              onPress={() => setShowFilters((v) => !v)}
            >
              <Text style={styles.filterToggleText}>⚙</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Collapsible filters */}
        {showFilters && (
          <View style={styles.filtersPanel}>
            <Text style={styles.filterLabel}>Distância</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {DISTANCE_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={String(opt.km)}
                  style={[styles.chip, maxKm === opt.km && styles.chipActive]}
                  onPress={() => setMaxKm(opt.km)}
                >
                  <Text style={[styles.chipText, maxKm === opt.km && styles.chipTextActive]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={[styles.filterLabel, { marginTop: 10 }]}>Disponibilidade</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {AVAILABILITY_FILTER_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={String(opt.value)}
                  style={[styles.chip, availFilter === opt.value && styles.chipActive]}
                  onPress={() => setAvailFilter(opt.value)}
                >
                  <Text style={[styles.chipText, availFilter === opt.value && styles.chipTextActive]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {/* ── Passaporte ✈️ — origem alternativa de busca ── */}
            <Text style={[styles.filterLabel, { marginTop: 12 }]}>Localização</Text>
            <View style={styles.passportRow}>
              <TouchableOpacity
                style={[styles.chip, passportLabel ? styles.chipActive : null]}
                onPress={() => setShowPassportModal(true)}
              >
                <Text style={[styles.chipText, passportLabel ? styles.chipTextActive : null]}>
                  {passportLabel ? `✈️ ${passportLabel}` : "✈️ Passaporte — outra cidade"}
                </Text>
              </TouchableOpacity>
              {passportLabel && (
                <TouchableOpacity onPress={handleClearPassport} style={styles.passportClearBtn}>
                  <Text style={styles.passportClearText}>Limpar</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}
      </View>

      {/* ── VIP Story Rail ── */}
      {vipProfiles.length > 0 && (
        <View style={styles.vipRail}>
          <FlatList
            horizontal
            data={vipProfiles}
            keyExtractor={(item) => item.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.vipList}
            renderItem={({ item }) => (
              <VipRing item={item} onPress={() => handleVipLike(item)} />
            )}
          />
        </View>
      )}

      {/* ── Main Stage ── */}
      {!current ? (
        <View style={styles.centerFull}>
          <RadarPulse color={COLORS.primary} />
          <Text style={styles.emptyTitle}>Limpando a área VIP...</Text>
          <Text style={styles.emptyText}>
            O algoritmo está buscando novos{"\n"}perfis na sua região.
          </Text>
          <TouchableOpacity style={styles.refreshBtn} onPress={() => fetchProfiles(true)}>
            <Text style={styles.refreshText}>Tentar de novo</Text>
          </TouchableOpacity>
        </View>
      ) : isTeaser(current) ? (
        // ── Teaser da ResenhIA: substitui o SwipeCard sem botoes de swipe ──
        // Mantem a mesma area do stage pra nao mexer no layout.
        <View style={styles.stage}>
          {profiles[1] && !isTeaser(profiles[1]) && (
            <View style={styles.cardBehind}>
              {(profiles[1] as DiscoveryProfile).photo_url ? (
                <Image
                  source={{ uri: (profiles[1] as DiscoveryProfile).photo_url! }}
                  style={StyleSheet.absoluteFillObject}
                  resizeMode="cover"
                  blurRadius={2}
                />
              ) : (
                <View style={[StyleSheet.absoluteFillObject, { backgroundColor: COLORS.surfaceHigh }]} />
              )}
            </View>
          )}

          <AiTeaserCard
            key={current.id}
            persona={current.teaser}
            silhouetteGender={teaserSilhouette}
            onOpen={() => handleTeaserOpen(current.teaser)}
            onSkip={() => handleTeaserSkip(current.teaser)}
          />

          {/* Nao mostramos a action row tradicional no teaser —
              o card ja traz os proprios botoes "Agora nao" / "Conhecer" */}
        </View>
      ) : (
        <View style={styles.stage}>
          {/* Card por baixo — peek do próximo perfil (ignora teaser) */}
          {profiles[1] && !isTeaser(profiles[1]) && (
            <View style={styles.cardBehind}>
              {(profiles[1] as DiscoveryProfile).photo_url ? (
                <Image
                  source={{ uri: (profiles[1] as DiscoveryProfile).photo_url! }}
                  style={StyleSheet.absoluteFillObject}
                  resizeMode="cover"
                  blurRadius={2}
                />
              ) : (
                <View style={[StyleSheet.absoluteFillObject, { backgroundColor: COLORS.surfaceHigh }]} />
              )}
            </View>
          )}

          {/* Card atual — swipeable + tappable */}
          <SwipeCard
            key={current.id}
            profile={current as DiscoveryProfile}
            onLike={handleLike}
            onPass={handlePass}
            onTap={() => router.push(`/user/${current.id}`)}
          />

          {/* ── Action Row — botões com física de pressão ── */}
          <View style={styles.actionRow}>

            {/* Rewind ↩ — desfaz o ultimo swipe */}
            <PressableScale
              onPress={handleRewind}
              disabled={swipeHistory.length === 0}
              style={[styles.rewindBtn, swipeHistory.length === 0 && styles.rewindBtnDisabled]}
              scaleTo={0.86}
            >
              <Text style={[styles.rewindBtnIcon, swipeHistory.length === 0 && styles.rewindBtnIconDisabled]}>↩</Text>
            </PressableScale>

            {/* Pass ✕ */}
            <PressableScale
              onPress={handlePass}
              disabled={!current}
              style={styles.passBtn}
              scaleTo={0.86}
            >
              <Text style={styles.passBtnIcon}>✕</Text>
            </PressableScale>

            {/* Às Cegas */}
            <PressableScale
              onPress={handleBlindLike}
              disabled={!current}
              style={styles.blindBtn}
              scaleTo={0.86}
            >
              <Text style={styles.blindBtnIcon}>👁️</Text>
              <Text style={styles.blindBtnLabel}>Cegas</Text>
            </PressableScale>

            {/* Pique ⚡ — press-and-hold surge */}
            <PiqueSurge onComplete={handlePiqueSurge} disabled={!current} />

            {/* Like ♥ */}
            <PressableScale
              onPress={handleLike}
              disabled={!current}
              style={styles.likeBtn}
              scaleTo={0.86}
            >
              <Text style={styles.likeBtnIcon}>♥</Text>
            </PressableScale>

          </View>
        </View>
      )}

      {/* ── DEU VAMFO Modal ── */}
      <Modal visible={!!matchModal} transparent animationType="none">
        <Animated.View style={[styles.matchOverlay, { opacity: matchOp }]}>
          <Animated.View style={[styles.matchContent, { transform: [{ scale: matchScale }] }]}>

            {/* Dual avatars — them on the left, me on the right */}
            <View style={styles.matchAvatars}>
              {/* Their photo */}
              <View style={[styles.matchAvatar, styles.matchAvatarLeft]}>
                {matchModal?.photoUrl ? (
                  <Image source={{ uri: matchModal.photoUrl }} style={styles.matchAvatarImg} />
                ) : (
                  <View style={[styles.matchAvatarImg, styles.matchAvatarEmpty]}>
                    <Text style={styles.matchAvatarLetter}>
                      {matchModal?.name.charAt(0).toUpperCase()}
                    </Text>
                  </View>
                )}
              </View>

              {/* Heart separator */}
              <View style={styles.matchHeartBadge}>
                <Text style={styles.matchHeartIcon}>♥</Text>
              </View>

              {/* My photo */}
              <View style={[styles.matchAvatar, styles.matchAvatarRight]}>
                {myPhotoUrl ? (
                  <Image source={{ uri: myPhotoUrl }} style={styles.matchAvatarImg} />
                ) : (
                  <View style={[styles.matchAvatarImg, styles.matchAvatarEmpty]}>
                    <Text style={styles.matchAvatarLetter}>
                      {user?.email?.charAt(0).toUpperCase() ?? "?"}
                    </Text>
                  </View>
                )}
              </View>
            </View>

            <Text style={styles.matchEyebrow}>É MÚTUO</Text>
            <Text style={styles.matchTitle}>Deu VAMFO!</Text>
            <Text style={styles.matchSub}>
              Você e{" "}<Text style={styles.matchName}>{matchModal?.name}</Text>{" "}se curtiram.{"\n"}
              Quem manda a primeira mensagem?
            </Text>

            <TouchableOpacity
              style={styles.matchChatBtn}
              onPress={() => {
                const id = matchModal?.matchId;
                setMatchModal(null);
                if (id) router.push(`/chat/${id}` as any);
                else router.push("/(tabs)/matches");
              }}
            >
              <Text style={styles.matchChatBtnText}>Mandar mensagem</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.matchSkipBtn} onPress={() => setMatchModal(null)}>
              <Text style={styles.matchSkipText}>Continuar curtindo</Text>
            </TouchableOpacity>
          </Animated.View>
        </Animated.View>
      </Modal>

      {/* ── My Status Modal ── */}
      <Modal visible={showStatusModal} transparent animationType="slide">
        <TouchableOpacity
          style={styles.statusOverlay}
          activeOpacity={1}
          onPress={() => setShowStatusModal(false)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.statusSheet}>
            <View style={styles.sheetHandle} />
            <Text style={styles.statusSheetTitle}>Meu Status</Text>
            <Text style={styles.statusSheetSub}>
              Aparece no seu card por 24 horas.
            </Text>

            {STATUS_OPTIONS.map((opt) => (
              <TouchableOpacity
                key={opt.value}
                style={[styles.statusOption, myStatus === opt.value && styles.statusOptionActive]}
                onPress={() => handleSetStatus(opt.value)}
                disabled={settingStatus}
              >
                <Text style={styles.statusOptionLabel}>{opt.label}</Text>
                <Text style={styles.statusOptionDesc}>{opt.desc}</Text>
              </TouchableOpacity>
            ))}

            {myStatus && (
              <TouchableOpacity
                style={styles.clearBtn}
                onPress={() => handleSetStatus(null)}
                disabled={settingStatus}
              >
                <Text style={styles.clearBtnText}>Limpar status</Text>
              </TouchableOpacity>
            )}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* ── Passaporte Modal ✈️ ─────────────────────────────── */}
      <Modal visible={showPassportModal} transparent animationType="slide">
        <TouchableOpacity
          style={styles.statusOverlay}
          activeOpacity={1}
          onPress={() => setShowPassportModal(false)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.statusSheet}>
            <View style={styles.sheetHandle} />
            <Text style={styles.statusSheetTitle}>Passaporte ✈️</Text>
            <Text style={styles.statusSheetSub}>
              Conheça pessoas em outra cidade por 24 horas. Custa 50 coins.
            </Text>

            <TextInput
              style={styles.passportInput}
              placeholder="Ex: Rio de Janeiro, Lisboa, Buenos Aires"
              placeholderTextColor={COLORS.textDisabled}
              value={passportSearch}
              onChangeText={setPassportSearch}
              autoFocus
              maxLength={80}
            />

            <TouchableOpacity
              style={[styles.passportSubmitBtn, submittingPassport && { opacity: 0.6 }]}
              onPress={handleSetPassport}
              disabled={submittingPassport}
            >
              <Text style={styles.passportSubmitText}>
                {submittingPassport ? "Buscando cidade..." : "Ativar Passaporte (50 coins)"}
              </Text>
            </TouchableOpacity>

            {passportLabel && (
              <TouchableOpacity
                style={styles.clearBtn}
                onPress={() => {
                  handleClearPassport();
                  setShowPassportModal(false);
                }}
              >
                <Text style={styles.clearBtnText}>Limpar passaporte atual</Text>
              </TouchableOpacity>
            )}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

    </View>
  );
}

// ─────────────────────────────────────────────────────────────
//  STYLES
// ─────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  centerFull: {
    flex: 1, justifyContent: "center", alignItems: "center",
    padding: 24, backgroundColor: COLORS.background,
  },
  loadingText: {
    color: COLORS.textSecondary, fontSize: 14, marginTop: 12, letterSpacing: 0.5,
  },

  // ── Header ──────────────────────────────────────────────────
  headerOuter: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
    alignItems: "center",
  },
  header: {
    width: "100%", maxWidth: 480,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12,
  },
  headerTitle: { fontSize: 24, fontWeight: "800", color: COLORS.text, marginBottom: 2 },
  headerStatusSub: { fontSize: 11, color: COLORS.primary, fontWeight: "600" },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  statusBtn: {
    borderWidth: 1, borderColor: COLORS.border,
    borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6,
  },
  statusBtnActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryGlow },
  statusBtnText: { fontSize: 12, color: COLORS.text, fontWeight: "500" },
  filterToggle: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: COLORS.background, borderWidth: 1, borderColor: COLORS.border,
    justifyContent: "center", alignItems: "center",
  },
  filterToggleActive: { borderColor: COLORS.primary },
  blindToggleActive: { borderColor: "#7C3AED", backgroundColor: "#1A1A2E" },
  filterToggleText: { fontSize: 16, color: COLORS.textSecondary },

  // Filters
  filtersPanel: {
    width: "100%", maxWidth: 480, paddingHorizontal: 16, paddingBottom: 14,
  },
  filterLabel: {
    fontSize: 10, fontWeight: "700", color: COLORS.textSecondary,
    textTransform: "uppercase", letterSpacing: 1, marginBottom: 6,
  },
  chip: {
    borderWidth: 1, borderColor: COLORS.border, borderRadius: 18,
    paddingHorizontal: 14, paddingVertical: 6, marginRight: 8,
    backgroundColor: COLORS.surface,
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: 13, color: COLORS.text },
  chipTextActive: { color: "#FFF", fontWeight: "600" },

  // ── VIP Rail ────────────────────────────────────────────────
  vipRail: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
    paddingVertical: 10,
  },
  vipList: { paddingHorizontal: 16, gap: 14 },
  vipCard: { alignItems: "center", width: 64 },
  vipRingOuter: {
    width: 60, height: 60,
    justifyContent: "center", alignItems: "center",
    position: "relative",
  },
  vipRingInner: {
    position: "absolute",
    width: 60, height: 60, borderRadius: 30,
    borderWidth: 2.5,
    borderColor: "#FFD700",
    shadowColor: "#FFD700",
    shadowOffset: { width: 0, height: 0 },
    shadowRadius: 8,
    shadowOpacity: 0.8,
  },
  vipAvatarWrapper: {
    width: 52, height: 52, borderRadius: 26,
    overflow: "hidden",
    backgroundColor: COLORS.surface,
    borderWidth: 2, borderColor: "#FFD70066",
  },
  vipAvatar: { width: "100%", height: "100%" },
  vipAvatarEmpty: {
    justifyContent: "center", alignItems: "center",
    backgroundColor: COLORS.primaryDark,
  },
  vipAvatarLetter: { fontSize: 20, fontWeight: "800", color: "#FFF" },
  vipStarBadge: {
    position: "absolute", bottom: -2, right: -2,
    backgroundColor: "#FFD700", borderRadius: 8,
    width: 16, height: 16,
    justifyContent: "center", alignItems: "center",
  },
  vipStarText: { fontSize: 9, color: "#000", fontWeight: "800" },
  vipName: {
    fontSize: 10, color: COLORS.text, marginTop: 4,
    textAlign: "center", fontWeight: "600",
  },
  vipAuraLabel: {
    fontSize: 9, color: "#FFD700", textAlign: "center",
    fontWeight: "700",
  },

  // ── Stage (card area) ────────────────────────────────────────
  stage: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 12,
    paddingBottom: 8,
  },

  // ── Card por baixo (peek do próximo perfil) ─────────────────
  // Alinhado com o CARD_W/CARD_H importado de SwipeCard.tsx
  cardBehind: {
    position: "absolute",
    width:  CARD_W - 6,
    height: CARD_H - 6,
    borderRadius: SIZES.radius.xl,
    overflow: "hidden",
    backgroundColor: COLORS.surfaceHigh,
    opacity: 0.48,
    transform: [{ scale: 0.96 }],
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 16,
    elevation: 8,
  },

  // ── Action Row — botões com PressableScale ───────────────────
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    paddingHorizontal: 20,
    paddingTop: 18,
    width: "100%",
    maxWidth: 480,
  },

  // Pass ✕ — neon vermelho
  passBtn: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: COLORS.surface,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2.5,
    borderColor: COLORS.error,
    shadowColor: COLORS.error,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.55,
    shadowRadius: 14,
    elevation: 10,
  },
  passBtnIcon: {
    fontSize: 24,
    color: COLORS.error,
    fontWeight: TYPOGRAPHY.weight.extraBold,
  },

  // Às Cegas 👁️ — roxo
  blindBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: "#15152A",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "#7C3AED",
    shadowColor: "#7C3AED",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.6,
    shadowRadius: 12,
    elevation: 8,
  },
  blindBtnIcon: { fontSize: 17 },
  blindBtnLabel: {
    fontSize: 7,
    color: "#A78BFA",
    fontWeight: TYPOGRAPHY.weight.bold,
    marginTop: 1,
  },

  // Like ♥ — hero button, neon primária
  likeBtn: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: COLORS.primary,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: COLORS.primaryLight,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.7,
    shadowRadius: 18,
    elevation: 12,
  },
  likeBtnIcon: {
    fontSize: 26,
    color: "#FFF",
    fontWeight: TYPOGRAPHY.weight.extraBold,
  },

  // ── Match Modal ──────────────────────────────────────────────
  matchOverlay: {
    flex: 1,
    backgroundColor: "rgba(8,4,12,0.97)",
    justifyContent: "center", alignItems: "center",
    paddingHorizontal: 32,
  },
  matchContent: {
    alignItems: "center", width: "100%", maxWidth: 360,
  },
  matchAvatars: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 36,
    gap: 0,
  },
  matchAvatar: {
    width: 108, height: 108, borderRadius: 54,
    borderWidth: 3, borderColor: COLORS.primary,
    overflow: "hidden",
    shadowColor: COLORS.primary, shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7, shadowRadius: 16, elevation: 10,
  },
  matchAvatarLeft:  { marginRight: -16, zIndex: 2 },
  matchAvatarRight: { marginLeft: -16,  zIndex: 1 },
  matchAvatarImg:    { width: "100%", height: "100%" },
  matchAvatarEmpty:  { justifyContent: "center", alignItems: "center", backgroundColor: COLORS.primaryDark },
  matchAvatarLetter: { fontSize: 40, fontWeight: "800", color: "#FFF" },
  matchHeartBadge: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: COLORS.primary,
    justifyContent: "center", alignItems: "center",
    zIndex: 3,
    shadowColor: COLORS.primary, shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1, shadowRadius: 12, elevation: 12,
  },
  matchHeartIcon: { fontSize: 16, color: "#FFF", lineHeight: 19 },
  matchEyebrow: {
    fontSize: 11, fontWeight: "700", color: COLORS.primary,
    letterSpacing: 3.5, marginBottom: 10, textTransform: "uppercase",
  },
  matchTitle: {
    fontSize: 52, fontWeight: "900", color: "#FFF",
    letterSpacing: -1.5, marginBottom: 14,
    textShadowColor: COLORS.primary,
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 28,
  },
  matchSub: {
    fontSize: 16, color: "rgba(255,255,255,0.72)",
    textAlign: "center", lineHeight: 24, marginBottom: 36,
  },
  matchName: { color: "#FFF", fontWeight: "700" },
  matchChatBtn: {
    width: "100%", backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.xl, height: SIZES.component.buttonLg,
    alignItems: "center", justifyContent: "center", marginBottom: 14,
    shadowColor: COLORS.primary, shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.55, shadowRadius: 16, elevation: 10,
  },
  matchChatBtnText: { fontSize: 17, fontWeight: "700", color: "#FFF", letterSpacing: 0.2 },
  matchSkipBtn: { paddingVertical: 12 },
  matchSkipText: { fontSize: 14, color: "rgba(255,255,255,0.38)", fontWeight: "500" },

  // ── Status modal ─────────────────────────────────────────────
  statusOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  statusSheet: {
    backgroundColor: COLORS.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 24, paddingBottom: 40, paddingTop: 12,
    borderTopWidth: 1, borderTopColor: COLORS.border,
  },
  sheetHandle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: COLORS.border, alignSelf: "center", marginBottom: 20,
  },
  statusSheetTitle: { fontSize: 20, fontWeight: "800", color: COLORS.text, marginBottom: 4 },
  statusSheetSub: { fontSize: 13, color: COLORS.textSecondary, marginBottom: 20, lineHeight: 20 },
  statusOption: {
    borderWidth: 1, borderColor: COLORS.border, borderRadius: 16,
    padding: 16, marginBottom: 10, backgroundColor: COLORS.background,
  },
  statusOptionActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryGlow },
  statusOptionLabel: { fontSize: 15, fontWeight: "700", color: COLORS.text },
  statusOptionDesc: { fontSize: 13, color: COLORS.textSecondary, marginTop: 3 },
  clearBtn: { alignItems: "center", marginTop: 8, padding: 12 },
  clearBtnText: { fontSize: 14, color: COLORS.error, fontWeight: "600" },

  // ── Verification Gate ─────────────────────────────────────────
  verifyIconCircle: {
    width: 80, height: 80, borderRadius: 40,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5, borderColor: COLORS.border,
    justifyContent: "center", alignItems: "center",
    marginBottom: 24,
  },
  verifyIcon: { fontSize: 32, lineHeight: 38 },
  verifyTitle: {
    fontSize: 22, fontWeight: "800", color: COLORS.text,
    letterSpacing: -0.3, marginBottom: 12, textAlign: "center",
  },
  verifyText: {
    fontSize: 15, color: COLORS.textSecondary,
    textAlign: "center", lineHeight: 23, marginBottom: 16,
  },
  verifySubtext: {
    fontSize: 13, color: COLORS.textDisabled,
    textAlign: "center", lineHeight: 20, marginBottom: 24,
  },
  verifyProfileBtn: {
    borderWidth: 1, borderColor: COLORS.primary,
    borderRadius: 22, paddingHorizontal: 28, paddingVertical: 12,
    backgroundColor: COLORS.primaryGlow,
  },
  verifyProfileBtnText: {
    fontSize: 15, fontWeight: "700", color: COLORS.primary,
  },

  // ── Empty ────────────────────────────────────────────────────
  emptyTitle: {
    fontSize: 20, fontWeight: "800", color: COLORS.text,
    marginTop: 20, letterSpacing: -0.3,
  },
  emptyText: {
    fontSize: 14, color: COLORS.textSecondary,
    textAlign: "center", marginTop: 8, lineHeight: 21,
  },
  // Ghost button — só contorno, sem fill
  refreshBtn: {
    borderWidth: 1, borderColor: COLORS.border,
    borderRadius: 22, paddingHorizontal: 28,
    paddingVertical: 11, marginTop: 20,
  },
  refreshText: { color: COLORS.textSecondary, fontWeight: "600", fontSize: 14 },

  // ── Premium Powers (Fase 4) ─────────────────────────────────

  // Boost ⚡ no header — discreto quando off, dourado pulsante quando on
  boostBtn: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: COLORS.background,
    borderWidth: 1, borderColor: COLORS.border,
    justifyContent: "center", alignItems: "center",
  },
  boostBtnActive: {
    borderColor: "#FFD700",
    backgroundColor: "rgba(255,215,0,0.12)",
    shadowColor: "#FFD700",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    shadowRadius: 8,
    elevation: 6,
  },
  boostBtnIcon: { fontSize: 16, color: COLORS.textSecondary },
  boostBtnIconActive: { color: "#FFD700" },

  // Passaporte — chip + clear no painel de filtros
  passportRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  passportClearBtn: {
    paddingHorizontal: 10, paddingVertical: 6, marginLeft: 4,
  },
  passportClearText: { fontSize: 12, color: COLORS.error, fontWeight: "600" },

  // Passaporte — input dentro do bottom sheet
  passportInput: {
    borderWidth: 1, borderColor: COLORS.border,
    borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14,
    backgroundColor: COLORS.background,
    color: COLORS.text, fontSize: 15,
    marginBottom: 14,
  },
  passportSubmitBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 12,
    elevation: 8,
  },
  passportSubmitText: {
    color: "#FFF", fontSize: 15, fontWeight: "700", letterSpacing: 0.3,
  },

  // Rewind ↩ no action row — neon dourado, menor que pass/like
  rewindBtn: {
    width: 50, height: 50, borderRadius: 25,
    backgroundColor: COLORS.surface,
    justifyContent: "center", alignItems: "center",
    borderWidth: 2, borderColor: "#FFD700",
    shadowColor: "#FFD700",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 6,
  },
  rewindBtnDisabled: {
    borderColor: COLORS.border,
    shadowOpacity: 0,
    elevation: 0,
  },
  rewindBtnIcon: {
    fontSize: 22,
    color: "#FFD700",
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  rewindBtnIconDisabled: { color: COLORS.textDisabled },
});
