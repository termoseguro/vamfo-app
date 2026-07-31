/**
 * WebDesktopShell
 * ─────────────────────────────────────────────────────────────
 * Layout 3-áreas para web desktop (> 768 px)
 *
 *  ┌──────────────────── TOPBAR (60px) ───────────────────────┐
 *  │  VAMFO   ◈ A Pista  ⌖ Radar  ✦ ResenhIA  ⚡ Jornada  [stats] [avatar] │
 *  ├──────────────────────────────────────┬───────────────────┤
 *  │                                      │                   │
 *  │  CENTRO (flex:1)                     │  SIDEBAR (320px)  │
 *  │  conteúdo das tabs                   │  Matches + Chats  │
 *  │                                      │                   │
 *  └──────────────────────────────────────┴───────────────────┘
 *
 * BUGS CORRIGIDOS nesta versão:
 *  1. Navegação: usa router.navigate() para tabs (não push) + Link para sidebar
 *  2. Topbar: layout normal (não absolute) — sem conflito de z-index
 *  3. Centro: flex:1 sem alignItems/overflow que quebravam o <Tabs>
 *  4. Sidebar: ScrollView em vez de FlatList — sem problema de altura
 *  5. Sidebar estrutura: flex:1 garantido pelo flex pai
 */

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Animated,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { Link, usePathname, useRouter } from "expo-router";
import { useAuth } from "../lib/AuthProvider";
import { useProfileStats } from "../lib/useProfileStats";
import { supabase } from "../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";

// ─── Constantes / Breakpoints ─────────────────────────────────
const TOPBAR_H  = 60;

// Breakpoints alinhados com Tailwind/Material:
//   < 1024 → "tablet" — sem sidebar, topbar compacto
//   1024–1279 → "laptop" — sidebar 260
//   ≥ 1280 → "desktop" — sidebar 320 (clássico)
const BP_LAPTOP   = 1024;
const BP_DESKTOP  = 1280;
const SIDEBAR_W_SMALL = 260;
const SIDEBAR_W_LARGE = 320;

function getSidebarWidth(width: number): number {
  if (width >= BP_DESKTOP) return SIDEBAR_W_LARGE;
  return SIDEBAR_W_SMALL;
}

function shouldShowSidebar(width: number): boolean {
  return width >= BP_LAPTOP;
}

// ─── Tipos ────────────────────────────────────────────────────
type SidebarMatch = {
  match_id:   string;
  user_id:    string;
  name:       string;
  photo_url:  string | null;
  unread:     number;
  matched_at: string;
  blind_mode: boolean;
};

// ─── Navegação (tab paths) ────────────────────────────────────
// Em telas sem sidebar (< 1024px), Matches entra no topbar.
// Em telas com sidebar, fica só na sidebar (evita redundância).
const NAV_ITEMS_BASE = [
  { label: "◈  A Pista",  path: "/"         },
  { label: "⌖  Radar",    path: "/radar"    },
  { label: "✦  ResenhIA", path: "/resenhia" },
  { label: "⚡  Jornada",  path: "/jornada"  },
];

const NAV_ITEM_MATCHES = { label: "◷  Matches", path: "/matches" };

function getNavItems(showSidebar: boolean) {
  return showSidebar ? NAV_ITEMS_BASE : [...NAV_ITEMS_BASE, NAV_ITEM_MATCHES];
}

// ─── Helper: CSS-only (web) ───────────────────────────────────
// Aplica estilos CSS puras apenas no web — evita erro de tipo no StyleSheet.
const webCSS = (css: Record<string, unknown>): any =>
  Platform.OS === "web" ? css : {};

// ─── Helper: tempo relativo ───────────────────────────────────
function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const min  = Math.floor(diff / 60_000);
  if (min < 1)  return "agora";
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  if (h < 24)   return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7)    return `${d}d`;
  return new Date(dateStr).toLocaleDateString("pt-BR", {
    day: "2-digit", month: "short",
  });
}

// ════════════════════════════════════════════════════════════════
//  TOPBAR — navegação global
// ════════════════════════════════════════════════════════════════
function WebTopbar({
  avatarUrl,
  onAvatarPress,
  compact,
  showSidebar,
}: {
  avatarUrl: string | null;
  onAvatarPress: () => void;
  /** Esconde labels textuais dos chips em telas < 1280px */
  compact: boolean;
  /** Se sidebar tá visível — controla se Matches entra no topbar */
  showSidebar: boolean;
}) {
  const pathname   = usePathname();
  const { stats }  = useProfileStats();
  const navItems   = getNavItems(showSidebar);

  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(opacity, {
      toValue: 1, duration: 400, useNativeDriver: true,
    }).start();
  }, []);

  return (
    <Animated.View
      style={[
        styles.topbar,
        { opacity },
        webCSS({
          backdropFilter:       "blur(20px)",
          WebkitBackdropFilter: "blur(20px)",
        }),
      ]}
    >
      {/* ── Logo ───────────────────────────────────────────── */}
      <View style={styles.topbarSection}>
        <Text style={styles.logo}>VAMFO</Text>
      </View>

      {/* ── Links de navegação ─────────────────────────────── */}
      {/* Usa <Link> do expo-router: a forma mais confiável de trocar tabs  */}
      <View style={styles.navRow}>
        {navItems.map((n) => {
          const active =
            pathname === n.path ||
            (n.path === "/" && (pathname === "/" || pathname === ""));
          return (
            <Link key={n.path} href={n.path as any} asChild>
              <TouchableOpacity
                style={StyleSheet.flatten([styles.navLink, active && styles.navLinkActive])}
                activeOpacity={0.72}
                accessibilityRole="link"
                accessibilityLabel={`Ir para ${n.label.replace(/^[^a-zA-ZÀ-ÿ]+/, "").trim()}`}
                accessibilityState={{ selected: active }}
              >
                <Text
                  style={[
                    styles.navLinkText,
                    active && styles.navLinkTextActive,
                  ]}
                >
                  {n.label}
                </Text>
                {active && <View style={styles.navUnderline} />}
              </TouchableOpacity>
            </Link>
          );
        })}
      </View>

      {/* ── Stats gamer UI + avatar ─────────────────────────── */}
      <View style={[styles.topbarSection, styles.topbarRight]}>
        {/* ⭐ Aura */}
        <View
          style={styles.chip}
          accessibilityRole="text"
          accessibilityLabel={`Aura: ${Number(stats.aura).toFixed(1)}`}
        >
          <Text style={styles.chipEmoji}>⭐</Text>
          <Text style={styles.chipVal}>{Number(stats.aura).toFixed(1)}</Text>
          {!compact && <Text style={styles.chipLbl}>aura</Text>}
        </View>

        {/* 🔥 Hype */}
        <View
          style={styles.chip}
          accessibilityRole="text"
          accessibilityLabel={`Hype: ${stats.hype}`}
        >
          <Text style={styles.chipEmoji}>🔥</Text>
          <Text style={styles.chipVal}>
            {stats.hype.toLocaleString("pt-BR")}
          </Text>
          {!compact && <Text style={styles.chipLbl}>hype</Text>}
        </View>

        {/* 🪙 Moedas */}
        <View
          style={[styles.chip, styles.chipGold]}
          accessibilityRole="text"
          accessibilityLabel={`${stats.coins} Vamfo Coins`}
        >
          <Text style={styles.chipEmoji}>🪙</Text>
          <Text style={[styles.chipVal, styles.chipValGold]}>
            {stats.coins.toLocaleString("pt-BR")}
          </Text>
        </View>

        {/* Mini-avatar do usuário */}
        <TouchableOpacity
          onPress={onAvatarPress}
          style={styles.avatarBtn}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Abrir meu perfil"
        >
          {avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={styles.avatarImg} />
          ) : (
            <View style={styles.avatarFallback}>
              <Text style={styles.avatarLetter}>V</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}

// ════════════════════════════════════════════════════════════════
//  SIDEBAR DIREITA — matches e conversas
// ════════════════════════════════════════════════════════════════
function WebSidebar({
  totalUnread,
  width,
}: {
  totalUnread: number;
  width: number;
}) {
  const { user }    = useAuth();
  const router      = useRouter();
  const [matches, setMatches] = useState<SidebarMatch[]>([]);

  // ── Slide-in da direita ao montar ──────────────────────────
  const slideX = useRef(new Animated.Value(width)).current;
  useEffect(() => {
    Animated.spring(slideX, {
      toValue:  0,
      tension:  55,
      friction: 11,
      useNativeDriver: true,
    }).start();
  }, []);

  // ── Fetch de matches ───────────────────────────────────────
  const fetchMatches = useCallback(async () => {
    if (!user) return;

    const { data, error } = await supabase
      .from("matches")
      .select(`
        id, user1_id, user2_id, created_at, blind_mode,
        user1:users!matches_user1_id_fkey(id, name),
        user2:users!matches_user2_id_fkey(id, name)
      `)
      .eq("status", "vamfo")
      .or(`user1_id.eq.${user.id},user2_id.eq.${user.id}`)
      .order("created_at", { ascending: false })
      .limit(40);

    if (error || !data) return;

    const parsed: SidebarMatch[] = data.map((m: any) => {
      const other =
        m.user1_id === user.id
          ? Array.isArray(m.user2) ? m.user2[0] : m.user2
          : Array.isArray(m.user1) ? m.user1[0] : m.user1;
      return {
        match_id:   m.id,
        user_id:    other?.id   ?? "",
        name:       other?.name ?? "?",
        photo_url:  null,
        unread:     0,
        matched_at: m.created_at,
        blind_mode: !!(m.blind_mode),
      };
    });

    // Fotos + não lidos em paralelo
    const [photosRes, unreadRes] = await Promise.all([
      parsed.length > 0
        ? supabase
            .from("profile_photos")
            .select("user_id, photo_path")
            .in("user_id", parsed.map((p) => p.user_id))
            .eq("position", 1)
        : Promise.resolve({ data: [] }),
      supabase.rpc("get_unread_per_match"),
    ]);

    const photoMap: Record<string, string> = {};
    (photosRes.data ?? []).forEach((p: any) => {
      const { data: pub } = supabase.storage
        .from("profile-photos")
        .getPublicUrl(p.photo_path);
      photoMap[p.user_id] = pub.publicUrl;
    });

    const unreadMap: Record<string, number> = {};
    (unreadRes.data ?? []).forEach((r: any) => {
      unreadMap[r.match_id] = Number(r.unread_count);
    });

    parsed.forEach((m) => {
      m.photo_url = photoMap[m.user_id] ?? null;
      m.unread    = unreadMap[m.match_id] ?? 0;
    });

    // Não lidos primeiro → depois por data
    parsed.sort(
      (a, b) =>
        b.unread - a.unread ||
        new Date(b.matched_at).getTime() - new Date(a.matched_at).getTime()
    );

    setMatches(parsed);
  }, [user]);

  useEffect(() => { fetchMatches(); }, [fetchMatches]);

  // Realtime: mensagem nova → atualiza contadores
  useEffect(() => {
    if (!user) return;
    const ch = supabase
      .channel("shell-sidebar")
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "messages",
      }, () => fetchMatches())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [user, fetchMatches]);

  // Matches com não-lidos OU dos últimos 7 dias → seção NOVOS
  const newMatches = matches
    .filter(
      (m) =>
        m.unread > 0 ||
        Date.now() - new Date(m.matched_at).getTime() < 86_400_000 * 7
    )
    .slice(0, 10);

  return (
    <Animated.View
      style={[
        styles.sidebar,
        { width, transform: [{ translateX: slideX }] },
        webCSS({ boxShadow: "-4px 0 40px rgba(194,105,122,0.07)" }),
      ]}
      accessibilityLabel="Sidebar de matches e conversas"
    >
      {/* ── Cabeçalho ──────────────────────────────────────── */}
      <View style={styles.sidebarHead}>
        <Text style={styles.sidebarTitle}>Matches & Conversas</Text>
        <Link href="/matches" asChild>
          <TouchableOpacity>
            <Text style={styles.seeAll}>
              Ver todos{totalUnread > 0 ? ` · ${totalUnread}` : ""}
            </Text>
          </TouchableOpacity>
        </Link>
      </View>

      {/* ── Conteúdo scrollável ─────────────────────────────── */}
      <ScrollView
        style={styles.sidebarScroll}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.sidebarScrollContent}
      >
        {/* NOVOS — thumbnails circulares ────────────────────── */}
        {newMatches.length > 0 && (
          <>
            <Text style={styles.sectionLabel}>NOVOS</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.thumbsRow}
            >
              {newMatches.map((m) => (
                <Link key={m.match_id} href={`/chat/${m.match_id}` as any} asChild>
                  <TouchableOpacity style={styles.thumbCol} activeOpacity={0.8}>
                    {/* Anel — rosa neon quando há não-lidos */}
                    <View
                      style={[
                        styles.thumbRing,
                        m.unread > 0 && styles.thumbRingActive,
                        m.unread > 0 &&
                          webCSS({
                            boxShadow: `0 0 0 2px ${COLORS.primary}, 0 0 12px ${COLORS.primaryGlow}`,
                          }),
                      ]}
                    >
                      {m.photo_url ? (
                        <Image
                          source={{ uri: m.photo_url }}
                          style={[
                            styles.thumbImg,
                            webCSS(m.blind_mode ? { filter: "blur(8px)" } : {}),
                          ]}
                        />
                      ) : (
                        <View style={[styles.thumbImg, styles.thumbFallback]}>
                          <Text style={styles.thumbLetter}>
                            {m.name.charAt(0).toUpperCase()}
                          </Text>
                        </View>
                      )}
                    </View>

                    {m.unread > 0 && (
                      <View style={styles.thumbBadge}>
                        <Text style={styles.thumbBadgeTxt}>{m.unread}</Text>
                      </View>
                    )}

                    <Text style={styles.thumbName} numberOfLines={1}>
                      {m.name.split(" ")[0]}
                    </Text>
                  </TouchableOpacity>
                </Link>
              ))}
            </ScrollView>

            <View style={styles.divider} />
          </>
        )}

        {/* CONVERSAS — lista vertical ────────────────────────── */}
        <Text style={styles.sectionLabel}>CONVERSAS</Text>

        {matches.length === 0 ? (
          <Text style={styles.emptyText}>
            {"Nenhum match ainda.\nComece a curtir na Pista! 🔥"}
          </Text>
        ) : (
          matches.map((m) => (
            <Link key={m.match_id} href={`/chat/${m.match_id}` as any} asChild>
              <TouchableOpacity style={styles.convRow} activeOpacity={0.78}>
                {/* Avatar */}
                {m.photo_url ? (
                  <Image
                    source={{ uri: m.photo_url }}
                    style={[
                      styles.convAvatar,
                      webCSS(m.blind_mode ? { filter: "blur(6px)" } : {}),
                    ]}
                  />
                ) : (
                  <View style={[styles.convAvatar, styles.convAvatarFallback]}>
                    <Text style={styles.convAvatarLtr}>
                      {m.name.charAt(0).toUpperCase()}
                    </Text>
                  </View>
                )}

                {/* Texto */}
                <View style={styles.convMeta}>
                  <Text
                    style={[
                      styles.convName,
                      m.unread > 0 && styles.convNameBold,
                    ]}
                    numberOfLines={1}
                  >
                    {m.name.split(" ")[0]}
                  </Text>
                  <Text style={styles.convTime}>{timeAgo(m.matched_at)}</Text>
                </View>

                {/* Badge não-lidos */}
                {m.unread > 0 && (
                  <View style={styles.convBadge}>
                    <Text style={styles.convBadgeTxt}>
                      {m.unread > 99 ? "99+" : m.unread}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            </Link>
          ))
        )}
      </ScrollView>
    </Animated.View>
  );
}

// ════════════════════════════════════════════════════════════════
//  SHELL — componente raiz exportado
// ════════════════════════════════════════════════════════════════
export default function WebDesktopShell({
  children,
  unread = 0,
}: {
  children: React.ReactNode;
  unread?: number;
}) {
  const { user }  = useAuth();
  const router    = useRouter();
  const { width } = useWindowDimensions();
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  // Breakpoint-driven layout
  const sidebarWidth = getSidebarWidth(width);
  const showSidebar  = shouldShowSidebar(width);
  const compactTopbar = width < BP_DESKTOP;

  // Foto do próprio usuário para o topbar
  useEffect(() => {
    if (!user) return;
    supabase
      .from("profile_photos")
      .select("photo_path")
      .eq("user_id", user.id)
      .eq("position", 1)
      .single()
      .then(({ data }) => {
        if (!data?.photo_path) return;
        const { data: pub } = supabase.storage
          .from("profile-photos")
          .getPublicUrl(data.photo_path);
        setAvatarUrl(pub.publicUrl);
      });
  }, [user]);

  return (
    <View style={styles.shell}>

      {/* 1 ── Topbar (fluxo normal, não absolute — sem conflito de z-index) */}
      <WebTopbar
        avatarUrl={avatarUrl}
        onAvatarPress={() => router.navigate("/profile" as any)}
        compact={compactTopbar}
        showSidebar={showSidebar}
      />

      {/* 2 ── Corpo: centro + sidebar adaptativa */}
      <View style={styles.body}>

        {/* CENTRO: conteúdo das abas. flex:1 sem overflow/alignItems
            para não interferir no layout interno do <Tabs>. */}
        <View style={styles.center}>
          {children}
        </View>

        {/* SIDEBAR: só renderiza em laptops/desktops (≥ 1024px).
            Em tablet < 1024px, a sidebar some — matches/chats viram
            atalho no avatar (botão de perfil) + tab "Matches" no topbar. */}
        {showSidebar && (
          <WebSidebar totalUnread={unread} width={sidebarWidth} />
        )}

      </View>
    </View>
  );
}

// ════════════════════════════════════════════════════════════════
//  STYLES
// ════════════════════════════════════════════════════════════════
const styles = StyleSheet.create({

  // ── Shell ──────────────────────────────────────────────────
  shell: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  body: {
    flex: 1,
    flexDirection: "row",
  },
  // ⚠️  SEM alignItems nem overflow no center — deixa o <Tabs> controlar
  //      seu próprio layout interno
  center: {
    flex: 1,
  },

  // ── Topbar ─────────────────────────────────────────────────
  topbar: {
    height: TOPBAR_H,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    backgroundColor: "rgba(14,14,18,0.90)",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
    zIndex: 10,
  },

  topbarSection: {
    flex: 1,
  },
  topbarRight: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 6,
  },

  logo: {
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.primary,
    letterSpacing: 3,
  },

  navRow: {
    flex: 2,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 2,
  },
  navLink: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: SIZES.radius.md,
    alignItems: "center",
    gap: 4,
  },
  navLinkActive: {
    backgroundColor: COLORS.primarySurface,
  },
  navLinkText: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.medium,
    letterSpacing: 0.3,
  },
  navLinkTextActive: {
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  navUnderline: {
    height: 2,
    width: 24,
    borderRadius: 1,
    backgroundColor: COLORS.primary,
  },

  // Stats chips
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: COLORS.surfaceHigh,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipGold: {
    backgroundColor: "rgba(180,83,9,0.12)",
    borderColor: "rgba(245,166,35,0.25)",
  },
  chipEmoji: { fontSize: 11 },
  chipVal: {
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },
  chipValGold: { color: "#F5A623" },
  chipLbl: {
    fontSize: 10,
    color: COLORS.textDisabled,
    fontWeight: TYPOGRAPHY.weight.medium,
  },

  // Avatar no topbar
  avatarBtn: { marginLeft: 4 },
  avatarImg: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    borderColor: COLORS.primary,
  },
  avatarFallback: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.primarySurface,
    borderWidth: 2,
    borderColor: COLORS.primary,
    justifyContent: "center",
    alignItems: "center",
  },
  avatarLetter: {
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.primary,
  },

  // ── Sidebar ────────────────────────────────────────────────
  // width vem inline via props (260 ou 320 conforme breakpoint).
  // flex: 0 0 <w>px via flexShrink/flexGrow — altura vem do flex pai.
  sidebar: {
    flexShrink: 0,
    flexGrow: 0,
    backgroundColor: COLORS.surface,
    borderLeftWidth: 1,
    borderLeftColor: COLORS.border,
  },
  sidebarHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  sidebarTitle: {
    fontSize: SIZES.font.md,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },
  seeAll: {
    fontSize: SIZES.font.xs,
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },

  sidebarScroll: { flex: 1 },
  sidebarScrollContent: { paddingBottom: 32 },

  sectionLabel: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.textDisabled,
    letterSpacing: 1.8,
    paddingHorizontal: 16,
    marginTop: 14,
    marginBottom: 8,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.borderSubtle,
    marginTop: 12,
    marginHorizontal: 16,
  },
  emptyText: {
    textAlign: "center",
    color: COLORS.textSecondary,
    fontSize: SIZES.font.sm,
    marginTop: 48,
    paddingHorizontal: 24,
    lineHeight: 22,
  },

  // Thumbnails de novos matches
  thumbsRow: {
    paddingHorizontal: 16,
    paddingVertical: 4,
    gap: 12,
  },
  thumbCol: {
    alignItems: "center",
    width: 56,
  },
  thumbRing: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 2,
    borderColor: COLORS.border,
    overflow: "hidden",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: COLORS.surfaceHigh,
  },
  thumbRingActive: {
    borderColor: COLORS.primary,
  },
  thumbImg: {
    width: 52,
    height: 52,
    borderRadius: 26,
  },
  thumbFallback: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: COLORS.surfaceHigh,
    justifyContent: "center",
    alignItems: "center",
  },
  thumbLetter: {
    fontSize: 20,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },
  thumbBadge: {
    position: "absolute",
    top: 0,
    right: 0,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: COLORS.error,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 3,
  },
  thumbBadgeTxt: {
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: "#FFF",
  },
  thumbName: {
    fontSize: 10,
    color: COLORS.textSecondary,
    marginTop: 5,
    textAlign: "center",
    maxWidth: 56,
  },

  // Linhas de conversa
  convRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 11,
    gap: 10,
  },
  convAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    flexShrink: 0,
  },
  convAvatarFallback: {
    backgroundColor: COLORS.surfaceHigh,
    justifyContent: "center",
    alignItems: "center",
  },
  convAvatarLtr: {
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },
  convMeta:     { flex: 1, minWidth: 0 },
  convName: {
    fontSize: SIZES.font.sm,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
  convNameBold: {
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  convTime: {
    fontSize: 10,
    color: COLORS.textDisabled,
    marginTop: 2,
  },
  convBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 4,
  },
  convBadgeTxt: {
    fontSize: 9,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: "#FFF",
  },
});
