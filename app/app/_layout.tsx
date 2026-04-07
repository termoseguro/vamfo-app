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

    if (!session) {
      // Não logado → login
      // Permite reset-password pois o evento PASSWORD_RECOVERY chega com sessão temporária
      if (!inAuthGroup && !inResetPass) {
        router.replace("/(auth)/login");
      }
    } else if (!profile) {
      // Logado mas sem perfil → onboarding
      // Não interrompe rotas que gerenciam o próprio fluxo de saída
      if (!inAuthGroup && !inOnboarding && !inVerification && !inResetPass) {
        router.replace("/onboarding");
      }
    } else {
      // Logado e com perfil → sai das telas de auth
      // Não redireciona de onboarding/verification/reset-password (gerenciam própria saída)
      if (inAuthGroup) {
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
