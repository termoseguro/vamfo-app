/**
 * app/(tabs)/_layout.tsx
 *
 * REGRA CRÍTICA: nunca compartilhar uma variável JSX "<Tabs>" entre os dois
 * branches. Cada branch deve ter sua própria árvore de renderização completa
 * para que o Expo Router não perca o contexto de roteamento das abas.
 *
 * Desktop Web  → WebDesktopShell (topbar + sidebar) + <Tabs> com barra oculta
 * Mobile/tablet → StatsBar + <Tabs> com barra nativa
 */

import { useEffect, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Platform,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";
import StatsBar from "../../components/StatsBar";
import WebDesktopShell from "../../components/WebDesktopShell";
import { showLocalNotification } from "../../lib/notifications";

const DESKTOP_BP = 768;

// ─── ResenhIA Tab Button (glow especial — só no mobile) ──────────────────────
function ResenhIATabButton({ onPress, accessibilityState }: any) {
  const focused = accessibilityState?.selected ?? false;
  return (
    <TouchableOpacity
      onPress={onPress}
      style={styles.resenhiaBtn}
      activeOpacity={0.75}
    >
      <View
        style={[
          styles.resenhiaBtnInner,
          focused && {
            shadowColor: COLORS.primary,
            shadowOffset: { width: 0, height: 0 },
            shadowOpacity: 0.9,
            shadowRadius: 10,
            elevation: 6,
          },
        ]}
      >
        <Ionicons
          name={focused ? "sparkles" : "sparkles-outline"}
          size={20}
          color={focused ? COLORS.primaryLight : COLORS.textDisabled}
        />
        <Text
          style={[
            styles.resenhiaLabel,
            { color: focused ? COLORS.primaryLight : COLORS.textDisabled },
          ]}
        >
          ResenhIA
        </Text>
      </View>
    </TouchableOpacity>
  );
}

// ─── Layout ──────────────────────────────────────────────────────────────────
export default function TabsLayout() {
  const { user }   = useAuth();
  const { width }  = useWindowDimensions();
  const isDesktop  = Platform.OS === "web" && width > DESKTOP_BP;
  const [unread, setUnread] = useState(0);

  async function refreshUnread() {
    if (!user) return;
    const { data } = await supabase.rpc("get_total_unread");
    setUnread(Number(data ?? 0));
  }

  useEffect(() => {
    if (!user) return;
    refreshUnread();

    const channel = supabase
      .channel("unread-badge")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        async (payload) => {
          const msg = payload.new as any;
          if (msg.sender_id === user.id) return;
          refreshUnread();
          // Notificação local (web foreground + app aberto em mobile)
          const { data: sender } = await supabase
            .from("users")
            .select("name")
            .eq("id", msg.sender_id)
            .maybeSingle();
          showLocalNotification(
            sender?.name ?? "Nova mensagem",
            msg.content?.slice(0, 80) ?? "",
            { screen: "chat", matchId: msg.match_id }
          );
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── DESKTOP WEB ─────────────────────────────────────────────────────────────
  // Barra de abas completamente oculta — navegação fica no WebDesktopShell.
  // O <Tabs> é passado como children para que o contexto de roteamento interno
  // das abas permaneça intacto (não encapsule <Tabs> em outras Views aqui).
  if (isDesktop) {
    return (
      <WebDesktopShell unread={unread}>
        <Tabs
          screenOptions={{
            headerShown: false,
            // Oculta a tab bar — a navegação fica no topbar do shell
            tabBarStyle: { display: "none" } as any,
          }}
        >
          <Tabs.Screen name="index"    options={{ title: "A Pista"  }} />
          <Tabs.Screen name="resenhia" options={{ title: "ResenhIA" }} />
          <Tabs.Screen name="radar"    options={{ title: "Radar"    }} />
          <Tabs.Screen name="jornada"  options={{ title: "Jornada"  }} />
          <Tabs.Screen name="matches"  options={{ title: "Matches"  }} />
          <Tabs.Screen name="profile"  options={{ title: "Perfil"   }} />
        </Tabs>
      </WebDesktopShell>
    );
  }

  // ── MOBILE / TABLET ─────────────────────────────────────────────────────────
  // SafeAreaProvider garante que useSafeAreaInsets funcione em toda
  // a subárvore (StatsBar usa top inset, chat usa bottom inset).
  return (
    <View style={{ flex: 1, backgroundColor: COLORS.background }}>
      {/* Barra de stats persistente: ⭐ Aura · 🔥 Hype · 🪙 Moedas */}
      <StatsBar />

      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: COLORS.primary,
          tabBarInactiveTintColor: COLORS.textDisabled,
          tabBarStyle: {
            backgroundColor: COLORS.surface,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: COLORS.borderSubtle,
            elevation: 0,
            height: Platform.OS === "ios" ? 80 : 62,
            paddingBottom: Platform.OS === "ios" ? 24 : 5,
            paddingTop: 6,
          },
          tabBarLabelStyle: {
            fontSize: 10,
            fontWeight: "600",
            letterSpacing: 0.2,
            marginTop: 1,
          },
        }}
      >
        {/* 1 — A Pista */}
        <Tabs.Screen
          name="index"
          options={{
            title: "A Pista",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? "flame" : "flame-outline"} size={22} color={color} />
            ),
          }}
        />

        {/* 2 — ResenhIA (glow especial) */}
        <Tabs.Screen
          name="resenhia"
          options={{
            title: "ResenhIA",
            tabBarButton: (props) => <ResenhIATabButton {...props} />,
          }}
        />

        {/* 3 — Radar */}
        <Tabs.Screen
          name="radar"
          options={{
            title: "Radar",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? "locate" : "locate-outline"} size={22} color={color} />
            ),
          }}
        />

        {/* 4 — Jornada */}
        <Tabs.Screen
          name="jornada"
          options={{
            title: "Jornada",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? "trophy" : "trophy-outline"} size={22} color={color} />
            ),
          }}
        />

        {/* 5 — Matches */}
        <Tabs.Screen
          name="matches"
          options={{
            title: "Matches",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? "chatbubbles" : "chatbubbles-outline"} size={22} color={color} />
            ),
            tabBarBadge: unread > 0 ? (unread > 99 ? "99+" : unread) : undefined,
          }}
        />

        {/* 6 — Perfil */}
        <Tabs.Screen
          name="profile"
          options={{
            title: "Perfil",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? "person" : "person-outline"} size={22} color={color} />
            ),
          }}
        />
      </Tabs>
    </View>
  );
}

// ─── Styles (ResenhIA button — mobile only) ───────────────────────────────────
const styles = StyleSheet.create({
  resenhiaBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: Platform.OS === "ios" ? 24 : 5,
    paddingTop: 6,
  },
  resenhiaBtnInner: {
    alignItems: "center",
    gap: 2,
  },
  resenhiaIcon: {
    fontSize: 16,
    lineHeight: 20,
  },
  resenhiaLabel: {
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: 0.2,
    marginTop: 1,
  },
});
