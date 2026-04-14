import { Slot, useRouter, useSegments } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider, useAuth } from "../lib/AuthProvider";
import {
  registerForPushNotificationsAsync,
  setupNotificationResponseHandler,
  showLocalNotification,
} from "../lib/notifications";
import { supabase } from "../lib/supabase";
// Import com side-effect: registra TaskManager.defineTask no boot.
// Precisa rodar no top-level antes do app montar.
import { startBackgroundLocation, stopBackgroundLocation } from "../lib/locationTracking";
import { initRevenueCat, logoutRevenueCat } from "../lib/revenuecat";

function RootNavigator() {
  const { session, profile, loading, user } = useAuth();
  const segments = useSegments();
  const router   = useRouter();

  // ── Push notifications (iOS / Android) ──────────────────────
  useEffect(() => {
    if (!user) return;
    registerForPushNotificationsAsync(user.id);
    return setupNotificationResponseHandler(router);
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── RevenueCat: identifica o usuario no SDK (idempotente) ───
  // No web vira no-op. No mobile, garante que toda compra seja
  // associada ao UUID do Supabase, permitindo sync via RPC.
  useEffect(() => {
    if (user) {
      initRevenueCat(user.id);
    } else {
      logoutRevenueCat();
    }
  }, [user?.id]);

  // ── Background location tracking (Radar de Cruzamento) ─────
  // So inicia se: logado, perfil completo, perfil verificado, mobile.
  // Para o tracker no logout.
  useEffect(() => {
    if (Platform.OS === "web") return;
    if (!user || !profile?.is_verified) {
      stopBackgroundLocation();
      return;
    }
    startBackgroundLocation().catch((err) => {
      console.error("[location] start failed:", err);
    });
  }, [user?.id, profile?.is_verified]);

  // ── Web: notificações locais via Realtime ────────────────────
  // No browser o Expo Push Token não funciona, então ouvimos
  // mudanças no banco via Realtime e mostramos notificações locais.
  useEffect(() => {
    if (Platform.OS !== "web" || !user) return;

    const channel = supabase
      .channel("web-notifications")
      .on(
        "postgres_changes",
        {
          event:  "INSERT",
          schema: "public",
          table:  "messages",
          filter: `sender_id=neq.${user.id}`,
        },
        async (payload) => {
          const msg = payload.new as {
            sender_id: string;
            content:   string;
            match_id:  string;
          };

          const { data } = await supabase
            .from("users")
            .select("name")
            .eq("id", msg.sender_id)
            .single();

          showLocalNotification(
            data?.name ?? "Nova mensagem",
            (msg.content ?? "").slice(0, 80),
            { screen: "chat", matchId: msg.match_id }
          );
        }
      )
      .on(
        "postgres_changes",
        {
          event:  "UPDATE",
          schema: "public",
          table:  "matches",
          filter: "status=eq.vamfo",
        },
        async (payload) => {
          const match = payload.new as {
            id:       string;
            user1_id: string;
            user2_id: string;
          };

          // RLS já filtra, mas garante que é um match do usuário
          if (match.user1_id !== user.id && match.user2_id !== user.id) return;

          const otherId =
            match.user1_id === user.id ? match.user2_id : match.user1_id;

          const { data } = await supabase
            .from("users")
            .select("name")
            .eq("id", otherId)
            .single();

          showLocalNotification(
            "Deu VAMFO! 🎉",
            `${data?.name ?? "Alguém"} curtiu você de volta!`,
            { screen: "chat", matchId: match.id }
          );
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Listener de PASSWORD_RECOVERY (link de reset de senha) ──
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        router.replace("/reset-password");
      }
    });
    return () => subscription.unsubscribe();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Routing ─────────────────────────────────────────────────
  useEffect(() => {
    if (loading) return;

    const inAuthGroup    = segments[0] === "(auth)";
    const inOnboarding   = segments[0] === "onboarding";
    const inVerification = segments[0] === "verification";
    const inResetPass    = segments[0] === "reset-password";
    const inSimulator    = segments[0] === "simulator";

    if (!session) {
      // Não logado → login
      if (!inAuthGroup && !inResetPass) {
        router.replace("/(auth)/login");
      }
    } else if (!profile) {
      // Logado mas SEM perfil → onboarding
      // BUG ANTERIOR: !inAuthGroup impedia o redirect quando o usuário
      // estava na tela de login após fazer sign in (ficava preso).
      // CORRETO: redirecionar para onboarding de QUALQUER rota,
      // exceto das que gerenciam o próprio fluxo de saída.
      if (!inOnboarding && !inVerification && !inResetPass) {
        router.replace("/onboarding");
      }
    } else if (profile.has_completed_tutorial === false) {
      // Perfil existe mas tutorial explicitamente false → simulator.
      // Usa === false (não !value) para que undefined (migration 048
      // ainda não aplicada) seja tratado como "já completou" e não
      // bloqueie users existentes.
      if (!inSimulator) {
        router.replace("/simulator");
      }
    } else {
      // Logado, perfil completo, tutorial feito → destino final: (tabs)
      //
      // Redirecionar de (auth) e simulator.
      // NÃO de onboarding: perfil é salvo no step 4 mas o fluxo
      // continua no step 5 (fotos). O onboarding.tsx gerencia a
      // própria saída via router.replace("/verification").
      //
      // O fetchProfile agora é protegido contra erros (não seta
      // profile=null em caso de 401/rede) — isso impede que o
      // routing mande users existentes pro onboarding por engano.
      if (inAuthGroup || inSimulator) {
        router.replace("/(tabs)");
      }
    }
  }, [session, profile, loading, segments]);

  return <Slot />;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <RootNavigator />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
